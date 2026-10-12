import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exportDxf, exportDxfLayers } from '@gerber-studio/exporter-dxf';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { pythonExecutable } from './python.js';

const directory = resolve('artifacts/dxf-production');
mkdirSync(directory, { recursive: true });
// The reviewed case table selects units and DXF mode; the downstream validator independently reopens these
// exports and checks semantic entities and physical metadata.
const cases = JSON.parse(readFileSync('tests/fixtures/m05/review.json', 'utf8')).cases as {
  file: string;
  fixture: string;
  mode: 'outlines' | 'filled';
  units: 'mm' | 'in';
}[];
for (const item of cases) {
  const geometry = interpretGerber(
    readFileSync(`tests/fixtures/m03/${item.fixture}.gbr`, 'utf8'),
  ).geometry;
  if (!geometry) throw new Error(`Failed ${item.fixture}`);
  writeFileSync(resolve(directory, item.file), exportDxf(geometry, item));
}
const layers = ['f005-layer-mm-rectangle', 'f006-layer-inch-circle'].map((name) => ({
  displayName: 'same/board',
  visible: true,
  colour: '#8ee1bf',
  geometry: interpretGerber(readFileSync(`tests/fixtures/gerber/${name}.gbr`, 'utf8')).geometry,
}));
for (const units of ['mm', 'in'] as const)
  for (const mode of ['outlines', 'filled'] as const)
    writeFileSync(
      resolve(directory, `a001-${mode}-${units}.dxf`),
      exportDxfLayers(layers, { units, mode }),
    );
execFileSync(pythonExecutable(process.cwd()), ['scripts/validate-dxf-production.py', directory], {
  stdio: 'inherit',
  windowsHide: true,
});
