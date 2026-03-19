import { Rule, Finding, ParserResult } from '../types.js';

const RULE_ID = 'security-antipatterns';
const CATEGORY = 'security-antipatterns' as const;

/** Keywords that precede hardcoded secret values. */
const SECRET_KEYWORDS = [
  'key', 'secret', 'token', 'password', 'api_key', 'apiKey',
  'API_KEY', 'SECRET', 'TOKEN', 'PASSWORD', 'aws_access_key',
  'PRIVATE_KEY',
];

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

/** Detect eval/exec/Function constructor calls from AST data. */
function detectDangerousCalls(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  const findings: Finding[] = [];
  const lang = pr.language;

  for (const call of pr.functionCalls) {
    const snippet = pr.lines[call.line - 1] ?? '';

    if (call.method === 'eval' && !call.object) {
      findings.push(makeFinding(filePath, call.line, snippet, 'error',
        'eval() is a code injection vector',
        'eval() executes arbitrary strings as code, enabling injection attacks. ' +
        'Use JSON.parse() for data, or a sandboxed interpreter if dynamic execution is required.'));
    }

    if (call.method === 'exec' && !call.object && lang === 'python') {
      findings.push(makeFinding(filePath, call.line, snippet, 'error',
        'exec() executes arbitrary code at runtime',
        'exec() can run any Python code from a string, enabling injection. ' +
        'Use ast.literal_eval() for safe data parsing or refactor to avoid dynamic execution.'));
    }

    if (call.method === 'Function' && !call.object) {
      findings.push(makeFinding(filePath, call.line, snippet, 'error',
        'Function() constructor is equivalent to eval()',
        'new Function() compiles strings into executable code, same risk as eval(). ' +
        'Refactor to use static functions or a safe template engine.'));
    }
  }

  return findings;
}

/** Detect innerHTML assignments in source lines. */
function detectInnerHtml(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  const findings: Finding[] = [];

  for (let i = 0; i < pr.lines.length; i++) {
    const line = pr.lines[i];
    if (/\.innerHTML\s*[+=]/.test(line)) {
      findings.push(makeFinding(filePath, i + 1, line, 'warning',
        'innerHTML assignment enables XSS attacks',
        'Setting innerHTML with user-controlled data allows script injection. ' +
        'Use textContent for text, or a sanitizer like DOMPurify for HTML content.'));
    }
  }

  return findings;
}

/** Detect dangerouslySetInnerHTML in React code. */
function detectDangerousJsx(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  const findings: Finding[] = [];

  for (let i = 0; i < pr.lines.length; i++) {
    if (pr.lines[i].includes('dangerouslySetInnerHTML')) {
      findings.push(makeFinding(filePath, i + 1, pr.lines[i], 'warning',
        'dangerouslySetInnerHTML bypasses React XSS protections',
        'This intentionally bypasses React\'s built-in escaping. Ensure the HTML is sanitized ' +
        'with DOMPurify or a similar library before rendering.'));
    }
  }

  return findings;
}

/** SQL keywords used to detect injection patterns. */
const SQL_KW = /\b(SELECT|INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|UNION)\b/i;

