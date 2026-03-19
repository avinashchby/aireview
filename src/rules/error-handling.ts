import { Rule, Finding, ParserResult } from '../types.js';

const RULE_ID = 'error-handling';
const CATEGORY = 'error-handling' as const;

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

/** Detect empty catch blocks and catch-only-logs from AST data. */
function detectCatchBlockIssues(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  const findings: Finding[] = [];

  for (const cb of pr.catchBlocks) {
    const snippet = pr.lines[cb.line - 1] ?? '';

    if (cb.isEmpty) {
      findings.push(makeFinding(filePath, cb.line, snippet, 'error',
        'Empty catch block silently swallows errors',
        'Empty catch blocks hide failures, making bugs impossible to diagnose. ' +
        'At minimum, log the error. Ideally, re-throw, return an error result, or handle specifically.'));
    } else if (cb.onlyLogs) {
      findings.push(makeFinding(filePath, cb.line, snippet, 'warning',
        'Catch block only logs the error without handling it',
        'Logging alone does not recover from the error. The caller may assume success. ' +
        'Re-throw the error, return a failure result, or implement specific recovery logic.'));
    }
  }

  return findings;
}

/** Detect bare except: in Python (no exception type specified). */
function detectBareExcept(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  if (pr.language !== 'python') return [];
  const findings: Finding[] = [];

  for (let i = 0; i < pr.lines.length; i++) {
    const line = pr.lines[i];
    if (/^\s*except\s*:/.test(line)) {
      findings.push(makeFinding(filePath, i + 1, line, 'warning',
        'Bare `except:` catches all exceptions including SystemExit and KeyboardInterrupt',
        'Use `except Exception:` to catch only standard errors, or catch specific ' +
        'exception types for targeted error handling.'));
    }
  }

  return findings;
}

/** Detect swallowed promise rejections: .catch(() => {}) or .catch(() => null). */
function detectSwallowedPromises(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  if (pr.language === 'python') return [];
  const findings: Finding[] = [];

  for (let i = 0; i < pr.lines.length; i++) {
    const line = pr.lines[i];
    if (/\.catch\(\s*\(\s*\)\s*=>\s*\{\s*\}\s*\)/.test(line) ||
        /\.catch\(\s*\(\s*\w*\s*\)\s*=>\s*\{\s*\}\s*\)/.test(line) ||
        /\.catch\(\s*\(\s*\)\s*=>\s*null\s*\)/.test(line)) {
      findings.push(makeFinding(filePath, i + 1, line, 'error',
        'Promise rejection is silently swallowed',
        'Empty .catch() handlers hide async errors. Handle the error, re-throw it, ' +
        'or use a logging handler that also propagates the failure.'));
    }
  }

  return findings;
}

/** Detect catch blocks that return null/undefined (error swallowing). */
function detectCatchReturnNull(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  if (pr.language === 'python') return [];
  const findings: Finding[] = [];

  for (let i = 0; i < pr.lines.length; i++) {
    const line = pr.lines[i];
    if (/catch\s*\(\s*\w+\s*\)\s*\{\s*return\s+(null|undefined)\s*;?\s*\}/.test(line)) {
      findings.push(makeFinding(filePath, i + 1, line, 'warning',
        'Catch block swallows error by returning null/undefined',
        'Returning null from a catch block hides the error from the caller. Return a ' +
        'Result/Either type, throw a domain error, or use a sentinel that callers can check.'));
    }
  }

  return findings;
}

/** Detect .then() without a corresponding .catch(). */
function detectMissingCatch(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  if (pr.language === 'python') return [];
  const findings: Finding[] = [];

  for (let i = 0; i < pr.lines.length; i++) {
    const line = pr.lines[i];
    if (/\.then\s*\(/.test(line) && !/\.catch\s*\(/.test(line)) {
      const nextLine = pr.lines[i + 1] ?? '';
      if (!/\.catch\s*\(/.test(nextLine)) {
        findings.push(makeFinding(filePath, i + 1, line, 'info',
          'Promise chain may be missing .catch() handler',
          'Unhandled promise rejections crash Node.js and cause silent failures in browsers. ' +
          'Add .catch() or use async/await with try/catch. Note: this may be a false positive ' +
          'if the promise is awaited or handled elsewhere.'));
      }
    }
  }

  return findings;
}

/** Detect process.exit() without a preceding error log. */
function detectProcessExit(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  if (pr.language === 'python') return [];
  const findings: Finding[] = [];

  for (let i = 0; i < pr.lines.length; i++) {
    if (/process\.exit\s*\(\s*[01]\s*\)/.test(pr.lines[i])) {
      const prevLine = i > 0 ? pr.lines[i - 1] : '';
      const hasLog = /console\.(error|warn|log)|logger\.(error|warn)/.test(prevLine);
      if (!hasLog) {
        findings.push(makeFinding(filePath, i + 1, pr.lines[i], 'info',
          'process.exit() called without a preceding error log',
          'Calling process.exit() without logging makes it hard to diagnose why the process ' +
          'terminated. Log an error message before exiting, or throw an error and let the ' +
          'top-level handler manage shutdown.'));
      }
    }
  }

  return findings;
}

/** Max lines for a reasonable try block. */
const MAX_TRY_LINES = 50;

/** Detect overly large try blocks by estimating from catch positions. */
function detectLargeTryBlocks(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  const findings: Finding[] = [];

  for (const cb of pr.catchBlocks) {
    const catchLine = cb.line;
    let tryLine = -1;

    for (let i = catchLine - 2; i >= 0; i--) {
      if (/\btry\s*\{/.test(pr.lines[i]) || /^\s*try\s*:/.test(pr.lines[i])) {
        tryLine = i + 1;
        break;
      }
    }

    if (tryLine > 0) {
      const blockSize = catchLine - tryLine;
      if (blockSize > MAX_TRY_LINES) {
        findings.push(makeFinding(filePath, tryLine, pr.lines[tryLine - 1] ?? '', 'info',
          `Try block is ${blockSize} lines long (>${MAX_TRY_LINES})`,
          'Large try blocks make it unclear which operation might fail and catch ' +
          'unrelated errors. Extract smaller operations and wrap only the specific ' +
          'call that can throw.'));
      }
    }
  }

  return findings;
}

/** Main check: runs all sub-detectors and merges results. */
function check(parserResult: ParserResult, filePath: string): Finding[] {
  return [
    ...detectCatchBlockIssues(parserResult, filePath),
    ...detectBareExcept(parserResult, filePath),
    ...detectSwallowedPromises(parserResult, filePath),
    ...detectCatchReturnNull(parserResult, filePath),
    ...detectMissingCatch(parserResult, filePath),
    ...detectProcessExit(parserResult, filePath),
    ...detectLargeTryBlocks(parserResult, filePath),
  ];
}

/** Rule detecting error handling anti-patterns across languages. */
export const errorHandlingRule: Rule = {
  id: RULE_ID,
  category: CATEGORY,
  severity: 'error',
  languages: ['javascript', 'typescript', 'python'],
  description: 'Detects error handling anti-patterns including empty catches, swallowed errors, and missing handlers',
  check,
};
