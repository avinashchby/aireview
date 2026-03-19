import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseTypeScript } from '../src/parsers/typescript-parser.js';
import { parsePython } from '../src/parsers/python-parser.js';

const FIXTURES = resolve(__dirname, 'fixtures');

function loadFixture(name: string): string {
  return readFileSync(resolve(FIXTURES, name), 'utf-8');
}

describe('TypeScript parser', () => {
  const jsSource = loadFixture('bad-js.js');
  const tsSource = loadFixture('bad-ts.ts');
  const jsResult = parseTypeScript(jsSource, 'bad-js.js');
  const tsResult = parseTypeScript(tsSource, 'bad-ts.ts');

  it('detects language from file extension', () => {
    expect(jsResult.language).toBe('javascript');
    expect(tsResult.language).toBe('typescript');
  });

  it('does not extract require-style imports (only ES imports)', () => {
    // The TS parser only handles `import` declarations, not `require()`.
    // bad-js.js uses CommonJS require(), so no imports are extracted.
    const sources = jsResult.imports.map((i) => i.source);
    expect(sources).not.toContain('fs');
    expect(sources).not.toContain('axios-retry-interceptor');
    expect(jsResult.imports.length).toBe(0);
  });

  it('extracts ES import from TS', () => {
    const sources = tsResult.imports.map((i) => i.source);
    expect(sources).toContain('nonexistent-package');
  });

  it('extracts import specifiers', () => {
    const imp = tsResult.imports.find(
      (i) => i.source === 'nonexistent-package',
    );
    expect(imp).toBeDefined();
    expect(imp!.specifiers).toContain('something');
  });

  it('extracts function calls from JS', () => {
    const methods = jsResult.functionCalls.map((c) => c.method);
    expect(methods).toContain('eval');
    expect(methods).toContain('readFileAsync');
    expect(methods).toContain('flatten');
  });

  it('extracts function declarations from JS', () => {
    const names = jsResult.functionDecls.map((d) => d.name);
    expect(names).toContain('getData');
    expect(names).toContain('process');
    expect(names).toContain('fetchStuff');
  });

  it('flags empty function bodies', () => {
    const process = jsResult.functionDecls.find((d) => d.name === 'process');
    expect(process).toBeDefined();
    expect(process!.isEmpty).toBe(true);
  });

  it('extracts comments from JS source', () => {
    const texts = jsResult.comments.map((c) => c.text);
    const hasTodo = texts.some((t) => /TODO/.test(t));
    expect(hasTodo).toBe(true);
  });

  it('extracts comments from TS source', () => {
    const texts = tsResult.comments.map((c) => c.text);
    const hasTsNocheck = texts.some((t) => /@ts-nocheck/.test(t));
    const hasTsIgnore = texts.some((t) => /@ts-ignore/.test(t));
    expect(hasTsNocheck).toBe(true);
    expect(hasTsIgnore).toBe(true);
  });

  it('extracts type annotations with isAny flag', () => {
    const anyAnns = tsResult.typeAnnotations.filter((ta) => ta.isAny);
    expect(anyAnns.length).toBeGreaterThanOrEqual(3);
  });

  it('extracts catch blocks from JS', () => {
    expect(jsResult.catchBlocks.length).toBe(2);
    const emptyCatch = jsResult.catchBlocks.find((cb) => cb.isEmpty);
    expect(emptyCatch).toBeDefined();
    const logCatch = jsResult.catchBlocks.find((cb) => cb.onlyLogs);
    expect(logCatch).toBeDefined();
  });

  it('extracts string literals from JS', () => {
    const values = jsResult.stringLiterals.map((s) => s.value);
    expect(values).toContain('hello');
    expect(values).toContain('./file.txt');
  });

  it('counts lines correctly', () => {
    expect(jsResult.lineCount).toBe(jsSource.split('\n').length);
    expect(tsResult.lineCount).toBe(tsSource.split('\n').length);
  });
});

describe('Python parser', () => {
  const pySource = loadFixture('bad-python.py');
  const pyResult = parsePython(pySource, 'bad-python.py');

  it('sets language to python', () => {
    expect(pyResult.language).toBe('python');
  });

  it('extracts plain import statements', () => {
    const sources = pyResult.imports.map((i) => i.source);
    expect(sources).toContain('pandas_profiling');
    expect(sources).toContain('json');
  });

  it('extracts from...import statements', () => {
    const fromImport = pyResult.imports.find(
      (i) => i.source === 'os.path',
    );
    expect(fromImport).toBeDefined();
    expect(fromImport!.specifiers).toContain('makedirs');
  });

  it('extracts function calls', () => {
    const methods = pyResult.functionCalls.map((c) => c.method);
    expect(methods).toContain('eval');
    expect(methods).toContain('has_key');
  });

  it('extracts function declarations', () => {
    const names = pyResult.functionDecls.map((d) => d.name);
    expect(names).toContain('process_data');
    expect(names).toContain('load_config');
    expect(names).toContain('fetch_data');
  });

  it('detects function with docstring + pass as non-empty', () => {
    // process_data has a docstring and `pass`, so the parser sees 3 body lines
    // and does not flag it as empty (docstring counts as content).
    const processData = pyResult.functionDecls.find(
      (d) => d.name === 'process_data',
    );
    expect(processData).toBeDefined();
    expect(processData!.bodyLineCount).toBe(3);
    expect(processData!.isEmpty).toBe(false);
  });

  it('extracts comments including TODO', () => {
    const texts = pyResult.comments.map((c) => c.text);
    const hasTodo = texts.some((t) => /TODO/.test(t));
    expect(hasTodo).toBe(true);
  });

  it('extracts except blocks', () => {
    expect(pyResult.catchBlocks.length).toBeGreaterThanOrEqual(1);
    const emptyCatch = pyResult.catchBlocks.find((cb) => cb.isEmpty);
    expect(emptyCatch).toBeDefined();
  });

  it('counts lines correctly', () => {
    expect(pyResult.lineCount).toBe(pySource.split('\n').length);
  });
});
