import ts from 'typescript';
import type {
  Language,
  ParsedImport,
  FunctionCall,
  FunctionDecl,
  Comment,
  TypeAnnotation,
  CatchBlock,
  StringLiteral,
  ParserResult,
} from '../types.js';

/** Parse a TypeScript/JavaScript source file into a structured ParserResult. */
export function parseTypeScript(source: string, filePath: string): ParserResult {
  const isTS = /\.tsx?$/.test(filePath);
  const language: Language = isTS ? 'typescript' : 'javascript';
  const scriptKind = /\.tsx$/.test(filePath)
    ? ts.ScriptKind.TSX
    : /\.jsx$/.test(filePath)
      ? ts.ScriptKind.JSX
      : isTS
        ? ts.ScriptKind.TS
        : ts.ScriptKind.JS;

  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKind,
  );

  const lines = source.split('\n');
  const imports: ParsedImport[] = [];
  const functionCalls: FunctionCall[] = [];
  const functionDecls: FunctionDecl[] = [];
  const comments: Comment[] = [];
  const typeAnnotations: TypeAnnotation[] = [];
  const catchBlocks: CatchBlock[] = [];
  const stringLiterals: StringLiteral[] = [];

  extractComments(sourceFile, source, comments);
  visitNode(sourceFile, sourceFile, {
    imports, functionCalls, functionDecls,
    typeAnnotations, catchBlocks, stringLiterals,
  });

  return {
    language, imports, functionCalls, functionDecls,
    comments, typeAnnotations, catchBlocks, stringLiterals,
    lines, lineCount: lines.length,
  };
}

interface Collectors {
  imports: ParsedImport[];
  functionCalls: FunctionCall[];
  functionDecls: FunctionDecl[];
  typeAnnotations: TypeAnnotation[];
  catchBlocks: CatchBlock[];
  stringLiterals: StringLiteral[];
}

/** Recursively visit AST nodes and collect data. */
function visitNode(
  node: ts.Node,
  sourceFile: ts.SourceFile,
  collectors: Collectors,
): void {
  collectFromNode(node, sourceFile, collectors);
  ts.forEachChild(node, (child) => visitNode(child, sourceFile, collectors));
}

/** Collect relevant data from a single AST node. */
function collectFromNode(
  node: ts.Node,
  sf: ts.SourceFile,
  c: Collectors,
): void {
  if (ts.isImportDeclaration(node)) {
    collectImport(node, sf, c.imports);
  } else if (ts.isCallExpression(node)) {
    collectFunctionCall(node, sf, c.functionCalls);
  } else if (ts.isNewExpression(node)) {
    collectNewExpression(node, sf, c.functionCalls);
  } else if (isFunctionLike(node)) {
    collectFunctionDecl(node, sf, c.functionDecls);
  } else if (ts.isTypeReferenceNode(node)) {
    collectTypeAnnotation(node, sf, c.typeAnnotations);
  } else if (ts.isCatchClause(node)) {
    collectCatchBlock(node, sf, c.catchBlocks);
  } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    collectStringLiteral(node, sf, c.stringLiterals);
  } else if (ts.isTypeNode(node) && node.kind === ts.SyntaxKind.AnyKeyword) {
    const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    c.typeAnnotations.push({ text: 'any', line: line + 1, column: character + 1, isAny: true });
  }
}

/** Collect an import declaration. */
function collectImport(
  node: ts.ImportDeclaration,
  sf: ts.SourceFile,
  imports: ParsedImport[],
): void {
  const moduleSpec = node.moduleSpecifier;
  if (!ts.isStringLiteral(moduleSpec)) return;

  const source = moduleSpec.text;
  const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  const specifiers: string[] = [];

  if (node.importClause) {
    if (node.importClause.name) {
      specifiers.push(node.importClause.name.text);
    }
    const bindings = node.importClause.namedBindings;
    if (bindings) {
      if (ts.isNamedImports(bindings)) {
        for (const el of bindings.elements) {
          specifiers.push(el.name.text);
        }
      } else if (ts.isNamespaceImport(bindings)) {
        specifiers.push(`* as ${bindings.name.text}`);
      }
    }
  }

  imports.push({
    source,
    line: line + 1,
    column: character + 1,
    isRelative: source.startsWith('.'),
    specifiers,
  });
}

