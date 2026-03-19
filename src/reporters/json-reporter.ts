import type { ScanResult } from '../types.js';

/** Output scan results as formatted JSON to stdout. */
export function reportJson(result: ScanResult): void {
  console.log(JSON.stringify(result, null, 2));
}