/** Detect SQL string concatenation and template injection. */
function detectSqlInjection(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  const findings: Finding[] = [];

  for (let i = 0; i < pr.lines.length; i++) {
    const line = pr.lines[i];
    if (!SQL_KW.test(line)) continue;

    const hasConcatInjection =
      /["'`].*\b(SELECT|INSERT|UPDATE|DELETE|DROP)\b.*["'`]\s*\+/.test(line) ||
      /\+\s*["'`].*\b(SELECT|INSERT|UPDATE|DELETE|DROP)\b/.test(line);
    const hasFstring = /f["'].*\b(SELECT|INSERT|UPDATE|DELETE|DROP)\b.*\{/.test(line);
    const hasTemplate = /`.*\b(SELECT|INSERT|UPDATE|DELETE|DROP)\b.*\$\{/.test(line);

    if (hasConcatInjection || hasFstring || hasTemplate) {
      findings.push(makeFinding(filePath, i + 1, line, 'error',
        'SQL string concatenation enables SQL injection',
        'Building SQL queries with string concatenation or interpolation allows injection attacks. ' +
        'Use parameterized queries (? placeholders) or an ORM\'s query builder.'));
    }
  }

  return findings;
}

/** Regex for hardcoded secret assignment patterns. */
const SECRET_ASSIGN_RE = new RegExp(
  `(?:${SECRET_KEYWORDS.join('|')})\\s*[:=]\\s*["'\`]([A-Za-z0-9_\\-/+]{20,})["'\`]`,
  'i',
);
const BEARER_RE = /Bearer\s+[A-Za-z0-9_\-/+.]{20,}/;

/** Detect hardcoded secrets in source lines. */
function detectHardcodedSecrets(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  const findings: Finding[] = [];

  for (let i = 0; i < pr.lines.length; i++) {
    const line = pr.lines[i];

    if (SECRET_ASSIGN_RE.test(line)) {
      findings.push(makeFinding(filePath, i + 1, line, 'error',
        'Hardcoded secret detected',
        'Secrets in source code can leak via version control. ' +
        'Use environment variables or a secrets manager (e.g., AWS Secrets Manager, Vault).'));
    } else if (BEARER_RE.test(line)) {
      findings.push(makeFinding(filePath, i + 1, line, 'error',
        'Hardcoded Bearer token detected',
        'Bearer tokens in source code are a credential leak risk. ' +
        'Load tokens from environment variables or a secure credential store.'));
    }
  }

  return findings;
}

/** Detect shell=True in subprocess calls. */
function detectShellTrue(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  if (pr.language !== 'python') return [];
  const findings: Finding[] = [];

  for (let i = 0; i < pr.lines.length; i++) {
    if (/subprocess\.\w+\(.*shell\s*=\s*True/.test(pr.lines[i])) {
      findings.push(makeFinding(filePath, i + 1, pr.lines[i], 'warning',
        'subprocess with shell=True enables shell injection',
        'shell=True passes the command through the system shell, allowing injection via ' +
        'unsanitized input. Use subprocess.run() with a list of arguments instead.'));
    }
  }

  return findings;
}

/** Detect child_process.exec usage in Node. */
function detectChildProcessExec(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  if (pr.language === 'python') return [];
  const findings: Finding[] = [];

  for (let i = 0; i < pr.lines.length; i++) {
    if (/child_process\.exec\b/.test(pr.lines[i]) ||
        /child_process["']]\s*\)\s*\.exec\b/.test(pr.lines[i])) {
      findings.push(makeFinding(filePath, i + 1, pr.lines[i], 'warning',
        'child_process.exec runs commands in a shell',
        'exec() spawns a shell, making it vulnerable to injection. ' +
        'Use child_process.execFile() or spawn() with an argument array instead.'));
    }
  }

  return findings;
}

/** Detect disabled TLS verification. */
function detectDisabledTls(
  pr: ParserResult,
  filePath: string,
): Finding[] {
  const findings: Finding[] = [];

  for (let i = 0; i < pr.lines.length; i++) {
    const line = pr.lines[i];

    if (/rejectUnauthorized\s*:\s*false/.test(line)) {
      findings.push(makeFinding(filePath, i + 1, line, 'warning',
        'TLS certificate verification is disabled',
        'rejectUnauthorized: false disables certificate validation, enabling MITM attacks. ' +
        'Remove this option or configure proper CA certificates.'));
    }

    if (/verify\s*=\s*False/.test(line) && pr.language === 'python') {
      findings.push(makeFinding(filePath, i + 1, line, 'warning',
        'TLS certificate verification is disabled',
        'verify=False disables certificate validation in requests, enabling MITM attacks. ' +
        'Remove this option or pass a CA bundle path.'));
    }
  }

  return findings;
}

/** Main check: runs all sub-detectors and merges results. */
function check(parserResult: ParserResult, filePath: string): Finding[] {
  return [
    ...detectDangerousCalls(parserResult, filePath),
    ...detectInnerHtml(parserResult, filePath),
    ...detectDangerousJsx(parserResult, filePath),
    ...detectSqlInjection(parserResult, filePath),
    ...detectHardcodedSecrets(parserResult, filePath),
    ...detectShellTrue(parserResult, filePath),
    ...detectChildProcessExec(parserResult, filePath),
    ...detectDisabledTls(parserResult, filePath),
  ];
}

/** Rule detecting common security anti-patterns in source code. */
export const securityAntipatternsRule: Rule = {
  id: RULE_ID,
  category: CATEGORY,
  severity: 'error',
  languages: ['javascript', 'typescript', 'python'],
  description: 'Detects security anti-patterns including injection vectors, hardcoded secrets, and unsafe configurations',
  check,
};
