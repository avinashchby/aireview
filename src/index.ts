/** Programmatic API for aireview. */
export { scan } from './scanner/index.js';
export type {
  Severity,
  RuleCategory,
  Language,
  FixSuggestion,
  Finding,
  FileResult,
  ScanResult,
  ScanOptions,
  ParsedImport,
  FunctionCall,
  FunctionDecl,
  Comment,
  TypeAnnotation,
  CatchBlock,
  StringLiteral,
  ParserResult,
  Rule,
  RuleContext,
  AireviewConfig,
} from './types.js';
