import * as fs from 'node:fs';
import * as path from 'node:path';
import { Rule, Finding, ParserResult, RuleCategory, Severity, Language } from '../types.js';

/** JS/TS packages commonly hallucinated by LLMs. */
const JS_HALLUCINATED: Set<string> = new Set([
  'langchain-core',
  'openai-functions',
  'react-query',
  'axios-retry-interceptor',
  'express-validator-sanitizer',
  'mongoose-paginate-v3',
  'lodash.deepmerge',
  'fs-extra-promise',
  'node-fetch-retry',
]);

/** Python packages commonly hallucinated by LLMs. */
const PY_HALLUCINATED: Set<string> = new Set([
  'langchain_experimental',
  'openai.functions',
  'pandas_profiling',
  'sklearn.metrics.plot_confusion_matrix',
  'torch.cuda.memory',
]);

/** Well-known Python stdlib modules (partial list covering common ones). */
const PY_STDLIB: Set<string> = new Set([
  'os', 'sys', 'json', 'math', 'random', 're', 'datetime', 'collections',
  'itertools', 'functools', 'pathlib', 'typing', 'abc', 'io', 'copy',
  'hashlib', 'hmac', 'secrets', 'csv', 'sqlite3', 'subprocess', 'shutil',
  'tempfile', 'glob', 'fnmatch', 'logging', 'unittest', 'threading',
  'multiprocessing', 'asyncio', 'socket', 'http', 'urllib', 'email',
  'html', 'xml', 'argparse', 'configparser', 'dataclasses', 'enum',
  'string', 'textwrap', 'struct', 'codecs', 'pprint', 'traceback',
  'warnings', 'contextlib', 'inspect', 'dis', 'pickle', 'shelve',
  'marshal', 'dbm', 'gzip', 'bz2', 'lzma', 'zipfile', 'tarfile',
  'stat', 'fileinput', 'time', 'calendar', 'heapq', 'bisect', 'array',
  'weakref', 'types', 'operator', 'decimal', 'fractions', 'statistics',
  'cmath', 'signal', 'mmap', 'ctypes', 'concurrent', 'queue',
  'sched', 'select', 'selectors', 'ssl', 'ftplib', 'imaplib',
  'smtplib', 'uuid', 'xmlrpc', 'ipaddress', 'base64', 'binascii',
  'token', 'tokenize', 'ast', 'compileall', 'pdb', 'profile', 'timeit',
  'importlib', 'pkgutil', 'site', 'venv', 'platform', 'errno',
  'builtins', '__future__',
]);

/**
 * Walk upward from startDir to find package.json
 * and return its dependencies + devDependencies as a Set.
 */
function findJsDependencies(startDir: string): Set<string> | null {
  let dir = startDir;
  for (let i = 0; i < 20; i++) {
    const pkgPath = path.join(dir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      return parsePackageJson(pkgPath);
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/** Parse package.json and return combined dependency names. */
function parsePackageJson(pkgPath: string): Set<string> {
  try {
    const raw = fs.readFileSync(pkgPath, 'utf-8');
    const pkg = JSON.parse(raw) as Record<string, unknown>;
    const deps = new Set<string>();
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
      const obj = pkg[field];
      if (obj && typeof obj === 'object') {
        for (const name of Object.keys(obj as Record<string, unknown>)) {
          deps.add(name);
        }
      }
    }
    return deps;
  } catch {
    return new Set();
  }
}

/**
 * Walk upward from startDir to find requirements.txt or pyproject.toml
 * and return declared dependency names as a Set.
 */
function findPyDependencies(startDir: string): Set<string> {
  let dir = startDir;
  const deps = new Set<string>();
  for (let i = 0; i < 20; i++) {
    collectPyDeps(path.join(dir, 'requirements.txt'), deps);
    collectPyDeps(path.join(dir, 'pyproject.toml'), deps);
    if (deps.size > 0) return deps;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return deps;
}

/** Parse requirements.txt or pyproject.toml for dependency names. */
function collectPyDeps(filePath: string, deps: Set<string>): void {
  if (!fs.existsSync(filePath)) return;
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    if (filePath.endsWith('.txt')) {
      parseRequirementsTxt(content, deps);
    } else {
      parsePyprojectToml(content, deps);
    }
  } catch {
    // Ignore read errors.
  }
}

/** Extract package names from requirements.txt lines. */
function parseRequirementsTxt(content: string, deps: Set<string>): void {
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('-')) continue;
    const name = trimmed.split(/[>=<!~\s]/)[0];
    if (name) deps.add(name.toLowerCase());
  }
}

