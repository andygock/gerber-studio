import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exportPdf, exportPdfLayers } from '@gerber-studio/exporter-pdf';
import type { GeometryDocument, Vertex } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { pythonExecutable } from './python.js';

const directory = resolve('artifacts/pdf');
mkdirSync(directory, { recursive: true });
const geometry = (path: string) => {
  const result = interpretGerber(readFileSync(path, 'utf8'));
  if (!result.geometry) throw new Error(`PDF fixture failed: ${path}`);
  return result.geometry;
};
const ring = geometry('tests/fixtures/gerber/f004-clear-hole.gbr');
const circle = geometry('tests/fixtures/gerber/f006-layer-inch-circle.gbr');
const rectangle = geometry('tests/fixtures/gerber/f005-layer-mm-rectangle.gbr');
const asLayer = (document: GeometryDocument, colour = '#000000', opacity = 1) => ({
  geometry: document,
  colour,
  opacity,
  visible: true,
});
const save = (name: string, bytes: Uint8Array) =>
  writeFileSync(resolve(directory, `${name}.pdf`), bytes);
save('ring', await exportPdf(ring));
save('circle', await exportPdf(circle));
save(
  'aligned',
  await exportPdfLayers([asLayer(rectangle, '#ff0000'), asLayer(circle, '#0000ff', 0.5)]),
);
save('nested', await exportPdf(geometry('tests/fixtures/m03/f014.gbr')));
// Independent review specifies these two square holes; this document is input, never reference output.
const square = (x: number, y: number, width: number): readonly Vertex[] => [
  [x, y, 0],
  [x + width, y, 0],
  [x + width, y + width, 0],
  [x, y + width, 0],
];
const touching: GeometryDocument = {
  shapes: [],
  contours: [
    { kind: 'path', vertices: square(-20, -30, 8), depth: 0 },
    { kind: 'path', vertices: square(-18, -28, 2), depth: 1 },
    { kind: 'path', vertices: square(-16, -26, 2), depth: 1 },
  ],
  boundsMm: { min: { x: -20, y: -30 }, max: { x: -12, y: -22 } },
  areaMm2: 56,
  holes: 2,
  components: 1,
  toleranceMm: 0,
  approximated: false,
};
save('touching', await exportPdf(touching));
save('black', await exportPdfLayers([asLayer(ring, '#ff0000', 0.1)], { appearance: 'black' }));
save('outlines', await exportPdf(ring, { mode: 'outlines', strokeWidthMm: 0.2, marginMm: 1 }));
save('a4', await exportPdf(ring, { pageSize: 'a4', marginMm: 5 }));
save(
  'fit',
  await exportPdf(ring, { pageSize: 'a3', orientation: 'landscape', scale: 'fit', marginMm: 5 }),
);
for (const [name, sweep] of [
  ['arc-ccw', Math.PI / 2],
  ['arc-cw', -Math.PI / 2],
  ['arc-major', (3 * Math.PI) / 2],
] as const) {
  // R=100 mm sectors at a negative centre; their independent bounds and radial expectations are in Python.
  const end = [100 * Math.cos(sweep), 100 * Math.sin(sweep)];
  const sector: GeometryDocument = {
    shapes: [],
    contours: [
      {
        kind: 'path',
        depth: 0,
        vertices: [
          [-100, -300, Math.tan(sweep / 4)],
          [-200 + (end[0] ?? 0), -300 + (end[1] ?? 0), 0],
          [-200, -300, 0],
        ],
      },
    ],
    boundsMm: {
      min: { x: sweep > Math.PI ? -300 : -200, y: sweep < 0 || sweep > Math.PI ? -400 : -300 },
      max: { x: -100, y: sweep < 0 ? -300 : -200 },
    },
    areaMm2: 5000 * Math.abs(sweep),
    holes: 0,
    components: 1,
    toleranceMm: 0,
    approximated: false,
  };
  save(name, await exportPdf(sector));
}
// Fail if the frozen unrelated references changed; output hashes are evidence, never new reference truth.
const cases = JSON.parse(readFileSync('tests/fixtures/pdf/cases.json', 'utf8')) as {
  reference_file: string;
  sha256: string;
}[];
for (const item of cases) {
  const hash = createHash('sha256')
    .update(readFileSync(`tests/fixtures/pdf/${item.reference_file}`))
    .digest('hex');
  if (hash !== item.sha256)
    throw new Error(`Independent PDF reference hash mismatch: ${item.reference_file}`);
}
execFileSync(pythonExecutable(process.cwd()), ['scripts/reference/verify-pdf.py', directory], {
  stdio: 'inherit',
  windowsHide: true,
});
