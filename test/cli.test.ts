import { describe, it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';

const BIN = resolve(__dirname, '..', 'bin', 'aireview.js');
const FIXTURES = resolve(__dirname, 'fixtures');
const JS_FIXTURE = resolve(FIXTURES, 'bad-js.js');

function runCli(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile('node', [BIN, ...args], (error, stdout, stderr) => {
      resolve({
        code: error?.code ?? 0,
        stdout: stdout ?? '',
        stderr: stderr ?? '',
      });
    });
  });
}

describe('CLI integration', () => {
  it('exits 0 when scanning without --ci flag', async () => {
    const { code } = await runCli([JS_FIXTURE]);
    expect(code).toBe(0);
  });

  it('exits 1 when scanning with --ci flag (errors found)', async () => {
    const { code } = await runCli([JS_FIXTURE, '--ci']);
    expect(code).toBe(1);
  });

  it('outputs valid JSON with --format json', async () => {
    const { stdout } = await runCli([FIXTURES, '--format', 'json']);
    const parsed = JSON.parse(stdout);
    expect(parsed).toHaveProperty('files');
    expect(parsed).toHaveProperty('totalFindings');
    expect(parsed).toHaveProperty('errorCount');
    expect(Array.isArray(parsed.files)).toBe(true);
  });

  it('filters to only errors with --severity error', async () => {
    const { stdout } = await runCli([JS_FIXTURE, '--format', 'json', '--severity', 'error']);
    const parsed = JSON.parse(stdout);
    expect(Array.isArray(parsed.files)).toBe(true);

    for (const file of parsed.files) {
      for (const finding of file.findings) {
        expect(finding.severity).toBe('error');
      }
    }
  });

  it('scans multiple fixture files in directory', async () => {
    const { stdout } = await runCli([FIXTURES, '--format', 'json']);
    const parsed = JSON.parse(stdout);
    expect(parsed.scannedFiles).toBe(3);
  });

  it('reports findings in text format by default', async () => {
    const { stdout } = await runCli([JS_FIXTURE]);
    // Text output should contain some recognizable content
    expect(stdout.length).toBeGreaterThan(0);
  });
});