/** Extract package names from pyproject.toml (simple heuristic). */
function parsePyprojectToml(content: string, deps: Set<string>): void {
  const depPattern = /^\s*"([^">=<!\s]+)/;
  for (const line of content.split('\n')) {
    const match = depPattern.exec(line.trim());
    if (match?.[1]) {
      deps.add(match[1].toLowerCase());
    }
  }
}

/** Extract the top-level package name from an import source. */
function topLevelPkg(source: string): string {
  if (source.startsWith('@')) {
    const parts = source.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : source;
  }
  return source.split('/')[0];
}

/** Check a single JS/TS import against known deps and hallucinated list. */
function checkJsImport(
  imp: { source: string; line: number; column: number; isRelative: boolean },
  filePath: string,
  jsDeps: Set<string> | null,
): Finding | null {
  if (imp.isRelative) {
    return makeFinding(
      imp.line, imp.column, imp.source,
      `Relative import '${imp.source}' — verify the file exists`,
      'Ensure the referenced module is present in the project.',
      'info', filePath,
    );
  }

  const pkg = topLevelPkg(imp.source);

  if (JS_HALLUCINATED.has(pkg)) {
    return makeFinding(
      imp.line, imp.column, imp.source,
      `'${pkg}' is a commonly hallucinated package — it likely does not exist`,
      knownHallucinationHint(pkg),
      'error', filePath,
    );
  }

  if (jsDeps && !jsDeps.has(pkg) && !isNodeBuiltin(pkg)) {
    return makeFinding(
      imp.line, imp.column, imp.source,
      `'${pkg}' not found in package.json — possible phantom import`,
      'Add the package to dependencies or verify the package name.',
      'warning', filePath,
    );
  }
  return null;
}

/** Check a single Python import against known deps and hallucinated list. */
function checkPyImport(
  imp: { source: string; line: number; column: number; isRelative: boolean },
  filePath: string,
  pyDeps: Set<string>,
): Finding | null {
  if (imp.isRelative) {
    return makeFinding(
      imp.line, imp.column, imp.source,
      `Relative import '${imp.source}' — verify the module exists`,
      'Ensure the referenced module is present in the project.',
      'info', filePath,
    );
  }

  const fullSource = imp.source;
  const topLevel = fullSource.split('.')[0];

  if (PY_HALLUCINATED.has(fullSource) || PY_HALLUCINATED.has(topLevel)) {
    return makeFinding(
      imp.line, imp.column, fullSource,
      `'${fullSource}' is a commonly hallucinated Python package`,
      pyHallucinationHint(fullSource),
      'error', filePath,
    );
  }

  if (PY_STDLIB.has(topLevel)) return null;

  if (pyDeps.size > 0 && !pyDeps.has(topLevel.toLowerCase())) {
    return makeFinding(
      imp.line, imp.column, fullSource,
      `'${topLevel}' not found in requirements — possible phantom import`,
      'Add the package to requirements.txt or pyproject.toml.',
      'warning', filePath,
    );
  }
  return null;
}

