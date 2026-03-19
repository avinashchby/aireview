import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** A file changed in a git diff with its changed line numbers. */
export interface ChangedFile {
  filePath: string;
  changedLines: Set<number>;
}

/** Get files and changed lines from git diff. */
export async function getChangedFiles(ref?: string): Promise<ChangedFile[]> {
  const diffOutput = await runGitDiff(ref);
  return parseDiffOutput(diffOutput);
}

/** Run git diff and return the raw output. */
async function runGitDiff(ref?: string): Promise<string> {
  const args = ['diff', '--unified=0'];
  if (ref === undefined || ref === '') {
    args.push('--cached');
  } else {
    args.push(ref);
  }

  try {
    const { stdout } = await execFileAsync('git', args, {
      maxBuffer: 10 * 1024 * 1024,
    });
    return stdout;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to run git diff: ${msg}`);
  }
}

/** Parse unified diff output into ChangedFile entries. */
function parseDiffOutput(output: string): ChangedFile[] {
  const files: ChangedFile[] = [];
  let currentFile: ChangedFile | null = null;

  for (const line of output.split('\n')) {
    if (line.startsWith('+++ b/')) {
      currentFile = { filePath: line.slice(6), changedLines: new Set() };
      files.push(currentFile);
    } else if (line.startsWith('@@ ') && currentFile) {
      parseHunkHeader(line, currentFile.changedLines);
    }
  }

  return files;
}

/** Parse a hunk header to extract changed line ranges. */
function parseHunkHeader(line: string, changedLines: Set<number>): void {
  const match = line.match(/@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
  if (!match) return;

  const start = parseInt(match[1], 10);
  const count = match[2] ? parseInt(match[2], 10) : 1;

  for (let i = start; i < start + count; i++) {
    changedLines.add(i);
  }
}
