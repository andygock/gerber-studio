import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { resolveShapes } from '@gerber-studio/geometry';
import sharp from 'sharp';
import { arrayGeometry } from '../apps/web/artwork/arrays';

// Expectations are independently authored SVG primitives and Euclidean maths from M15, never production
// contours. librsvg rasterises both encodings; the Python companion independently reads exported DXF.
const directory = resolve('artifacts/drawing');
mkdirSync(directory, { recursive: true });
const svg = (view: string, width: number, height: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="${view}"><g transform="scale(1,-1)" fill="black">${body}</g></svg>`;
const circle = (x: number, y: number) => `<circle cx="${x}" cy="${y}" r="1"/>`;
const rect = arrayGeometry(resolveShapes([{ kind: 'circle', centre: { x: 0, y: 0 }, radius: 1 }]), {
  kind: 'rectangular',
  rows: 2,
  columns: 3,
  rowPitch: 20,
  columnPitch: 10,
  angle: 0,
});
const polar = arrayGeometry(
  resolveShapes([{ kind: 'circle', centre: { x: 5, y: 0 }, radius: 1 }]),
  { kind: 'polar', count: 4, centre: { x: 0, y: 0 }, sweep: 360, rotateItems: true },
);
const cases = [
  {
    name: 'rectangular',
    geometry: rect,
    reference: svg(
      '-1 -21 22 22',
      22,
      22,
      [0, 20].flatMap((y) => [0, 10, 20].map((x) => circle(x, y))).join(''),
    ),
    area: 6 * Math.PI,
    components: 6,
  },
  {
    name: 'polar',
    geometry: polar,
    reference: svg(
      '-6 -6 12 12',
      12,
      12,
      circle(5, 0) + circle(0, 5) + circle(-5, 0) + circle(0, -5),
    ),
    area: 4 * Math.PI,
    components: 4,
  },
];
const pixels = async (source: string) =>
  sharp(Buffer.from(source), { density: 254 }).resize(600, 600).ensureAlpha().raw().toBuffer();
const evidence = [];
for (const item of cases) {
  const actual = exportSvg(item.geometry),
    dxf = exportDxf(item.geometry),
    a = await pixels(actual),
    b = await pixels(item.reference);
  assert.equal(a.length, b.length);
  let delta = 0;
  for (let i = 3; i < a.length; i += 4) delta += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  const coverage = delta / ((a.length / 4) * 255);
  assert.ok(coverage < 0.001, `${item.name}: independent alpha mismatch ${coverage}`);
  assert.ok(Math.abs(item.geometry.areaMm2 - item.area) < 1e-8);
  assert.equal(item.geometry.components, item.components);
  for (const [suffix, data] of [
    ['actual.svg', actual],
    ['reference.svg', item.reference],
    ['dxf', dxf],
  ] as const)
    writeFileSync(resolve(directory, `${item.name}.${suffix}`), data);
  evidence.push({
    name: item.name,
    area: item.area,
    components: item.components,
    alphaDifference: coverage,
    actualSha256: createHash('sha256').update(actual).digest('hex'),
    referenceSha256: createHash('sha256').update(item.reference).digest('hex'),
    dxfSha256: createHash('sha256').update(dxf).digest('hex'),
  });
}
writeFileSync(
  resolve(directory, 'independent-evidence.json'),
  `${JSON.stringify({ reviewer: 'Codex', date: '2026-10-15', method: 'Independent Euclidean maths and hand-authored SVG rasterised by sharp/librsvg', sharp: sharp.versions, ...{ cases: evidence } }, null, 2)}\n`,
);
console.log('PASS independent mathematical/SVG raster drawing array readback.');
