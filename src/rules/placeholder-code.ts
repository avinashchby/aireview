import { Rule, Finding, ParserResult, Severity } from '../types.js';

/** Comment patterns indicating placeholder/stub code. */
const PLACEHOLDER_COMMENT_PATTERNS: Array<{ pattern: RegExp; severity: Severity; label: string }> = [
  { pattern: /\bTODO\b/i, severity: 'warning', label: 'TODO comment' },
  { pattern: /\bFIXME\b/i, severity: 'warning', label: 'FIXME comment' },
  { pattern: /\bHACK\b/i, severity: 'warning', label: 'HACK comment' },
  { pattern: /\bXXX\b/i, severity: 'warning', label: 'XXX comment' },
  { pattern: /implement\s+this/i, severity: 'info', label: 'Placeholder: "implement this"' },
  { pattern: /add\s+your\s+code\s+here/i, severity: 'info', label: 'Placeholder: "add your code here"' },
  { pattern: /your\s+code\s+here/i, severity: 'info', label: 'Placeholder: "your code here"' },
  { pattern: /implement\s+me/i, severity: 'info', label: 'Placeholder: "implement me"' },
  { pattern: /add\s+implementation/i, severity: 'info', label: 'Placeholder: "add implementation"' },
  { pattern: /\bplaceholder\b/i, severity: 'info', label: 'Placeholder comment' },
  { pattern: /not\s+yet\s+implemented/i, severity: 'info', label: 'Placeholder: "not yet implemented"' },
];

/** Patterns for elided code comments. */
const ELIDED_COMMENT = /^(\/\/|#)\s*\.\.\.$/;

/** Create a finding for the placeholder-code rule. */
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
    ruleId: 'placeholder-code',
    category: 'placeholder-code',
    severity,
    message,
    filePath,
    line,
    column,
    snippet,
    explanation,
  };
}

/** Check comments for placeholder patterns. */
function checkComments(
  parserResult: ParserResult,
  filePath: string,
): Finding[] {
  const findings: Finding[] = [];

  for (const comment of parserResult.comments) {
    for (const { pattern, severity, label } of PLACEHOLDER_COMMENT_PATTERNS) {
      if (pattern.test(comment.text)) {
        findings.push(makeFinding(
          comment.line, comment.column, comment.text,
          `${label} found`, 'Replace placeholder code with actual implementation.',
          severity, filePath,
        ));
        break; // Only flag once per comment
      }
    }
  }

  return findings;
}

/** Check function declarations for empty/stub bodies. */
function checkFunctionDecls(
  parserResult: ParserResult,
  filePath: string,
): Finding[] {
  const findings: Finding[] = [];

  for (const fn of parserResult.functionDecls) {
    if (fn.isEmpty || fn.bodyLineCount === 0) {
      findings.push(makeFinding(
        fn.line, 1, `function ${fn.name}`,
        `Empty function body: '${fn.name}'`,
        'Empty functions suggest incomplete implementation. Add the function logic.',
        'error', filePath,
      ));
    } else if (fn.returnsNullish) {
      findings.push(makeFinding(
        fn.line, 1, `function ${fn.name}`,
        `Function '${fn.name}' only returns a nullish/empty value`,
        'Functions returning only null/undefined/empty are likely stubs.',
        'error', filePath,
      ));
    }
  }

  return findings;
}

/** Check source lines for placeholder patterns not captured by parser. */
function checkLines(
  parserResult: ParserResult,
  filePath: string,
): Finding[] {
  const findings: Finding[] = [];
  const lines = parserResult.lines;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const lineNum = i + 1;

    checkThrowPatterns(trimmed, lineNum, filePath, findings);
    checkElided(trimmed, lineNum, filePath, findings);
    checkTestOnlyStatements(trimmed, lineNum, filePath, findings);
  }

  return findings;
}

/** Check for NotImplementedError / "Not implemented" throws. */
function checkThrowPatterns(
  trimmed: string,
  lineNum: number,
  filePath: string,
  findings: Finding[],
): void {
  if (/throw\s+new\s+Error\s*\(\s*['"]Not implemented/.test(trimmed)) {
    findings.push(makeFinding(
      lineNum, 1, trimmed,
      '"Not implemented" error thrown',
      'Replace the thrown error with actual implementation.',
      'error', filePath,
    ));
  }

  if (/raise\s+NotImplementedError/.test(trimmed)) {
    findings.push(makeFinding(
      lineNum, 1, trimmed,
      'NotImplementedError raised',
      'Replace NotImplementedError with actual implementation.',
      'error', filePath,
    ));
  }
}

/** Check for elided code comments like "// ..." or "# ...". */
function checkElided(
  trimmed: string,
  lineNum: number,
  filePath: string,
  findings: Finding[],
): void {
  if (ELIDED_COMMENT.test(trimmed)) {
    findings.push(makeFinding(
      lineNum, 1, trimmed,
      'Elided code comment suggests missing implementation',
      'The "..." comment indicates code was omitted. Add the missing logic.',
      'info', filePath,
    ));
  }
}

/** Check for test-only statements (console.log/print as only line). */
function checkTestOnlyStatements(
  trimmed: string,
  lineNum: number,
  filePath: string,
  findings: Finding[],
): void {
  if (/^console\.log\s*\(\s*['"]test['"]\s*\)\s*;?\s*$/.test(trimmed)) {
    findings.push(makeFinding(
      lineNum, 1, trimmed,
      'console.log("test") appears to be placeholder code',
      'Replace test logging with actual implementation.',
      'warning', filePath,
    ));
  }

  if (/^print\s*\(\s*['"]test['"]\s*\)\s*$/.test(trimmed)) {
    findings.push(makeFinding(
      lineNum, 1, trimmed,
      'print("test") appears to be placeholder code',
      'Replace test printing with actual implementation.',
      'warning', filePath,
    ));
  }
}

/** The placeholder-code rule. */
export const placeholderCodeRule: Rule = {
  id: 'placeholder-code',
  category: 'placeholder-code',
  severity: 'warning',
  languages: ['javascript', 'typescript', 'python'],
  description: 'Detect placeholder/stub code commonly left by LLMs.',

  check(parserResult: ParserResult, filePath: string): Finding[] {
    const findings: Finding[] = [];
    findings.push(...checkComments(parserResult, filePath));
    findings.push(...checkFunctionDecls(parserResult, filePath));
    findings.push(...checkLines(parserResult, filePath));
    return findings;
  },
};
