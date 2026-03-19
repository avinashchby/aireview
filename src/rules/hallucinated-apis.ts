import { Rule, Finding, ParserResult, FunctionCall } from '../types.js';

interface ApiEntry {
  object: string;
  method: string;
  message: string;
  fix: string;
  severity: 'error' | 'warning';
}

/** JS/TS hallucinated API database. */
const JS_APIS: ApiEntry[] = [
  { object: 'fs', method: 'readFileAsync', message: "'fs.readFileAsync' does not exist", fix: "Use 'fs.promises.readFile'", severity: 'error' },
  { object: 'fs', method: 'writeFileAsync', message: "'fs.writeFileAsync' does not exist", fix: "Use 'fs.promises.writeFile'", severity: 'error' },
  { object: 'fs', method: 'existsAsync', message: "'fs.existsAsync' does not exist", fix: "Use 'fs.promises.access'", severity: 'error' },
  { object: '', method: 'flatten', message: "'array.flatten()' does not exist", fix: "Use 'array.flat()' instead", severity: 'error' },
  { object: '', method: 'contains', message: "'.contains()' is not a standard JS method", fix: "Use '.includes()' instead", severity: 'error' },
  { object: 'Buffer', method: 'constructor', message: "'new Buffer()' is deprecated and insecure", fix: "Use 'Buffer.from()' or 'Buffer.alloc()'", severity: 'warning' },
  { object: 'crypto', method: 'createCipher', message: "'crypto.createCipher' is deprecated", fix: "Use 'crypto.createCipheriv' with an IV", severity: 'warning' },
  { object: 'process.env', method: 'get', message: "'process.env.get()' does not exist", fix: "Access env vars directly: process.env.KEY", severity: 'error' },
  { object: 'Math', method: 'clamp', message: "'Math.clamp()' does not exist", fix: "Use 'Math.min(Math.max(value, min), max)'", severity: 'error' },
  { object: 'console', method: 'warning', message: "'console.warning()' does not exist", fix: "Use 'console.warn()'", severity: 'error' },
  { object: 'Promise', method: 'allResolved', message: "'Promise.allResolved' does not exist", fix: "Use 'Promise.allSettled()'", severity: 'error' },
  { object: 'document', method: 'query', message: "'document.query()' does not exist", fix: "Use 'document.querySelector()'", severity: 'error' },
  { object: 'object', method: 'hasKey', message: "'.hasKey()' does not exist in JS", fix: "Use 'Object.hasOwn(obj, key)' or 'obj.hasOwnProperty(key)'", severity: 'error' },
  { object: 'path', method: 'exists', message: "'path.exists' does not exist", fix: "Use 'fs.existsSync()' or 'fs.promises.access()'", severity: 'error' },
];

/** Python hallucinated API database. */
const PY_APIS: ApiEntry[] = [
  { object: 'pd', method: 'read_yaml', message: "'pd.read_yaml' does not exist in pandas", fix: "Use 'yaml.safe_load()' with PyYAML, then 'pd.DataFrame()'", severity: 'error' },
  { object: 'pd.DataFrame', method: 'to_yaml', message: "'DataFrame.to_yaml' is not a built-in method", fix: "Use 'yaml.dump(df.to_dict())'", severity: 'error' },
  { object: 'os.path', method: 'makedirs', message: "'os.path.makedirs' does not exist", fix: "Use 'os.makedirs()'", severity: 'error' },
  { object: '', method: 'add', message: "'list.add()' does not exist in Python", fix: "Use 'list.append()' or 'set.add()'", severity: 'error' },
  { object: 'dict', method: 'has_key', message: "'dict.has_key()' was removed in Python 3", fix: "Use 'key in dict' instead", severity: 'error' },
  { object: 'requests.get()', method: 'body', message: "'response.body' does not exist in requests", fix: "Use 'response.text' or 'response.content'", severity: 'error' },
  { object: 'np.array', method: 'shape', message: "'np.array.shape()' — shape is a property, not a method", fix: "Use 'array.shape' without parentheses", severity: 'error' },
  { object: 'torch.cuda', method: 'memory', message: "'torch.cuda.memory()' does not exist", fix: "Use 'torch.cuda.memory_allocated()'", severity: 'error' },
];

/**
 * Build a lookup key from object and method.
 * For entries with empty object, the match is method-only.
 */
function buildKey(obj: string, method: string): string {
  return obj ? `${obj}.${method}` : `.${method}`;
}

/** Build lookup maps for fast matching. */
function buildLookup(entries: ApiEntry[]): Map<string, ApiEntry> {
  const map = new Map<string, ApiEntry>();
  for (const entry of entries) {
    map.set(buildKey(entry.object, entry.method), entry);
  }
  return map;
}

const jsLookup = buildLookup(JS_APIS);
const pyLookup = buildLookup(PY_APIS);

/** Check a function call against an API database. */
function matchCall(
  call: FunctionCall,
  lookup: Map<string, ApiEntry>,
): ApiEntry | null {
  // Try exact match with object
  if (call.object) {
    const exactKey = buildKey(call.object, call.method);
    const exact = lookup.get(exactKey);
    if (exact) return exact;
  }

  // Try method-only match (entries with empty object)
  const methodKey = buildKey('', call.method);
  return lookup.get(methodKey) ?? null;
}

