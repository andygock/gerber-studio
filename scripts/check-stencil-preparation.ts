// Export actual edited geometry only; the unrelated Python reader supplies numerical reference truth.
import { mkdirSync, writeFileSync } from 'node:fs';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { resolveExposures, selectionItems } from '@gerber-studio/geometry';
import { previewStencil, type StencilEdit } from '../apps/web/artwork/stencil';

const rect = (width: number, height: number) => ({
  kind: 'rectangle' as const,
  centre: { x: 0, y: 0 },
  width,
  height,
});
const rectangle = resolveExposures([{ polarity: 'dark', shape: rect(4, 2) }]);
const circle = resolveExposures([
  { polarity: 'dark', shape: { kind: 'circle', centre: { x: 0, y: 0 }, radius: 1 } },
]);
const ring = resolveExposures([
  { polarity: 'dark', shape: rect(8, 8) },
  { polarity: 'clear', shape: rect(4, 4) },
]);
mkdirSync('artifacts/stencil-preparation', { recursive: true });
const cases: readonly [string, typeof rectangle, StencilEdit][] = [
  [
    'panes',
    resolveExposures([{ polarity: 'dark', shape: rect(12, 8) }]),
    { kind: 'panes', rows: 2, columns: 3, webMm: 1, insetMm: 1, coveragePercent: null },
  ],
  ['inset', rectangle, { kind: 'offset', distanceMm: -0.25 }],
  ['dimensions', rectangle, { kind: 'dimensions', widthPercent: 80, heightPercent: 50 }],
  ['area', rectangle, { kind: 'area', reductionPercent: 25 }],
  ['circle', circle, { kind: 'offset', distanceMm: -0.25 }],
  ['ring', ring, { kind: 'offset', distanceMm: -0.5 }],
];
for (const [name, source, edit] of cases) {
  const result = previewStencil(
    source,
    selectionItems(source).map((i) => i.id),
    edit,
  ).geometry;
  writeFileSync(`artifacts/stencil-preparation/${name}.dxf`, exportDxf(result));
}