/** Collect a function call expression. */
function collectFunctionCall(
  node: ts.CallExpression,
  sf: ts.SourceFile,
  calls: FunctionCall[],
): void {
  const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  const args = node.arguments.length;

  if (ts.isPropertyAccessExpression(node.expression)) {
    calls.push({
      object: node.expression.expression.getText(sf),
      method: node.expression.name.text,
      line: line + 1,
      column: character + 1,
      args,
    });
  } else if (ts.isIdentifier(node.expression)) {
    calls.push({
      method: node.expression.text,
      line: line + 1,
      column: character + 1,
      args,
    });
  }
}

/** Collect a new expression (e.g., new Function(), new Buffer()). */
function collectNewExpression(
  node: ts.NewExpression,
  sf: ts.SourceFile,
  calls: FunctionCall[],
): void {
  const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  const args = node.arguments?.length ?? 0;

  if (ts.isIdentifier(node.expression)) {
    calls.push({
      method: node.expression.text,
      line: line + 1,
      column: character + 1,
      args,
    });
  }
}

/** Check if a node is a function-like declaration. */
function isFunctionLike(node: ts.Node): boolean {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isFunctionExpression(node)
  );
}

/** Collect a function declaration. */
function collectFunctionDecl(
  node: ts.Node,
  sf: ts.SourceFile,
  decls: FunctionDecl[],
): void {
  const fn = node as ts.FunctionDeclaration | ts.ArrowFunction | ts.MethodDeclaration;
  const name = extractFunctionName(fn, sf);
  const { line: startLine } = sf.getLineAndCharacterOfPosition(fn.getStart(sf));
  const { line: endLine } = sf.getLineAndCharacterOfPosition(fn.getEnd());
  const params = fn.parameters.map((p) => p.name.getText(sf));
  const hasReturnType = fn.type !== undefined;
  const body = getBody(fn);
  const bodyLineCount = body ? computeBodyLines(body, sf) : 0;
  const isEmpty = body ? isBodyEmpty(body) : true;
  const returnsNullish = body ? bodyReturnsNullish(body) : false;

  decls.push({
    name,
    line: startLine + 1,
    endLine: endLine + 1,
    params,
    hasReturnType,
    bodyLineCount,
    isEmpty,
    returnsNullish,
  });
}

/** Extract a human-readable name for a function node. */
function extractFunctionName(
  fn: ts.FunctionDeclaration | ts.ArrowFunction | ts.MethodDeclaration | ts.FunctionExpression,
  sf: ts.SourceFile,
): string {
  if (ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn)) {
    return fn.name?.text ?? '<anonymous>';
  }
  if (ts.isMethodDeclaration(fn)) {
    return fn.name.getText(sf);
  }
  // Arrow function: try to get the variable name
  if (ts.isVariableDeclaration(fn.parent) && ts.isIdentifier(fn.parent.name)) {
    return fn.parent.name.text;
  }
  return '<anonymous>';
}

/** Get the body of a function-like node. */
function getBody(
  fn: ts.FunctionDeclaration | ts.ArrowFunction | ts.MethodDeclaration | ts.FunctionExpression,
): ts.Node | undefined {
  return fn.body;
}

/** Count the lines in a function body. */
function computeBodyLines(body: ts.Node, sf: ts.SourceFile): number {
  const { line: start } = sf.getLineAndCharacterOfPosition(body.getStart(sf));
  const { line: end } = sf.getLineAndCharacterOfPosition(body.getEnd());
  return end - start + 1;
}

/** Check if a function body is empty (no statements or only empty statements). */
function isBodyEmpty(body: ts.Node): boolean {
  if (ts.isBlock(body)) {
    return body.statements.length === 0;
  }
  return false;
}

