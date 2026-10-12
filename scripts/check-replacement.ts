// Generate only actual exports here; the unrelated Python reader supplies expected geometry and SVG truth.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { resolveShapes, selectionItems } from '@gerber-studio/geometry';
import sharp from 'sharp';
import { readDxf, resolveDxf } from '../apps/web/artwork/dxf';
import {
  alignmentTransform,
  defaultAlignment,
  prepareReplacement,
  referenceInstance,
  transformGeometry,
} from '../apps/web/artwork/replacement';
import { pythonExecutable } from './python';

const directory = resolve('artifacts/replacement');
mkdirSync(directory, { recursive: true });
const input = readDxf(readFileSync('tests/fixtures/stencil/windows.dxf', 'utf8')),
  windows = resolveDxf(input, 'mm', input.layers);
const aligned = transformGeometry(
  windows,
  alignmentTransform(windows, windows, {
    ...defaultAlignment,
    mode: 'twoPoint',
    sourceA: { x: 10, y: 20 },
    sourceB: { x: 30, y: 20 },
    targetA: { x: 100, y: 50 },
    targetB: { x: 100, y: 70 },
  }),
);
const rectangle = (x: number, y: number, width: number, height: number) => ({
  kind: 'rectangle' as const,
  centre: { x, y },
  width,
  height,
});
const base = resolveShapes([rectangle(0, 0, 4, 2), rectangle(10, 0, 2, 4), rectangle(20, 0, 2, 2)]),
  items = selectionItems(base);
const a = items.find((item) => item.centre.x === 0),
  b = items.find((item) => item.centre.x === 10);
if (!a || !b) throw new Error('Missing reference rectangles.');
const modified = prepareReplacement({
  base,
  pattern: resolveShapes([rectangle(0, 0, 2, 1)]),
  referenceIds: [a.id],
  instances: [
    referenceInstance([a.id]),
    {
      ...referenceInstance([b.id]),
      transform: { angle: Math.PI / 2, translation: { x: 10, y: 0 } },
    },
  ],
  alignment: defaultAlignment,
  boundary: null,
  minimumWebMm: 0,
}).geometry;
for (const [name, geometry] of Object.entries({ windows, aligned, modified }))
  for (const units of ['mm', 'in'] as const) {
    writeFileSync(resolve(directory, `${name}-${units}.svg`), exportSvg(geometry, { units }));
    for (const mode of ['outlines', 'filled'] as const)
      writeFileSync(
        resolve(directory, `${name}-${units}-${mode}.dxf`),
        exportDxf(geometry, { units, mode }),
      );
  }
execFileSync(pythonExecutable(process.cwd()), ['scripts/reference/verify-replacement-exports.py'], {
  stdio: 'inherit',
  windowsHide: true,
});
const raster = async (path: string) =>
  sharp(readFileSync(path), { density: 254 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
for (const name of ['windows', 'aligned', 'modified']) {
  const expected = await raster(resolve(directory, `${name}-reference.svg`));
  for (const units of ['mm', 'in']) {
    const actual = await raster(resolve(directory, `${name}-${units}.svg`));
    if (actual.info.width !== expected.info.width || actual.info.height !== expected.info.height)
      throw new Error(`${name}/${units}: SVG physical dimensions differ.`);
    let delta = 0;
    for (let i = 3; i < actual.data.length; i += 4)
      delta += Math.abs((actual.data[i] ?? 0) - (expected.data[i] ?? 0));
    if (delta / ((actual.data.length / 4) * 255) > 0.00001)
      throw new Error(`${name}/${units}: SVG differs from independent mathematical reference.`);
  }
}
console.log('PASS: six replacement SVG mm/in rasters match independent mathematical boundaries.');
