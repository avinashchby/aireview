import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type {
  ScanOptions,
  ScanResult,
  FileResult,
  Finding,
  Severity,
} from '../types.js';
import { parseFile, getLanguage } from '../parsers/index.js';
import { discoverFiles } from './discovery.js';
import { getChangedFiles } from './git-diff.js';
import { getAllRules } from '../rules/index.js';

const ERROR_WEIGHT = 5;
const WARN_WEIGHT = 2;
const INFO_WEIGHT = 0.5;

/** Run a full scan with the given options. */
export async function scan(options: ScanOptions): Promise<ScanResult> {
  const start = Date.now();
  const filePaths = await resolveFilePaths(options);
  const rules = getAllRules();
  const ignoreSet = new Set(options.ignore ?? []);
  const activeRules = rules.filter((r) => !ignoreSet.has(r.id));
  const minSeverity = options.severity ?? 'info';

  const files: FileResult[] = [];
  for (const filePath of filePaths) {
    const result = await scanSingleFile(filePath, activeRules, minSeverity);
    if (result) files.push(result);
  }

  return buildScanResult(files, Date.now() - start);
}

/** Resolve file paths from options (direct paths or git diff). */
async function resolveFilePaths(options: ScanOptions): Promise<string[]> {
  if (options.diff !== undefined && options.diff !== false) {
    const ref = typeof options.diff === 'string' ? options.diff : undefined;
    const changed = await getChangedFiles(ref);
    return changed.map((c) => resolve(c.filePath));
  }
  return discoverFiles(options.paths, options.ignore);
}

/** Scan a single file against all active rules. */
async function scanSingleFile(
  filePath: string,
  rules: import('../types.js').Rule[],
  minSeverity: Severity,
): Promise<FileResult | null> {
  const language = getLanguage(filePath);
  if (!language) return null;

  let source: string;
  try {
    source = await readFile(filePath, 'utf-8');
  } catch {
    return null;
  }

  const parserResult = parseFile(source, filePath);
  const applicableRules = rules.filter((r) => r.languages.includes(language));
  const allFindings: Finding[] = [];

  for (const rule of applicableRules) {
    const findings = rule.check(parserResult, filePath);
    allFindings.push(...findings);
  }

  const filtered = filterBySeverity(allFindings, minSeverity);
  const score = computeConfidence(filtered, parserResult.lineCount);

  return {
    filePath,
    language,
    findings: filtered,
    confidenceScore: score,
    lineCount: parserResult.lineCount,
  };
}

/** Filter findings by minimum severity level. */
function filterBySeverity(findings: Finding[], minSeverity: Severity): Finding[] {
  const levels: Record<Severity, number> = { error: 2, warning: 1, info: 0 };
  const minLevel = levels[minSeverity];
  return findings.filter((f) => levels[f.severity] >= minLevel);
}

/** Compute a confidence score for a file based on findings. */
function computeConfidence(findings: Finding[], lineCount: number): number {
  if (lineCount === 0) return 100;
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.filter((f) => f.severity === 'warning').length;
  const infos = findings.filter((f) => f.severity === 'info').length;
  const weighted = ERROR_WEIGHT * errors + WARN_WEIGHT * warnings + INFO_WEIGHT * infos;
  return Math.max(0, Math.round(100 - (weighted / lineCount) * 100));
}

/** Build the aggregate ScanResult from individual file results. */
function buildScanResult(files: FileResult[], duration: number): ScanResult {
  let totalFindings = 0;
  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;

  for (const file of files) {
    totalFindings += file.findings.length;
    for (const f of file.findings) {
      if (f.severity === 'error') errorCount++;
      else if (f.severity === 'warning') warningCount++;
      else infoCount++;
    }
  }

  return {
    files,
    totalFindings,
    errorCount,
    warningCount,
    infoCount,
    scannedFiles: files.length,
    duration,
  };
}
