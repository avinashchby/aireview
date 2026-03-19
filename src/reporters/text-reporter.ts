import chalk from 'chalk';
import type { ScanResult, Finding, FileResult, Severity } from '../types.js';

/** Format and print scan results as pretty terminal output. */
export function reportText(result: ScanResult): void {
  if (result.totalFindings === 0) {
    console.log(chalk.green('\n  No issues found!\n'));
    printSummary(result);
    return;
  }

  for (const file of result.files) {
    if (file.findings.length === 0) continue;
    printFileHeader(file);
    for (const finding of file.findings) {
      printFinding(finding);
    }
  }

  printSummary(result);
}

/** Print the file header with path and confidence score. */
function printFileHeader(file: FileResult): void {
  const scoreColor = file.confidenceScore >= 80
    ? chalk.green
    : file.confidenceScore >= 50
      ? chalk.yellow
      : chalk.red;

  console.log(
    `\n${chalk.underline(file.filePath)} ` +
    `(confidence: ${scoreColor(`${file.confidenceScore}%`)})`,
  );
}

/** Print a single finding with icon, location, and details. */
function printFinding(f: Finding): void {
  const icon = getSeverityIcon(f.severity);
  const loc = chalk.dim(`${f.line}:${f.column}`);
  const ruleId = chalk.dim(`[${f.ruleId}]`);

  console.log(`  ${icon} ${loc}  ${f.message}  ${ruleId}`);
  printSnippet(f.snippet, f.line);
  printExplanation(f.explanation);
  printFix(f);
}

/** Get the severity icon string. */
function getSeverityIcon(severity: Severity): string {
  switch (severity) {
    case 'error': return chalk.red('\u2717');
    case 'warning': return chalk.yellow('\u26A0');
    case 'info': return chalk.blue('\u2139');
  }
}

/** Print the code snippet with the offending line. */
function printSnippet(snippet: string, _line: number): void {
  if (!snippet) return;
  const lines = snippet.split('\n');
  for (const line of lines) {
    console.log(chalk.dim(`    | ${line}`));
  }
}

/** Print the explanation. */
function printExplanation(explanation: string): void {
  if (!explanation) return;
  console.log(chalk.cyan(`    ${explanation}`));
}

/** Print the suggested fix if available. */
function printFix(f: Finding): void {
  if (!f.fix) return;
  console.log(chalk.green(`    Fix: ${f.fix.description}`));
  if (f.fix.replacement !== undefined) {
    console.log(chalk.green(`    Replacement: ${f.fix.replacement}`));
  }
}

/** Print the summary section. */
function printSummary(result: ScanResult): void {
  console.log(chalk.dim('\n---'));
  console.log(
    `Scanned ${chalk.bold(String(result.scannedFiles))} files in ` +
    `${chalk.bold(String(result.duration))}ms`,
  );

  const parts: string[] = [];
  if (result.errorCount > 0) parts.push(chalk.red(`${result.errorCount} errors`));
  if (result.warningCount > 0) parts.push(chalk.yellow(`${result.warningCount} warnings`));
  if (result.infoCount > 0) parts.push(chalk.blue(`${result.infoCount} info`));

  if (parts.length > 0) {
    console.log(`Found ${parts.join(', ')}`);
  }

  printConfidenceScores(result);
  console.log('');
}

/** Print per-file confidence scores. */
function printConfidenceScores(result: ScanResult): void {
  const filesWithFindings = result.files.filter((f) => f.findings.length > 0);
  if (filesWithFindings.length === 0) return;

  console.log(chalk.dim('\nConfidence scores:'));
  for (const file of filesWithFindings) {
    const scoreColor = file.confidenceScore >= 80
      ? chalk.green
      : file.confidenceScore >= 50
        ? chalk.yellow
        : chalk.red;
    console.log(`  ${file.filePath}: ${scoreColor(`${file.confidenceScore}%`)}`);
  }
}
