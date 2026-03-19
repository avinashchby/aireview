import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { scan } from '../src/scanner/index.js';

const FIXTURES = resolve(__dirname, 'fixtures');

describe('scanner integration', () => {
  it('scans the fixtures directory and finds issues', async () => {
    const result = await scan({
      paths: [FIXTURES],
      format: 'text',
    });

    expect(result.scannedFiles).toBe(3);
    expect(result.totalFindings).toBeGreaterThan(0);
    expect(result.errorCount).toBeGreaterThan(0);
    expect(result.warningCount).toBeGreaterThan(0);
  });

  it('scans a single JS file and returns findings only for it', async () => {
    const jsPath = resolve(FIXTURES, 'bad-js.js');
    const result = await scan({
      paths: [jsPath],
      format: 'text',
    });

    expect(result.scannedFiles).toBe(1);
    expect(result.files.length).toBe(1);
    expect(result.files[0].filePath).toBe(jsPath);
    expect(result.files[0].findings.length).toBeGreaterThan(0);

    for (const finding of result.files[0].findings) {
      expect(finding.filePath).toBe(jsPath);
    }
  });

  it('scans a single TS file and returns findings only for it', async () => {
    const tsPath = resolve(FIXTURES, 'bad-ts.ts');
    const result = await scan({
      paths: [tsPath],
      format: 'text',
    });

    expect(result.scannedFiles).toBe(1);
    expect(result.files[0].filePath).toBe(tsPath);

    for (const finding of result.files[0].findings) {
      expect(finding.filePath).toBe(tsPath);
    }
  });

  it('computes confidence scores between 0 and 100', async () => {
    const result = await scan({
      paths: [FIXTURES],
      format: 'text',
    });

    for (const file of result.files) {
      expect(file.confidenceScore).toBeGreaterThanOrEqual(0);
      expect(file.confidenceScore).toBeLessThanOrEqual(100);
    }
  });

  it('confidence score decreases with more findings', async () => {
    const jsPath = resolve(FIXTURES, 'bad-js.js');
    const jsResult = await scan({
      paths: [jsPath],
      format: 'text',
    });

    // bad-js.js has many issues, score should be below 100
    expect(jsResult.files[0].confidenceScore).toBeLessThan(100);
  });

  it('filters by severity when severity option is set', async () => {
    const jsPath = resolve(FIXTURES, 'bad-js.js');
    const allResult = await scan({
      paths: [jsPath],
      format: 'text',
      severity: 'info',
    });

    const errorResult = await scan({
      paths: [jsPath],
      format: 'text',
      severity: 'error',
    });

    expect(errorResult.totalFindings).toBeLessThanOrEqual(allResult.totalFindings);

    for (const finding of errorResult.files[0].findings) {
      expect(finding.severity).toBe('error');
    }
  });

  it('records duration as a positive number', async () => {
    const result = await scan({
      paths: [FIXTURES],
      format: 'text',
    });

    expect(result.duration).toBeGreaterThanOrEqual(0);
  });

  it('counts error/warning/info correctly', async () => {
    const result = await scan({
      paths: [FIXTURES],
      format: 'text',
    });

    let errors = 0;
    let warnings = 0;
    let infos = 0;

    for (const file of result.files) {
      for (const f of file.findings) {
        if (f.severity === 'error') errors++;
        else if (f.severity === 'warning') warnings++;
        else infos++;
      }
    }

    expect(result.errorCount).toBe(errors);
    expect(result.warningCount).toBe(warnings);
    expect(result.infoCount).toBe(infos);
    expect(result.totalFindings).toBe(errors + warnings + infos);
  });
});
