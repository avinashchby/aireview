import type {
  ParsedImport,
  FunctionCall,
  FunctionDecl,
  Comment,
  CatchBlock,
  StringLiteral,
  ParserResult,
  TypeAnnotation,
} from '../types.js';

/** Parse a Python source file using regex-based extraction. */
export function parsePython(source: string, filePath: string): ParserResult {
  const lines = source.split('\n');
  return {
    language: 'python',
    imports: extractImports(lines),
    functionCalls: extractFunctionCalls(lines),
    functionDecls: extractFunctionDecls(lines),
    comments: extractComments(lines),
    typeAnnotations: [] as TypeAnnotation[],
    catchBlocks: extractExceptBlocks(lines),
    stringLiterals: extractStringLiterals(lines),
    lines,
    lineCount: lines.length,
  };
}

/** Extract import and from...import statements. */
function extractImports(lines: string[]): ParsedImport[] {
  const results: ParsedImport[] = [];
  const importRe = /^import\s+(\S+)/;
  const fromRe = /^from\s+(\S+)\s+import\s+(.+)/;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trimStart();
    const fromMatch = trimmed.match(fromRe);
    if (fromMatch) {
      const source = fromMatch[1];
      const specs = fromMatch[2].split(',').map((s) => s.trim()).filter(Boolean);
      results.push({
        source,
        line: i + 1,
        column: lines[i].indexOf(trimmed) + 1,
        isRelative: source.startsWith('.'),
        specifiers: specs,
      });
      continue;
    }
    const impMatch = trimmed.match(importRe);
    if (impMatch) {
      results.push({
        source: impMatch[1],
        line: i + 1,
        column: lines[i].indexOf(trimmed) + 1,
        isRelative: impMatch[1].startsWith('.'),
        specifiers: [impMatch[1]],
      });
    }
  }
  return results;
}

/** Extract function call patterns like `obj.method(...)` or `func(...)`. */
function extractFunctionCalls(lines: string[]): FunctionCall[] {
  const results: FunctionCall[] = [];
  const callRe = /(?:(\w+)\.)?(\w+)\s*\(/g;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trimStart().startsWith('#')) continue;
    if (line.trimStart().startsWith('def ')) continue;
    if (line.trimStart().startsWith('class ')) continue;

    let match: RegExpExecArray | null;
    callRe.lastIndex = 0;
    while ((match = callRe.exec(line)) !== null) {
      results.push({
        object: match[1] || undefined,
        method: match[2],
        line: i + 1,
        column: match.index + 1,
        args: 0, // Cannot reliably count args with regex
      });
    }
  }
  return results;
}

/** Extract def declarations with empty body detection. */
function extractFunctionDecls(lines: string[]): FunctionDecl[] {
  const results: FunctionDecl[] = [];
  const defRe = /^(\s*)def\s+(\w+)\s*\(([^)]*)\)/;

  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(defRe);
    if (!match) continue;

    const indent = match[1].length;
    const name = match[2];
    const paramsStr = match[3].trim();
    const params = paramsStr ? paramsStr.split(',').map((p) => p.trim().split(':')[0].trim()) : [];
    const endLine = findBlockEnd(lines, i, indent);
    const bodyLines = lines.slice(i + 1, endLine + 1);
    const nonEmptyBody = bodyLines.filter((l) => l.trim() && !l.trimStart().startsWith('#'));
    const isEmpty = isEmptyPythonBody(nonEmptyBody);
    const returnsNullish = checkPythonReturnsNone(nonEmptyBody);
    const hasReturnType = /\)\s*->/.test(lines[i]);

    results.push({
      name,
      line: i + 1,
      endLine: endLine + 1,
      params,
      hasReturnType,
      bodyLineCount: bodyLines.length,
      isEmpty,
      returnsNullish,
    });
  }
  return results;
}

/** Find the last line of an indented block. */
function findBlockEnd(lines: string[], startLine: number, defIndent: number): number {
  let end = startLine;
  for (let i = startLine + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) { end = i; continue; }
    const lineIndent = line.length - line.trimStart().length;
    if (lineIndent <= defIndent) break;
    end = i;
  }
  return end;
}

/** Check if a Python function body is empty (pass or ...). */
function isEmptyPythonBody(bodyLines: string[]): boolean {
  if (bodyLines.length === 0) return true;
  if (bodyLines.length === 1) {
    const t = bodyLines[0].trim();
    return t === 'pass' || t === '...';
  }
  return false;
}

/** Check if a Python function only returns None. */
function checkPythonReturnsNone(bodyLines: string[]): boolean {
  if (bodyLines.length !== 1) return false;
  const t = bodyLines[0].trim();
  return t === 'return' || t === 'return None';
}

/** Extract # comments. */
function extractComments(lines: string[]): Comment[] {
  const results: Comment[] = [];
  for (let i = 0; i < lines.length; i++) {
    const idx = findCommentStart(lines[i]);
    if (idx >= 0) {
      results.push({
        text: lines[i].slice(idx),
        line: i + 1,
        column: idx + 1,
      });
    }
  }
  return results;
}

/** Find the start index of a # comment outside strings. */
function findCommentStart(line: string): number {
  let inString: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inString) {
      if (ch === inString && line[i - 1] !== '\\') inString = null;
    } else if (ch === '"' || ch === "'") {
      inString = ch;
    } else if (ch === '#') {
      return i;
    }
  }
  return -1;
}

/** Extract try/except blocks. */
function extractExceptBlocks(lines: string[]): CatchBlock[] {
  const results: CatchBlock[] = [];
  const exceptRe = /^(\s*)except\s*(.*?):\s*$/;

  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(exceptRe);
    if (!match) continue;

    const indent = match[1].length;
    const paramStr = match[2].trim();
    const paramName = extractExceptParam(paramStr);
    const endLine = findBlockEnd(lines, i, indent);
    const bodyLines = lines.slice(i + 1, endLine + 1).filter((l) => l.trim());
    const isEmpty = bodyLines.length === 0 || bodyLines.every((l) => l.trim() === 'pass');
    const onlyLogs = !isEmpty && bodyLines.every((l) => /print\s*\(/.test(l));

    results.push({
      line: i + 1,
      endLine: endLine + 1,
      paramName: paramName || undefined,
      bodyLineCount: bodyLines.length,
      isEmpty,
      onlyLogs,
    });
  }
  return results;
}

/** Extract parameter name from except clause. */
function extractExceptParam(paramStr: string): string | null {
  if (!paramStr) return null;
  const asMatch = paramStr.match(/\bas\s+(\w+)/);
  if (asMatch) return asMatch[1];
  return null;
}

/** Extract string literals from Python source. */
function extractStringLiterals(lines: string[]): StringLiteral[] {
  const results: StringLiteral[] = [];
  const strRe = /("""|'''|"|'|`)((?:\\.|(?!\1).)*?)\1/g;

  for (let i = 0; i < lines.length; i++) {
    let match: RegExpExecArray | null;
    strRe.lastIndex = 0;
    while ((match = strRe.exec(lines[i])) !== null) {
      const quote = match[1];
      let quoteStyle: 'single' | 'double' | 'backtick' = 'double';
      if (quote.startsWith("'")) quoteStyle = 'single';
      else if (quote.startsWith('`')) quoteStyle = 'backtick';

      results.push({
        value: match[2],
        line: i + 1,
        column: match.index + 1,
        quoteStyle,
      });
    }
  }
  return results;
}
