import { parseTypeScript } from './typescript-parser.js';
import { parsePython } from './python-parser.js';
import type { ParserResult, Language } from '../types.js';

/** Map of file extensions to their parser functions. */
const PARSER_MAP: Record<string, (source: string, filePath: string) => ParserResult> = {
  '.ts': parseTypeScript,
  '.tsx': parseTypeScript,
  '.js': parseTypeScript,
  '.jsx': parseTypeScript,
  '.py': parsePython,
};

/** Map of file extensions to their language identifier. */
const LANGUAGE_MAP: Record<string, Language> = {
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.py': 'python',
};

/** Get the supported file extensions. */
export function getSupportedExtensions(): string[] {
  return Object.keys(PARSER_MAP);
}

/** Determine the language of a file by its extension. */
export function getLanguage(filePath: string): Language | null {
  const ext = getExtension(filePath);
  return LANGUAGE_MAP[ext] ?? null;
}

/** Parse a source file into a structured ParserResult. */
export function parseFile(source: string, filePath: string): ParserResult {
  const ext = getExtension(filePath);
  const parser = PARSER_MAP[ext];
  if (!parser) {
    throw new Error(`Unsupported file extension: ${ext}`);
  }
  return parser(source, filePath);
}

/** Extract the file extension from a path. */
function getExtension(filePath: string): string {
  const match = filePath.match(/\.[^.]+$/);
  return match ? match[0] : '';
}
