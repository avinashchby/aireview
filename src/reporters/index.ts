import type { ScanResult } from '../types.js';
import { reportText } from './text-reporter.js';
import { reportJson } from './json-reporter.js';
import { reportCi } from './ci-reporter.js';

/** Reporter function type. */
export type Reporter = (result: ScanResult) => void;

/** Get the appropriate reporter based on format and CI mode. */
export function getReporter(
  format: 'text' | 'json' = 'text',
  ci: boolean = false,
): Reporter {
  if (ci) return reportCi;
  if (format === 'json') return reportJson;
  return reportText;
}