/** Known Node.js built-in modules (module-level constant to avoid re-allocation). */
const NODE_BUILTINS = new Set([
  'node:fs', 'node:path', 'node:os', 'node:crypto', 'node:http',
  'node:https', 'node:url', 'node:util', 'node:stream', 'node:events',
  'node:child_process', 'node:buffer', 'node:assert', 'node:net',
  'node:tls', 'node:dns', 'node:zlib', 'node:querystring', 'node:readline',
  'node:worker_threads', 'node:cluster', 'node:perf_hooks', 'node:timers',
  'node:v8', 'node:vm', 'node:async_hooks', 'node:diagnostics_channel',
  'node:test', 'node:module',
  'fs', 'path', 'os', 'crypto', 'http', 'https', 'url', 'util',
  'stream', 'events', 'child_process', 'buffer', 'assert', 'net',
  'tls', 'dns', 'zlib', 'querystring', 'readline', 'worker_threads',
  'cluster', 'perf_hooks', 'timers', 'v8', 'vm', 'async_hooks',
  'diagnostics_channel', 'test', 'module', 'console', 'process',
  'timers/promises', 'fs/promises', 'stream/promises', 'dns/promises',
  'readline/promises',
]);

function isNodeBuiltin(pkg: string): boolean {
  return NODE_BUILTINS.has(pkg);
}

/** Create a Finding for phantom-imports rule. */
function makeFinding(
  line: number, column: number, snippet: string,
  message: string, explanation: string,
  severity: Severity, filePath: string,
): Finding {
  return {
    ruleId: 'phantom-imports',
    category: 'phantom-imports',
    severity,
    message,
    filePath,
    line,
    column,
    snippet,
    explanation,
  };
}

/** Provide correction hints for known JS hallucinated packages. */
function knownHallucinationHint(pkg: string): string {
  const hints: Record<string, string> = {
    'react-query': "Use '@tanstack/react-query' instead.",
    'openai-functions': "Use the 'openai' package — functions API is built in.",
    'langchain-core': "Use '@langchain/core' (scoped package).",
    'lodash.deepmerge': "Use 'lodash.merge' or 'deepmerge' package.",
    'fs-extra-promise': "Use 'fs-extra' — it already supports promises.",
    'node-fetch-retry': "Use 'node-fetch' with custom retry logic or 'fetch-retry'.",
  };
  return hints[pkg] ?? 'This package does not exist on npm. Verify the correct name.';
}

/** Provide correction hints for known Python hallucinated packages. */
function pyHallucinationHint(pkg: string): string {
  const hints: Record<string, string> = {
    'pandas_profiling': "Use 'ydata-profiling' (renamed).",
    'sklearn.metrics.plot_confusion_matrix': "Use 'sklearn.metrics.ConfusionMatrixDisplay.from_estimator'.",
    'torch.cuda.memory': "Use 'torch.cuda.memory_allocated()' or 'torch.cuda.memory_reserved()'.",
    'openai.functions': "Functions API is part of the main 'openai' package.",
    'langchain_experimental': "Verify exact package name — may be 'langchain-experimental' on PyPI.",
  };
  return hints[pkg] ?? 'This package may not exist. Verify the correct name.';
}

/** The phantom-imports rule. */
export const phantomImportsRule: Rule = {
  id: 'phantom-imports',
  category: 'phantom-imports',
  severity: 'warning',
  languages: ['javascript', 'typescript', 'python'],
  description: 'Detect imports of packages that likely do not exist or are hallucinated.',

  check(parserResult: ParserResult, filePath: string): Finding[] {
    const findings: Finding[] = [];
    const dir = path.dirname(filePath);
    const isPython = parserResult.language === 'python';

    if (isPython) {
      const pyDeps = findPyDependencies(dir);
      for (const imp of parserResult.imports) {
        const f = checkPyImport(imp, filePath, pyDeps);
        if (f) findings.push(f);
      }
    } else {
      const jsDeps = findJsDependencies(dir);
      for (const imp of parserResult.imports) {
        const f = checkJsImport(imp, filePath, jsDeps);
        if (f) findings.push(f);
      }
    }

    return findings;
  },
};
