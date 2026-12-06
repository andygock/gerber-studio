import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exportDxf, exportDxfLayers, exportDxfLinework } from '@gerber-studio/exporter-dxf';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { executeReplacementJob } from '../apps/web/workers/replacement.js';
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
  bounds_mm: number[];
  area_mm2: number;
  holes: number;
  contours: number;
}[];
for (const item of cases) {
  const geometry = interpretGerber(
    readFileSync(`tests/fixtures/m03/${item.fixture}.gbr`, 'utf8'),
  ).geometry;
  if (!geometry) throw new Error(`Failed ${item.fixture}`);
  const text = exportDxf(geometry, item);
  writeFileSync(resolve(directory, item.file), text);
  const pattern = executeReplacementJob({ kind: 'read', text });
  const imported = executeReplacementJob({
    kind: 'import',
    pattern,
    units: item.units,
    layers: pattern.layers,
    mergeTouchingOuter: true,
  });
  const bounds = imported.boundsMm;
  const coordinates = bounds && [bounds.min.x, bounds.min.y, bounds.max.x, bounds.max.y];
  if (
    pattern.units !== item.units ||
    pattern.layers.join() !== 'Artwork' ||
    imported.holes !== item.holes ||
    imported.contours.length !== item.contours ||
    Math.abs(imported.areaMm2 - item.area_mm2) > 1e-8 ||
    !coordinates?.every((value, i) => Math.abs(value - (item.bounds_mm[i] ?? NaN)) < 1e-8)
  )
    throw new Error(`DXF import does not match reviewed geometry for ${item.file}.`);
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
for (const units of ['mm', 'in'] as const) {
  const pattern = executeReplacementJob({
    kind: 'read',
    text: readFileSync(`tests/fixtures/dxf-hatch/nested-${units}.dxf`, 'utf8'),
  });
  if (pattern.units !== units) throw new Error('Unexpected hatch fixture units.');
  const imported = pattern.layers.map((displayName) => ({
    displayName,
    visible: true,
    geometry: executeReplacementJob({
      kind: 'import',
      pattern,
      units,
      layers: [displayName],
      dxfSettings: { mode: 'nested', types: ['HATCH'] },
      mergeTouchingOuter: true,
    }),
  }));
  writeFileSync(
    resolve(directory, `nested-hatch-${units}.dxf`),
    exportDxfLayers(imported, { units, mode: 'filled' }),
  );
  writeFileSync(
    resolve(directory, `open-linework-${units}.dxf`),
    exportDxfLinework(
      [
        {
          name: 'Cut',
          entities: [{ type: 'ARC', centre: [22, -2], radius: 2, start: 270, end: 0 }],
        },
        { name: 'Guide', entities: [{ type: 'LINE', start: [20, -2], end: [23, -2] }] },
      ],
      units,
    ),
  );
}
const supplier = executeReplacementJob({
  kind: 'read',
  text: readFileSync('tests/fixtures/dxf-supplier/annotated-mm.dxf', 'utf8'),
});
const curves = executeReplacementJob({
  kind: 'simplifyDxf',
  pattern: supplier,
  units: 'mm',
  layers: ['Cut'],
  types: ['ELLIPSE', 'SPLINE'],
  unique: false,
}).text;
if (!curves) throw new Error('Missing native supplier curve export.');
writeFileSync(resolve(directory, 'supplier-curves-mm.dxf'), curves);
const strip = executeReplacementJob({
  kind: 'simplifyDxf',
  pattern: supplier,
  units: 'mm',
  layers: ['Stencil'],
  types: ['LWPOLYLINE'],
  unique: false,
}).text;
if (!strip) throw new Error('Missing native supplier polyline widths.');
writeFileSync(resolve(directory, 'supplier-width-mm.dxf'), strip);
const widthMaterial = executeReplacementJob({
  kind: 'import',
  pattern: supplier,
  units: 'mm',
  layers: ['Stencil'],
});
writeFileSync(
  resolve(directory, 'supplier-width-filled-mm.dxf'),
  exportDxf(widthMaterial, { mode: 'filled' }),
);
const centimetres = executeReplacementJob({
  kind: 'read',
  text: readFileSync('tests/fixtures/dxf-supplier/units-cm.dxf', 'utf8'),
});
const converted = executeReplacementJob({
  kind: 'simplifyDxf',
  pattern: centimetres,
  units: 'header',
  layers: ['0'],
  types: ['CIRCLE'],
  unique: false,
}).text;
if (!converted) throw new Error('Missing converted centimetre drawing.');
writeFileSync(resolve(directory, 'supplier-converted-mm.dxf'), converted);
const affine = executeReplacementJob({
  kind: 'read',
  text: readFileSync('tests/fixtures/dxf-supplier/affine-polyline-mm.dxf', 'utf8'),
});
const affineOutput = executeReplacementJob({
  kind: 'simplifyDxf',
  pattern: affine,
  units: 'mm',
  layers: affine.layers,
  types: ['LWPOLYLINE'],
  unique: false,
}).text;
if (!affineOutput) throw new Error('Missing affine polyline linework.');
writeFileSync(resolve(directory, 'supplier-affine-polylines-mm.dxf'), affineOutput);
execFileSync(pythonExecutable(process.cwd()), ['scripts/validate-dxf-production.py', directory], {
  stdio: 'inherit',
  windowsHide: true,
});
