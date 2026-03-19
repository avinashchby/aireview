import { Rule, Finding, ParserResult } from '../types.js';

const RULE_ID = 'type-safety';
const CATEGORY = 'type-safety' as const;

/** Variable name segments that imply numeric type. */
const NUMERIC_NAMES = /\b(count|length|size|total|num|amount)\b/i;

/** Build a finding with standard fields pre-filled. */
function makeFinding(
  filePath: string,
  line: number,
  snippet: string,
  severity: 'error' | 'warning' | 'info',
  message: string,
  explanation: string,
): Finding {
  return {
    ruleId: RULE_ID,
    category: CATEGORY,
    severity,
    message,
    filePath,
    line,
    column: 0,
    snippet,
    explanation,
  };
}

/** Check if file is TypeScript based on path. */
function isTsFile(filePath: string): boolean {
  return /\.tsx?$/.test(filePath);
}

/** Detect `any` type annotations from parser AST data. */
function detectAnyAnnotations(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  if (!isTsFile(filePath)) return [];
  const findings: Finding[] = [];
  const anyAnnotations = pr.typeAnnotations.filter((ta) => ta.isAny);
  const escalate = anyAnnotations.length > 3;

  for (const ta of anyAnnotations) {
    const snippet = pr.lines[ta.line - 1] ?? '';
    const severity = escalate ? 'error' : 'warning';
    findings.push(makeFinding(filePath, ta.line, snippet, severity,
      `${escalate ? 'Excessive ' : ''}\`any\` type annotation defeats TypeScript safety`,
      escalate
        ? `This file has ${anyAnnotations.length} \`any\` annotations (>3), indicating systematic ` +
          'type safety bypass. Replace with specific types, generics, or `unknown` with type guards.'
        : 'The `any` type disables all type checking. Use `unknown` with type narrowing, a ' +
          'specific interface, or a generic type parameter instead.'));
  }

  return findings;
}

/** Detect `as any` casts in source lines. */
function detectAsAnyCasts(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  if (!isTsFile(filePath)) return [];
  const findings: Finding[] = [];

  for (let i = 0; i < pr.lines.length; i++) {
    if (/\bas\s+any\b/.test(pr.lines[i])) {
      findings.push(makeFinding(filePath, i + 1, pr.lines[i], 'warning',
        '`as any` cast bypasses type checking',
        'Type assertions to `any` silence the compiler but hide potential runtime errors. ' +
        'Use a specific type assertion or add proper type narrowing logic.'));
    }
  }

  return findings;
}

/** Detect @ts-ignore, @ts-nocheck, and bare @ts-expect-error comments. */
function detectTsDirectives(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  if (!isTsFile(filePath)) return [];
  const findings: Finding[] = [];

  for (const comment of pr.comments) {
    const text = comment.text;
    const snippet = pr.lines[comment.line - 1] ?? '';

    if (/@ts-nocheck/.test(text)) {
      findings.push(makeFinding(filePath, comment.line, snippet, 'error',
        '@ts-nocheck disables type checking for the entire file',
        'This directive silences all TypeScript errors in the file. ' +
        'Remove it and fix the underlying type errors to maintain type safety.'));
    } else if (/@ts-ignore/.test(text)) {
      findings.push(makeFinding(filePath, comment.line, snippet, 'warning',
        '@ts-ignore suppresses the next type error without explanation',
        'Use @ts-expect-error with a description instead. It will error when the ' +
        'suppressed issue is fixed, preventing stale suppressions.'));
    } else if (/@ts-expect-error\s*$/.test(text)) {
      findings.push(makeFinding(filePath, comment.line, snippet, 'warning',
        '@ts-expect-error without explanation',
        'Add a description after @ts-expect-error explaining why the suppression is ' +
        'needed, e.g. // @ts-expect-error - legacy API returns untyped data.'));
    }
  }

  return findings;
}

/** Detect bare `# type: ignore` in Python without specific error code. */
function detectPythonTypeIgnore(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  if (pr.language !== 'python') return [];
  const findings: Finding[] = [];

  for (const comment of pr.comments) {
    if (/type:\s*ignore\s*$/.test(comment.text)) {
      const snippet = pr.lines[comment.line - 1] ?? '';
      findings.push(makeFinding(filePath, comment.line, snippet, 'warning',
        'Bare `type: ignore` suppresses all type errors on this line',
        'Specify the error code, e.g. `# type: ignore[assignment]`, so only the ' +
        'intended error is suppressed and new issues are still caught.'));
    }
  }

  return findings;
}

/** Detect loose equality with null/undefined. */
function detectLooseEquality(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  if (pr.language === 'python') return [];
  const findings: Finding[] = [];

  for (let i = 0; i < pr.lines.length; i++) {
    const line = pr.lines[i];

    if (/[!=]=\s*null\b/.test(line) && !/[!=]==\s*null\b/.test(line)) {
      findings.push(makeFinding(filePath, i + 1, line, 'info',
        'Loose equality with null',
        'Use `=== null` or `!== null` for strict equality. Loose equality (`==`) also ' +
        'matches undefined, which may hide bugs.'));
    }

    if (/[!=]=\s*undefined\b/.test(line) && !/[!=]==\s*undefined\b/.test(line)) {
      findings.push(makeFinding(filePath, i + 1, line, 'info',
        'Loose equality with undefined',
        'Use `=== undefined` for strict equality. Loose equality (`==`) also matches ' +
        'null, which may not be the intended behavior.'));
    }
  }

  return findings;
}

/** Detect implicit boolean coercion of numeric-named variables. */
function detectImplicitCoercion(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  if (pr.language === 'python') return [];
  const findings: Finding[] = [];

  for (let i = 0; i < pr.lines.length; i++) {
    const line = pr.lines[i];
    const match = line.match(/\bif\s*\(\s*(\w+)\s*\)/);
    if (match && NUMERIC_NAMES.test(match[1])) {
      findings.push(makeFinding(filePath, i + 1, line, 'info',
        `Implicit boolean coercion of numeric variable \`${match[1]}\``,
        `\`${match[1]}\` looks numeric and will be falsy when 0. ` +
        `Use an explicit check like \`${match[1]} !== 0\` or \`${match[1]} != null\` ` +
        'to make the intent clear.'));
    }
  }

  return findings;
}

/** Main check: runs all sub-detectors and merges results. */
function check(parserResult: ParserResult, filePath: string): Finding[] {
  return [
    ...detectAnyAnnotations(parserResult, filePath),
    ...detectAsAnyCasts(parserResult, filePath),
    ...detectTsDirectives(parserResult, filePath),
    ...detectPythonTypeIgnore(parserResult, filePath),
    ...detectLooseEquality(parserResult, filePath),
    ...detectImplicitCoercion(parserResult, filePath),
  ];
}

/** Rule detecting type safety issues in TypeScript, JavaScript, and Python. */
export const typeSafetyRule: Rule = {
  id: RULE_ID,
  category: CATEGORY,
  severity: 'warning',
  languages: ['javascript', 'typescript', 'python'],
  description: 'Detects type safety issues including any types, suppression directives, and loose equality',
  check,
};
