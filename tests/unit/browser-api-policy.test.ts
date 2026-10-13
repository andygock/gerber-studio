import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { checkBrowserApis } from '../../scripts/check-browser-apis';

// The guard covers Workers and shared packages as well as UI entry points.
test('rejects external filesystem pickers while allowing standard file/download APIs', () => {
  const root = mkdtempSync(join(tmpdir(), 'browser-api-policy-'));
  try {
    mkdirSync(join(root, 'apps'));
    mkdirSync(join(root, 'packages'));
    writeFileSync(join(root, 'apps', 'download.ts'), 'URL.createObjectURL(new Blob([]));');
    expect(checkBrowserApis(root)).toEqual([]);
    writeFileSync(join(root, 'packages', 'picker.ts'), 'window["showSaveFilePicker"]();');
    expect(checkBrowserApis(root)).toHaveLength(1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