/** Detect "new Buffer" pattern from function calls. */
function isNewBuffer(call: FunctionCall): boolean {
  return call.object === 'Buffer' && call.method === 'constructor';
}

/** Create a finding for a hallucinated API call. */
function createFinding(
  call: FunctionCall,
  entry: ApiEntry,
  filePath: string,
): Finding {
  const snippet = call.object
    ? `${call.object}.${call.method}()`
    : `${call.method}()`;

  return {
    ruleId: 'hallucinated-apis',
    category: 'hallucinated-apis',
    severity: entry.severity,
    message: entry.message,
    filePath,
    line: call.line,
    column: call.column,
    snippet,
    explanation: entry.fix,
    fix: {
      description: entry.fix,
      line: call.line,
      column: call.column,
    },
  };
}

/**
 * Additional line-based checks for patterns hard to catch
 * via parsed function calls alone.
 */
function checkLinePatterns(
  lines: string[],
  isPython: boolean,
  filePath: string,
): Finding[] {
  const findings: Finding[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNum = i + 1;

    if (!isPython) {
      checkJsLinePattern(line, lineNum, filePath, findings);
    } else {
      checkPyLinePattern(line, lineNum, filePath, findings);
    }
  }
  return findings;
}

/** Check JS-specific line patterns. */
function checkJsLinePattern(
  line: string,
  lineNum: number,
  filePath: string,
  findings: Finding[],
): void {
  // new Buffer() pattern
  if (/\bnew\s+Buffer\s*\(/.test(line)) {
    findings.push({
      ruleId: 'hallucinated-apis',
      category: 'hallucinated-apis',
      severity: 'warning',
      message: "'new Buffer()' is deprecated and insecure",
      filePath,
      line: lineNum,
      column: line.indexOf('new Buffer') + 1,
      snippet: line.trim(),
      explanation: "Use 'Buffer.from()' or 'Buffer.alloc()'",
      fix: { description: "Use 'Buffer.from()' or 'Buffer.alloc()'", line: lineNum },
    });
  }

  // element.on() without jQuery context
  if (/\.on\s*\(\s*['"]/.test(line) && !/\$|\bjQuery\b/.test(line)) {
    if (/\belement\b|\bdocument\b|\bwindow\b/.test(line)) {
      findings.push({
        ruleId: 'hallucinated-apis',
        category: 'hallucinated-apis',
        severity: 'warning',
        message: "'.on()' is jQuery syntax, not native DOM",
        filePath,
        line: lineNum,
        column: line.indexOf('.on(') + 1,
        snippet: line.trim(),
        explanation: "Use 'addEventListener()' for native DOM elements",
        fix: { description: "Use 'addEventListener()' instead", line: lineNum },
      });
    }
  }
}

/** Check Python-specific line patterns. */
function checkPyLinePattern(
  line: string,
  lineNum: number,
  filePath: string,
  findings: Finding[],
): void {
  // json.loads(file) when json.load(file) is intended
  if (/\bjson\.loads\s*\(\s*(?:f|file|fp|fh|open)\b/.test(line)) {
    findings.push({
      ruleId: 'hallucinated-apis',
      category: 'hallucinated-apis',
      severity: 'warning',
      message: "'json.loads()' takes a string, not a file object",
      filePath,
      line: lineNum,
      column: line.indexOf('json.loads') + 1,
      snippet: line.trim(),
      explanation: "Use 'json.load(file)' for file objects, 'json.loads(string)' for strings",
      fix: { description: "Use 'json.load()' for file objects", line: lineNum },
    });
  }

  // asyncio.create_task outside async context (heuristic)
  if (/\basyncio\.create_task\b/.test(line)) {
    findings.push({
      ruleId: 'hallucinated-apis',
      category: 'hallucinated-apis',
      severity: 'warning',
      message: "'asyncio.create_task()' requires a running event loop",
      filePath,
      line: lineNum,
      column: line.indexOf('asyncio.create_task') + 1,
      snippet: line.trim(),
      explanation: "Ensure this is called within an async function with a running event loop",
      fix: { description: "Call within an 'async def' function while the event loop is running", line: lineNum },
    });
  }
}

/** The hallucinated-apis rule. */
export const hallucinatedApisRule: Rule = {
  id: 'hallucinated-apis',
  category: 'hallucinated-apis',
  severity: 'error',
  languages: ['javascript', 'typescript', 'python'],
  description: 'Detect function/method calls commonly hallucinated by LLMs.',

  check(parserResult: ParserResult, filePath: string): Finding[] {
    const isPython = parserResult.language === 'python';
    const lookup = isPython ? pyLookup : jsLookup;
    const findings: Finding[] = [];

    for (const call of parserResult.functionCalls) {
      const entry = matchCall(call, lookup);
      if (entry) {
        findings.push(createFinding(call, entry, filePath));
      }
    }

    const lineFindings = checkLinePatterns(
      parserResult.lines, isPython, filePath,
    );
    findings.push(...lineFindings);

    return findings;
  },
};
