import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { pythonExecutable } from './python.js';

const output = resolve('artifacts/arc-compatibility');
mkdirSync(output, { recursive: true });
// F047-F052 are fixed approved compatibility cases; emitted files are validation inputs, not new reference
// truth.
for (let n = 47; n <= 52; n++) {
  const stem = `f${String(n).padStart(3, '0')}`;
  const result = interpretGerber(
    readFileSync(`tests/fixtures/arc-compatibility/${stem}.gbr`, 'utf8'),
  );
  if (!result.geometry) throw new Error(JSON.stringify(result.diagnostics));
  for (const units of ['mm', 'in'] as const) {
    writeFileSync(resolve(output, `${stem}-${units}.svg`), exportSvg(result.geometry, { units }));
    for (const mode of ['outlines', 'filled'] as const)
      writeFileSync(
        resolve(output, `${stem}-${units}-${mode}.dxf`),
        exportDxf(result.geometry, { units, mode }),
      );
  }
}
execFileSync(
  pythonExecutable(process.cwd()),
  ['scripts/reference/arc-compatibility.py', 'verify-exports'],
  { stdio: 'inherit', windowsHide: true },
);
