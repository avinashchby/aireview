import { readFile, writeFile } from 'node:fs/promises';
import type { ScanResult, Finding } from '../types.js';

/** Apply auto-fixes for findings that have a replacement. Returns count of fixes applied. */
export async function applyFixes(result: ScanResult): Promise<number> {
  let totalFixed = 0;

  for (const file of result.files) {
    const fixable = getFixableFindings(file.findings);
    if (fixable.length === 0) continue;

    const fixed = await applyFixesToFile(file.filePath, fixable);
    totalFixed += fixed;
  }

  return totalFixed;
}

/** Get findings that have a fix with a replacement, sorted bottom-up. */
function getFixableFindings(findings: Finding[]): Finding[] {
  return findings
    .filter((f) => f.fix?.replacement !== undefined)
    .sort((a, b) => b.line - a.line);
}

/** Apply fixes to a single file, processing from bottom to top. */
async function applyFixesToFile(
  filePath: string,
  findings: Finding[],
): Promise<number> {
  let source: string;
  try {
    source = await readFile(filePath, 'utf-8');
  } catch {
    return 0;
  }

  const lines = source.split('\n');
  let applied = 0;

  for (const finding of findings) {
    if (!finding.fix?.replacement === undefined) continue;
    const lineIdx = finding.line - 1;
    if (lineIdx < 0 || lineIdx >= lines.length) continue;

    const replacement = finding.fix!.replacement!;
    lines[lineIdx] = applyLineReplacement(
      lines[lineIdx],
      finding.column - 1,
      finding.fix!.endColumn ? finding.fix!.endColumn - 1 : undefined,
      replacement,
    );
    applied++;
  }

  if (applied > 0) {
    await writeFile(filePath, lines.join('\n'), 'utf-8');
  }

  return applied;
}

/** Apply a replacement to a specific position within a line. */
function applyLineReplacement(
  line: string,
  startCol: number,
  endCol: number | undefined,
  replacement: string,
): string {
  const end = endCol ?? line.length;
  return line.slice(0, startCol) + replacement + line.slice(end);
}
