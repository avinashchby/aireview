import { Rule, Finding, ParserResult, Severity } from '../types.js';

/** Variable names considered overly generic. */
const GENERIC_NAMES: Set<string> = new Set([
  'data', 'result', 'temp', 'tmp', 'item', 'thing',
  'stuff', 'foo', 'bar', 'baz', 'test', 'value', 'obj', 'x',
]);

/** LLM hedging comment patterns. */
const HEDGING_PATTERNS: RegExp[] = [
  /this\s+should\s+work/i,
  /you\s+may\s+need\s+to/i,
  /adjust\s+as\s+needed/i,
  /modify\s+as\s+necessary/i,
  /depending\s+on\s+your/i,
  /replace\s+with\s+your/i,
  /example\s+implementation/i,
  /basic\s+implementation/i,
  /simple\s+implementation/i,
];

/** Common magic number exceptions that should not be flagged. */
const ALLOWED_NUMBERS: Set<number> = new Set([
  0, 1, 2, 10, 100, 1000, 0.5, -1,
]);

/** Create a finding for confidence-patterns. */
function makeFinding(
  line: number,
  column: number,
  snippet: string,
  message: string,
  explanation: string,
  severity: Severity,
  filePath: string,
): Finding {
  return {
    ruleId: 'confidence-patterns',
    category: 'confidence-patterns',
    severity,
    message,
    filePath,
    line,
    column,
    snippet,
    explanation,
  };
}

/**
 * Check for functions where ALL parameter names are generic.
 * Skip lambdas / short functions (1-line arrow functions).
 */
function checkGenericNames(
  parserResult: ParserResult,
  filePath: string,
): Finding[] {
  const findings: Finding[] = [];

  for (const fn of parserResult.functionDecls) {
    if (fn.params.length === 0) continue;
    // Skip short lambdas (body <= 1 line)
    if (fn.bodyLineCount <= 1) continue;

    const allGeneric = fn.params.every((p) => GENERIC_NAMES.has(p));
    if (allGeneric && fn.params.length > 0) {
      findings.push(makeFinding(
        fn.line, 1,
        `function ${fn.name}(${fn.params.join(', ')})`,
        `All parameters in '${fn.name}' use generic names: ${fn.params.join(', ')}`,
        'Use descriptive parameter names that convey purpose.',
        'info', filePath,
      ));
    }
  }

  return findings;
}

/** Check comments for LLM hedging language. */
function checkHedgingComments(
  parserResult: ParserResult,
  filePath: string,
): Finding[] {
  const findings: Finding[] = [];

  for (const comment of parserResult.comments) {
    for (const pattern of HEDGING_PATTERNS) {
      if (pattern.test(comment.text)) {
        findings.push(makeFinding(
          comment.line, comment.column, comment.text,
          `Hedging comment: "${extractMatch(comment.text, pattern)}"`,
          'LLM-generated code often includes hedging language. Review and verify the implementation.',
          'warning', filePath,
        ));
        break; // One finding per comment
      }
    }
  }

  return findings;
}

/** Extract the matched portion of text. */
function extractMatch(text: string, pattern: RegExp): string {
  const match = pattern.exec(text);
  return match ? match[0] : text.slice(0, 40);
}

/** Check for inconsistent quote styles in string literals. */
function checkQuoteConsistency(
  parserResult: ParserResult,
  filePath: string,
): Finding[] {
  const literals = parserResult.stringLiterals;
  if (literals.length < 4) return []; // Not enough to judge

  let singles = 0;
  let doubles = 0;

  for (const lit of literals) {
    if (lit.quoteStyle === 'single') singles++;
    else if (lit.quoteStyle === 'double') doubles++;
    // backticks excluded from consistency check
  }

  const total = singles + doubles;
  if (total === 0) return [];

  const singlePct = singles / total;
  const doublePct = doubles / total;

  // Flag if neither dominates > 70%
  if (singlePct <= 0.7 && doublePct <= 0.7 && total >= 4) {
    return [makeFinding(
      1, 1,
      `${singles} single-quoted, ${doubles} double-quoted`,
      `Inconsistent quote style: ${singles} single vs ${doubles} double quotes`,
      'Mixed quote styles may indicate code from multiple sources. Standardize on one style.',
      'info', filePath,
    )];
  }

  return [];
}

