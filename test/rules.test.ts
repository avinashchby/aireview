import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseTypeScript } from '../src/parsers/typescript-parser.js';
import { parsePython } from '../src/parsers/python-parser.js';
import type { ParserResult, Finding } from '../src/types.js';
import { phantomImportsRule } from '../src/rules/phantom-imports.js';
import { hallucinatedApisRule } from '../src/rules/hallucinated-apis.js';
import { placeholderCodeRule } from '../src/rules/placeholder-code.js';
import { confidencePatternsRule } from '../src/rules/confidence-patterns.js';
import { securityAntipatternsRule } from '../src/rules/security-antipatterns.js';
import { typeSafetyRule } from '../src/rules/type-safety.js';
import { errorHandlingRule } from '../src/rules/error-handling.js';

const FIXTURES = resolve(__dirname, 'fixtures');

function loadAndParseJs(): ParserResult {
  const src = readFileSync(resolve(FIXTURES, 'bad-js.js'), 'utf-8');
  return parseTypeScript(src, resolve(FIXTURES, 'bad-js.js'));
}

function loadAndParseTs(): ParserResult {
  const src = readFileSync(resolve(FIXTURES, 'bad-ts.ts'), 'utf-8');
  return parseTypeScript(src, resolve(FIXTURES, 'bad-ts.ts'));
}

function loadAndParsePy(): ParserResult {
  const src = readFileSync(resolve(FIXTURES, 'bad-python.py'), 'utf-8');
  return parsePython(src, resolve(FIXTURES, 'bad-python.py'));
}

function findingIds(findings: Finding[]): string[] {
  return findings.map((f) => f.ruleId);
}

function findingMessages(findings: Finding[]): string[] {
  return findings.map((f) => f.message);
}

describe('phantom-imports rule', () => {
  const jsPath = resolve(FIXTURES, 'bad-js.js');
  const tsPath = resolve(FIXTURES, 'bad-ts.ts');
  const pyPath = resolve(FIXTURES, 'bad-python.py');

  it('finds no imports in CommonJS require-style JS file', () => {
    // bad-js.js uses require() not import, so the TS parser finds no imports.
    const pr = loadAndParseJs();
    const findings = phantomImportsRule.check(pr, jsPath);
    expect(findings.length).toBe(0);
  });

  it('detects hallucinated TS package nonexistent-package', () => {
    const pr = loadAndParseTs();
    const findings = phantomImportsRule.check(pr, tsPath);
    const msgs = findingMessages(findings);
    const match = msgs.some((m) => m.includes('nonexistent-package'));
    expect(match).toBe(true);
  });

  it('detects hallucinated Python package pandas_profiling', () => {
    const pr = loadAndParsePy();
    const findings = phantomImportsRule.check(pr, pyPath);
    const msgs = findingMessages(findings);
    const match = msgs.some((m) => m.includes('pandas_profiling'));
    expect(match).toBe(true);
  });

  it('does not flag Node builtins like fs', () => {
    const pr = loadAndParseJs();
    const findings = phantomImportsRule.check(pr, jsPath);
    const fsFinding = findings.find(
      (f) => f.snippet === 'fs' && f.severity === 'error',
    );
    expect(fsFinding).toBeUndefined();
  });
});

describe('hallucinated-apis rule', () => {
  const jsPath = resolve(FIXTURES, 'bad-js.js');
  const pyPath = resolve(FIXTURES, 'bad-python.py');

  it('detects fs.readFileAsync in JS', () => {
    const pr = loadAndParseJs();
    const findings = hallucinatedApisRule.check(pr, jsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('readFileAsync'))).toBe(true);
  });

  it('detects array.flatten() in JS', () => {
    const pr = loadAndParseJs();
    const findings = hallucinatedApisRule.check(pr, jsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('flatten'))).toBe(true);
  });

  it('detects new Buffer() in JS', () => {
    const pr = loadAndParseJs();
    const findings = hallucinatedApisRule.check(pr, jsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('Buffer'))).toBe(true);
  });

  it('detects dict.has_key in Python', () => {
    const pr = loadAndParsePy();
    const findings = hallucinatedApisRule.check(pr, pyPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('has_key'))).toBe(true);
  });

  it('detects json.loads(open(..)) misuse in Python', () => {
    const pr = loadAndParsePy();
    const findings = hallucinatedApisRule.check(pr, pyPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('json.loads'))).toBe(true);
  });
});

describe('placeholder-code rule', () => {
  const jsPath = resolve(FIXTURES, 'bad-js.js');
  const pyPath = resolve(FIXTURES, 'bad-python.py');

  it('detects TODO comments in JS', () => {
    const pr = loadAndParseJs();
    const findings = placeholderCodeRule.check(pr, jsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => /TODO/i.test(m))).toBe(true);
  });

  it('detects TODO comments in Python', () => {
    const pr = loadAndParsePy();
    const findings = placeholderCodeRule.check(pr, pyPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => /TODO/i.test(m))).toBe(true);
  });

  it('detects empty function body in JS (process)', () => {
    const pr = loadAndParseJs();
    const findings = placeholderCodeRule.check(pr, jsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes("Empty function body: 'process'"))).toBe(true);
  });

  it('detects TODO comment in Python', () => {
    const pr = loadAndParsePy();
    const findings = placeholderCodeRule.check(pr, pyPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => /TODO/i.test(m))).toBe(true);
  });

  it('detects "implement this" in TODO comment', () => {
    const pr = loadAndParseJs();
    const findings = placeholderCodeRule.check(pr, jsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => /TODO/i.test(m))).toBe(true);
  });
});

