import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { existsSync } from 'node:fs';
import type { AireviewConfig } from './types.js';

const CONFIG_FILENAME = '.aireviewrc.json';
const DEFAULT_CONFIG: AireviewConfig = {
  rules: {},
  ignore: [],
  languages: ['javascript', 'typescript', 'python'],
};

/** Load aireview configuration from file or defaults. */
export async function loadConfig(configPath?: string): Promise<AireviewConfig> {
  if (configPath) {
    return mergeWithDefaults(await readConfigFile(configPath));
  }

  const found = await findConfigFile(process.cwd());
  if (found) {
    return mergeWithDefaults(await readConfigFile(found));
  }

  const pkgConfig = await loadFromPackageJson(process.cwd());
  if (pkgConfig) {
    return mergeWithDefaults(pkgConfig);
  }

  return { ...DEFAULT_CONFIG };
}

/** Read and parse a config file. */
async function readConfigFile(path: string): Promise<Partial<AireviewConfig>> {
  try {
    const content = await readFile(path, 'utf-8');
    return JSON.parse(content) as Partial<AireviewConfig>;
  } catch {
    return {};
  }
}

/** Walk up directories looking for .aireviewrc.json. */
async function findConfigFile(startDir: string): Promise<string | null> {
  let dir = startDir;
  const root = dirname(dir);

  for (let i = 0; i < 20; i++) {
    const candidate = join(dir, CONFIG_FILENAME);
    if (existsSync(candidate)) return candidate;

    const parent = dirname(dir);
    if (parent === dir || parent === root) break;
    dir = parent;
  }

  return null;
}

/** Check package.json for an "aireview" config key. */
async function loadFromPackageJson(
  startDir: string,
): Promise<Partial<AireviewConfig> | null> {
  const pkgPath = join(startDir, 'package.json');
  if (!existsSync(pkgPath)) return null;

  try {
    const content = await readFile(pkgPath, 'utf-8');
    const pkg = JSON.parse(content) as Record<string, unknown>;
    if (pkg['aireview'] && typeof pkg['aireview'] === 'object') {
      return pkg['aireview'] as Partial<AireviewConfig>;
    }
  } catch {
    // Ignore parse errors
  }

  return null;
}

/** Merge a partial config with defaults. */
function mergeWithDefaults(partial: Partial<AireviewConfig>): AireviewConfig {
  return {
    rules: { ...DEFAULT_CONFIG.rules, ...partial.rules },
    ignore: partial.ignore ?? DEFAULT_CONFIG.ignore,
    languages: partial.languages ?? DEFAULT_CONFIG.languages,
  };
}
