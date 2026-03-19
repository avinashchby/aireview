import type { ScanResult, Finding, Severity } from '../types.js';

/** Output scan results as GitHub Actions annotations. */
export function reportCi(result: ScanResult): void {
  for (const file of result.files) {
    for (const finding of file.findings) {
      printAnnotation(finding);
    }
  }
  printCiSummary(result);
}

/** Print a single GitHub Actions annotation. */
function printAnnotation(f: Finding): void {
  const level = mapSeverityToLevel(f.severity);
  const parts = [
    `file=${f.filePath}`,
    `line=${f.line}`,
    `col=${f.column}`,
  ];
  if (f.endLine !== undefined) parts.push(`endLine=${f.endLine}`);
  if (f.endColumn !== undefined) parts.push(`endColumn=${f.endColumn}`);

  console.log(`::${level} ${parts.join(',')}::${f.message} [${f.ruleId}]`);
}

/** Map severity to GitHub Actions annotation level. */
function mapSeverityToLevel(severity: Severity): string {
  switch (severity) {
    case 'error': return 'error';
    case 'warning': return 'warning';
    case 'info': return 'notice';
  }
}

/** Print a CI summary. */
function printCiSummary(result: ScanResult): void {
  const parts: string[] = [];
  if (result.errorCount > 0) parts.push(`${result.errorCount} errors`);
  if (result.warningCount > 0) parts.push(`${result.warningCount} warnings`);
  if (result.infoCount > 0) parts.push(`${result.infoCount} info`);

  const summary = parts.length > 0
    ? `Found ${parts.join(', ')}`
    : 'No issues found';

  console.log(
    `\naireview: Scanned ${result.scannedFiles} files in ${result.duration}ms. ${summary}.`,
  );
}
