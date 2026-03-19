import { Command } from 'commander';
import { scan } from './scanner/index.js';
import { getReporter } from './reporters/index.js';
import { applyFixes } from './fixer/index.js';
import { loadConfig } from './config.js';
import type { ScanOptions, Severity } from './types.js';

/** Create and configure the CLI program. */
function createProgram(): Command {
  const program = new Command();

  program
    .name('aireview')
    .description('Static analysis tool that detects LLM hallucination patterns in code')
    .version('0.1.0')
    .argument('[paths...]', 'paths to scan', ['.'])
    .option('--diff [ref]', 'scan git diff (staged if no ref)')
    .option('--ci', 'CI mode with GitHub Actions annotations')
    .option('--format <format>', 'output format (text or json)', 'text')
    .option('--fix', 'auto-fix issues where possible')
    .option('--severity <level>', 'minimum severity to report (error, warning, info)', 'info')
    .option('--ignore <rules>', 'comma-separated rule IDs to skip')
    .option('--config <path>', 'path to config file')
    .action(runScan);

  return program;
}

/** Main scan action handler. */
async function runScan(
  paths: string[],
  opts: {
    diff?: boolean | string;
    ci?: boolean;
    format?: string;
    fix?: boolean;
    severity?: string;
    ignore?: string;
    config?: string;
  },
): Promise<void> {
  const config = await loadConfig(opts.config);
  const options = buildScanOptions(paths, opts, config);
  const result = await scan(options);

  if (opts.fix) {
    const fixCount = await applyFixes(result);
    if (fixCount > 0) {
      console.log(`Applied ${fixCount} fixes.`);
    }
  }

  const format = validateFormat(opts.format);
  const reporter = getReporter(format, opts.ci ?? false);
  reporter(result);

  if (result.errorCount > 0 && opts.ci) {
    process.exitCode = 1;
  }
}

/** Build ScanOptions from CLI args and config. */
function buildScanOptions(
  paths: string[],
  opts: {
    diff?: boolean | string;
    severity?: string;
    ignore?: string;
    format?: string;
    fix?: boolean;
    ci?: boolean;
    config?: string;
  },
  config: import('./types.js').AireviewConfig,
): ScanOptions {
  const ignoreRules = opts.ignore
    ? opts.ignore.split(',').map((s) => s.trim())
    : [];

  return {
    paths: paths.length > 0 ? paths : ['.'],
    diff: opts.diff,
    ci: opts.ci,
    format: validateFormat(opts.format),
    fix: opts.fix,
    severity: validateSeverity(opts.severity),
    ignore: [...ignoreRules, ...(config.ignore ?? [])],
    config: opts.config,
  };
}

/** Validate and return a format option. */
function validateFormat(format?: string): 'text' | 'json' {
  if (format === 'json') return 'json';
  return 'text';
}

/** Validate and return a severity option. */
function validateSeverity(severity?: string): Severity {
  if (severity === 'error' || severity === 'warning' || severity === 'info') {
    return severity;
  }
  return 'info';
}

/** Entry point. */
const program = createProgram();
program.parseAsync(process.argv).catch((err: unknown) => {
  console.error('Fatal error:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