/** Check if a function body only returns null or undefined. */
function bodyReturnsNullish(body: ts.Node): boolean {
  if (!ts.isBlock(body)) return false;
  if (body.statements.length !== 1) return false;
  const stmt = body.statements[0];
  if (!ts.isReturnStatement(stmt)) return false;
  if (!stmt.expression) return true;
  return (
    stmt.expression.kind === ts.SyntaxKind.NullKeyword ||
    stmt.expression.kind === ts.SyntaxKind.UndefinedKeyword ||
    (ts.isIdentifier(stmt.expression) && stmt.expression.text === 'undefined')
  );
}

/** Collect a type annotation reference. */
function collectTypeAnnotation(
  node: ts.TypeReferenceNode,
  sf: ts.SourceFile,
  annotations: TypeAnnotation[],
): void {
  const text = node.getText(sf);
  const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  annotations.push({
    text,
    line: line + 1,
    column: character + 1,
    isAny: false,
  });
}

/** Collect a catch clause. */
function collectCatchBlock(
  node: ts.CatchClause,
  sf: ts.SourceFile,
  blocks: CatchBlock[],
): void {
  const { line: startLine } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  const { line: endLine } = sf.getLineAndCharacterOfPosition(node.getEnd());
  const paramName = node.variableDeclaration?.name.getText(sf);
  const stmts = node.block.statements;
  const bodyLineCount = stmts.length;
  const isEmpty = stmts.length === 0;
  const onlyLogs = !isEmpty && stmts.every((s) => isConsoleLog(s));

  blocks.push({
    line: startLine + 1,
    endLine: endLine + 1,
    paramName,
    bodyLineCount,
    isEmpty,
    onlyLogs,
  });
}

/** Check if a statement is a console.log/warn/error call. */
function isConsoleLog(stmt: ts.Statement): boolean {
  if (!ts.isExpressionStatement(stmt)) return false;
  const expr = stmt.expression;
  if (!ts.isCallExpression(expr)) return false;
  const callee = expr.expression;
  if (!ts.isPropertyAccessExpression(callee)) return false;
  return ts.isIdentifier(callee.expression) && callee.expression.text === 'console';
}

/** Collect a string literal. */
function collectStringLiteral(
  node: ts.StringLiteral | ts.NoSubstitutionTemplateLiteral,
  sf: ts.SourceFile,
  literals: StringLiteral[],
): void {
  const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  const raw = node.getText(sf);
  let quoteStyle: 'single' | 'double' | 'backtick' = 'double';
  if (raw.startsWith("'")) quoteStyle = 'single';
  else if (raw.startsWith('`')) quoteStyle = 'backtick';

  literals.push({
    value: node.text,
    line: line + 1,
    column: character + 1,
    quoteStyle,
  });
}

/** Extract comments from the source text using the TS scanner. */
function extractComments(
  sf: ts.SourceFile,
  source: string,
  comments: Comment[],
): void {
  const seen = new Set<string>();
  visitForComments(sf, sf, source, comments, seen);
}

/** Recursively visit nodes to find leading/trailing comments. */
function visitForComments(
  node: ts.Node,
  sf: ts.SourceFile,
  source: string,
  comments: Comment[],
  seen: Set<string>,
): void {
  addCommentsFromNode(node, sf, source, comments, seen);
  ts.forEachChild(node, (child) =>
    visitForComments(child, sf, source, comments, seen),
  );
}

/** Extract leading and trailing comments from a single node. */
function addCommentsFromNode(
  node: ts.Node,
  sf: ts.SourceFile,
  source: string,
  comments: Comment[],
  seen: Set<string>,
): void {
  const leading = ts.getLeadingCommentRanges(source, node.getFullStart());
  const trailing = ts.getTrailingCommentRanges(source, node.getEnd());

  for (const ranges of [leading, trailing]) {
    if (!ranges) continue;
    for (const range of ranges) {
      const key = `${range.pos}:${range.end}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const text = source.slice(range.pos, range.end);
      const { line, character } = sf.getLineAndCharacterOfPosition(range.pos);
      comments.push({ text, line: line + 1, column: character + 1 });
    }
  }
}
