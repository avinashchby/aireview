import fg from 'fast-glob';
import ignore, { type Ignore } from 'ignore';
import { readFile, stat } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { getSupportedExtensions } from '../parsers/index.js';

/** Discover all scannable files in the given paths. */
export async function discoverFiles(
  paths: string[],
  ignorePatterns: string[] = [],
): Promise<string[]> {
  const extensions = new Set(getSupportedExtensions());
  const allFiles: string[] = [];

  for (const p of paths) {
    const absPath = resolve(p);
    const info = await stat(absPath).catch(() => null);
    if (!info) continue;

    if (info.isFile()) {
      const ext = getExtension(absPath);
      if (extensions.has(ext)) allFiles.push(absPath);
    } else if (info.isDirectory()) {
      const found = await discoverInDirectory(absPath, extensions, ignorePatterns);
      allFiles.push(...found);
    }
  }

  return allFiles;
}

/** Get file extension including the dot. */
function getExtension(filePath: string): string {
  const dot = filePath.lastIndexOf('.');
  return dot === -1 ? '' : filePath.slice(dot);
}

/** Discover files within a directory using fast-glob. */
async function discoverInDirectory(
  dirPath: string,
  extensions: Set<string>,
  ignorePatterns: string[],
): Promise<string[]> {
  const extList = [...extensions].map((e) => e.slice(1));
  const pattern = `**/*.{${extList.join(',')}}`;

  const gitignore = await loadGitignore(dirPath);
  const ig = ignore().add(gitignore).add(ignorePatterns);

  const entries = await fg(pattern, {
    cwd: dirPath,
    absolute: true,
    ignore: ['**/node_modules/**', '**/dist/**', '**/.git/**', '**/vendor/**'],
    dot: false,
  });

  return filterWithGitignore(entries, dirPath, ig);
}

/** Load .gitignore patterns from the target directory. */
async function loadGitignore(basePath: string): Promise<string[]> {
  const gitignorePath = join(basePath, '.gitignore');
  if (!existsSync(gitignorePath)) return [];

  try {
    const content = await readFile(gitignorePath, 'utf-8');
    return content
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
  } catch {
    return [];
  }
}

/** Filter file paths using the ignore instance. */
function filterWithGitignore(
  files: string[],
  basePath: string,
  ig: Ignore,
): string[] {
  return files.filter((file) => {
    const rel = relative(basePath, file);
    return !ig.ignores(rel);
  });
}
