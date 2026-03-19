import { Rule, Finding, ParserResult, Severity } from '../types.js';

/** Severity weight ordering: higher index = more severe. */
const SEVERITY_ORDER: Record<Severity, number> = {
  info: 0,
  warning: 1,
  error: 2,
};

/**
 * Run all applicable rules against parsed source and collect findings.
 * Only runs rules whose languages array includes the file's language.
 * Returns findings sorted by line number ascending.
 */
export function runRules(
  rules: Rule[],
  parserResult: ParserResult,
  filePath: string,
): Finding[] {
  const language = parserResult.language;
  const findings: Finding[] = [];

  for (const rule of rules) {
    if (!rule.languages.includes(language)) continue;
    const ruleFindings = rule.check(parserResult, filePath);
    findings.push(...ruleFindings);
  }

  findings.sort((a, b) => a.line - b.line);
  return findings;
}

/**
 * Filter out findings below the minimum severity threshold.
 * Severity ordering: error > warning > info.
 */
export function filterBySeverity(
  findings: Finding[],
  minSeverity: Severity,
): Finding[] {
  const minLevel = SEVERITY_ORDER[minSeverity];
  return findings.filter((f) => SEVERITY_ORDER[f.severity] >= minLevel);
}

/**
 * Compute a confidence score for a file based on its findings.
 * Score ranges from 0 (low confidence) to 100 (high confidence).
 * Formula: max(0, round(100 - (errors*5 + warnings*2 + infos*0.5) / max(lineCount,1) * 100))
 */
export function computeConfidenceScore(
  findings: Finding[],
  lineCount: number,
): number {
  let errors = 0;
  let warnings = 0;
  let infos = 0;

  for (const f of findings) {
    if (f.severity === 'error') errors++;
    else if (f.severity === 'warning') warnings++;
    else infos++;
  }

  const penalty = errors * 5 + warnings * 2 + infos * 0.5;
  const denominator = Math.max(lineCount, 1);
  return Math.max(0, Math.round(100 - (penalty / denominator) * 100));
}