/** Check for 3+ identical catch block bodies. */
function checkIdenticalCatchBlocks(
  parserResult: ParserResult,
  filePath: string,
): Finding[] {
  const catchBodies = new Map<string, number[]>();

  for (const cb of parserResult.catchBlocks) {
    const bodyKey = extractCatchBody(parserResult.lines, cb.line, cb.endLine);
    if (!bodyKey) continue;
    const lines = catchBodies.get(bodyKey) ?? [];
    lines.push(cb.line);
    catchBodies.set(bodyKey, lines);
  }

  const findings: Finding[] = [];
  for (const [body, lines] of catchBodies) {
    if (lines.length >= 3) {
      findings.push(makeFinding(
        lines[0], 1,
        body.slice(0, 80),
        `${lines.length} identical catch blocks found (lines: ${lines.join(', ')})`,
        'Identical catch blocks suggest copy-pasted error handling. Consider a shared error handler.',
        'warning', filePath,
      ));
    }
  }

  return findings;
}

/** Extract the body text of a catch block from source lines. */
function extractCatchBody(
  lines: string[],
  startLine: number,
  endLine: number,
): string {
  const bodyLines: string[] = [];
  for (let i = startLine; i <= Math.min(endLine, lines.length); i++) {
    const line = lines[i - 1];
    if (line !== undefined) bodyLines.push(line.trim());
  }
  return bodyLines.join('\n');
}

/** Check for magic numbers in source lines. */
function checkMagicNumbers(
  parserResult: ParserResult,
  filePath: string,
): Finding[] {
  const findings: Finding[] = [];
  const magicPattern = /(?<!\w)(-?\d+\.?\d*(?:e[+-]?\d+)?)(?!\w)/gi;

  for (let i = 0; i < parserResult.lines.length; i++) {
    const line = parserResult.lines[i];
    const trimmed = line.trim();
    const lineNum = i + 1;

    // Skip comments, imports, and common declarations
    if (isSkippableLine(trimmed)) continue;

    checkLineForMagicNumbers(trimmed, lineNum, magicPattern, filePath, findings);
  }

  return findings;
}

/** Determine if a line should be skipped for magic number checks. */
function isSkippableLine(trimmed: string): boolean {
  return (
    trimmed.startsWith('//') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('*') ||
    trimmed.startsWith('import ') ||
    trimmed.startsWith('from ') ||
    trimmed.startsWith('const ') && trimmed.includes('=') && !trimmed.includes('(') ||
    /^\s*export\s/.test(trimmed) ||
    trimmed === ''
  );
}

/** Check a single line for magic numbers. */
function checkLineForMagicNumbers(
  trimmed: string,
  lineNum: number,
  pattern: RegExp,
  filePath: string,
  findings: Finding[],
): void {
  pattern.lastIndex = 0;
  let match: RegExpExecArray | null;
  const seen = new Set<number>();

  while ((match = pattern.exec(trimmed)) !== null) {
    const num = parseFloat(match[1]);
    if (isNaN(num) || ALLOWED_NUMBERS.has(num) || seen.has(num)) continue;
    seen.add(num);

    findings.push(makeFinding(
      lineNum, match.index + 1, trimmed,
      `Magic number ${num} — consider extracting to a named constant`,
      'Unexplained numeric literals reduce code readability.',
      'info', filePath,
    ));
  }
}

/** The confidence-patterns rule. */
export const confidencePatternsRule: Rule = {
  id: 'confidence-patterns',
  category: 'confidence-patterns',
  severity: 'info',
  languages: ['javascript', 'typescript', 'python'],
  description: 'Detect patterns suggesting low-confidence LLM-generated code.',

  check(parserResult: ParserResult, filePath: string): Finding[] {
    const findings: Finding[] = [];
    findings.push(...checkGenericNames(parserResult, filePath));
    findings.push(...checkHedgingComments(parserResult, filePath));
    findings.push(...checkQuoteConsistency(parserResult, filePath));
    findings.push(...checkIdenticalCatchBlocks(parserResult, filePath));
    findings.push(...checkMagicNumbers(parserResult, filePath));
    return findings;
  },
};