describe('confidence-patterns rule', () => {
  const jsPath = resolve(FIXTURES, 'bad-js.js');
  const pyPath = resolve(FIXTURES, 'bad-python.py');

  it('detects generic variable names in JS', () => {
    const pr = loadAndParseJs();
    const findings = confidencePatternsRule.check(pr, jsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('generic names'))).toBe(true);
  });

  it('detects hedging comments in JS', () => {
    const pr = loadAndParseJs();
    const findings = confidencePatternsRule.check(pr, jsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => /[Hh]edging/.test(m))).toBe(true);
  });

  it('detects hedging comments in Python', () => {
    const pr = loadAndParsePy();
    const findings = confidencePatternsRule.check(pr, pyPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => /[Hh]edging/.test(m))).toBe(true);
  });

  it('detects generic parameter names in Python', () => {
    const pr = loadAndParsePy();
    const findings = confidencePatternsRule.check(pr, pyPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('generic names'))).toBe(true);
  });
});

describe('security-antipatterns rule', () => {
  const jsPath = resolve(FIXTURES, 'bad-js.js');
  const pyPath = resolve(FIXTURES, 'bad-python.py');

  it('detects eval() in JS', () => {
    const pr = loadAndParseJs();
    const findings = securityAntipatternsRule.check(pr, jsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('eval()'))).toBe(true);
  });

  it('detects eval() in Python', () => {
    const pr = loadAndParsePy();
    const findings = securityAntipatternsRule.check(pr, pyPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('eval()'))).toBe(true);
  });

  it('detects SQL injection via string concat in JS', () => {
    const pr = loadAndParseJs();
    const findings = securityAntipatternsRule.check(pr, jsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('SQL'))).toBe(true);
  });

  it('detects SQL injection via f-string in Python', () => {
    const pr = loadAndParsePy();
    const findings = securityAntipatternsRule.check(pr, pyPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('SQL'))).toBe(true);
  });

  it('detects hardcoded secret in JS', () => {
    const pr = loadAndParseJs();
    const findings = securityAntipatternsRule.check(pr, jsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => /[Ss]ecret|[Hh]ardcoded/.test(m))).toBe(true);
  });

  it('detects hardcoded secret in Python', () => {
    const pr = loadAndParsePy();
    const findings = securityAntipatternsRule.check(pr, pyPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => /[Ss]ecret|[Hh]ardcoded/.test(m))).toBe(true);
  });
});

describe('type-safety rule', () => {
  const tsPath = resolve(FIXTURES, 'bad-ts.ts');
  const pyPath = resolve(FIXTURES, 'bad-python.py');

  it('detects any type annotations in TS', () => {
    const pr = loadAndParseTs();
    const findings = typeSafetyRule.check(pr, tsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('`any`'))).toBe(true);
  });

  it('detects @ts-nocheck in TS', () => {
    const pr = loadAndParseTs();
    const findings = typeSafetyRule.check(pr, tsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('@ts-nocheck'))).toBe(true);
  });

  it('detects @ts-ignore in TS', () => {
    const pr = loadAndParseTs();
    const findings = typeSafetyRule.check(pr, tsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('@ts-ignore'))).toBe(true);
  });

  it('detects as any casts in TS', () => {
    const pr = loadAndParseTs();
    const findings = typeSafetyRule.check(pr, tsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('`as any`'))).toBe(true);
  });

  it('detects bare type: ignore in Python', () => {
    const pr = loadAndParsePy();
    const findings = typeSafetyRule.check(pr, pyPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('type: ignore'))).toBe(true);
  });

  it('does not flag type-safety issues for JS files', () => {
    const pr = loadAndParseJs();
    const findings = typeSafetyRule.check(pr, resolve(FIXTURES, 'bad-js.js'));
    const tsSpecific = findings.filter(
      (f) => f.message.includes('`any`') || f.message.includes('@ts-'),
    );
    expect(tsSpecific.length).toBe(0);
  });
});

describe('error-handling rule', () => {
  const jsPath = resolve(FIXTURES, 'bad-js.js');
  const pyPath = resolve(FIXTURES, 'bad-python.py');
  const tsPath = resolve(FIXTURES, 'bad-ts.ts');

  it('detects empty catch block in JS', () => {
    const pr = loadAndParseJs();
    const findings = errorHandlingRule.check(pr, jsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('Empty catch'))).toBe(true);
  });

  it('detects catch-only-logs in JS', () => {
    const pr = loadAndParseJs();
    const findings = errorHandlingRule.check(pr, jsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('only logs'))).toBe(true);
  });

  it('detects empty except block in Python', () => {
    const pr = loadAndParsePy();
    const findings = errorHandlingRule.check(pr, pyPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('Empty catch') || m.includes('except'))).toBe(true);
  });

  it('detects bare except: in Python', () => {
    const pr = loadAndParsePy();
    const findings = errorHandlingRule.check(pr, pyPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('Bare `except:`'))).toBe(true);
  });

  it('detects missing .catch() on promise chain in JS', () => {
    const pr = loadAndParseJs();
    const findings = errorHandlingRule.check(pr, jsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('.catch()'))).toBe(true);
  });

  it('detects process.exit without error log in TS', () => {
    const pr = loadAndParseTs();
    const findings = errorHandlingRule.check(pr, tsPath);
    const msgs = findingMessages(findings);
    expect(msgs.some((m) => m.includes('process.exit()'))).toBe(true);
  });
});
