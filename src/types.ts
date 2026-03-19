/** Severity level for a finding. */
export type Severity = 'error' | 'warning' | 'info';

/** Categories of rules that detect LLM hallucination patterns. */
export type RuleCategory =
  | 'phantom-imports'
  | 'hallucinated-apis'
  | 'placeholder-code'
  | 'confidence-patterns'
  | 'security-antipatterns'
  | 'type-safety'
  | 'error-handling';

/** Supported source languages. */
export type Language = 'javascript' | 'typescript' | 'python';

/** A suggested fix for a finding. */
export interface FixSuggestion {
  description: string;
  replacement?: string;
  line: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
}

/** A single issue detected by a rule. */
export interface Finding {
  ruleId: string;
  category: RuleCategory;
  severity: Severity;
  message: string;
  filePath: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  snippet: string;
  explanation: string;
  fix?: FixSuggestion;
}

/** Results for a single scanned file. */
export interface FileResult {
  filePath: string;
  language: Language;
  findings: Finding[];
  confidenceScore: number;
  lineCount: number;
}

/** Aggregate results of a full scan. */
export interface ScanResult {
  files: FileResult[];
  totalFindings: number;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  scannedFiles: number;
  duration: number;
}

/** Options passed to the scanner. */
export interface ScanOptions {
  paths: string[];
  diff?: boolean | string;
  ci?: boolean;
  format?: 'text' | 'json';
  fix?: boolean;
  severity?: Severity;
  ignore?: string[];
  config?: string;
}

/** A parsed import statement. */
export interface ParsedImport {
  source: string;
  line: number;
  column: number;
  isRelative: boolean;
  specifiers: string[];
}

/** A parsed function/method call. */
export interface FunctionCall {
  object?: string;
  method: string;
  line: number;
  column: number;
  args: number;
}

/** A parsed function declaration. */
export interface FunctionDecl {
  name: string;
  line: number;
  endLine: number;
  params: string[];
  hasReturnType: boolean;
  bodyLineCount: number;
  isEmpty: boolean;
  returnsNullish: boolean;
}

/** A parsed comment. */
export interface Comment {
  text: string;
  line: number;
  column: number;
}

/** A parsed type annotation. */
export interface TypeAnnotation {
  text: string;
  line: number;
  column: number;
  isAny: boolean;
}

/** A parsed catch block. */
export interface CatchBlock {
  line: number;
  endLine: number;
  paramName?: string;
  bodyLineCount: number;
  isEmpty: boolean;
  onlyLogs: boolean;
}

/** A parsed string literal. */
export interface StringLiteral {
  value: string;
  line: number;
  column: number;
  quoteStyle: 'single' | 'double' | 'backtick';
}

/** Full result from parsing a source file. */
export interface ParserResult {
  language: Language;
  imports: ParsedImport[];
  functionCalls: FunctionCall[];
  functionDecls: FunctionDecl[];
  comments: Comment[];
  typeAnnotations: TypeAnnotation[];
  catchBlocks: CatchBlock[];
  stringLiterals: StringLiteral[];
  lines: string[];
  lineCount: number;
}

/** A rule that checks parsed code for issues. */
export interface Rule {
  id: string;
  category: RuleCategory;
  severity: Severity;
  languages: Language[];
  description: string;
  check(parserResult: ParserResult, filePath: string): Finding[];
}

/** Context passed to rule checks. */
export interface RuleContext {
  parserResult: ParserResult;
  filePath: string;
  sourceText: string;
}

/** Configuration for aireview. */
export interface AireviewConfig {
  rules?: Record<string, 'off' | 'warn' | 'error'>;
  ignore?: string[];
  languages?: Language[];
}
