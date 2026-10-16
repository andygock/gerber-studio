// Export actual new grid results for the unrelated Python reference reader.
import { mkdirSync, writeFileSync } from 'node:fs';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { resolveExposures } from '@gerber-studio/geometry';
import { advancedGrid, defaultGrid } from '../apps/web/artwork/stencil-grid';

const input = resolveExposures([
  { polarity: 'dark', shape: { kind: 'rectangle', width: 12, height: 8, centre: { x: 0, y: 0 } } },
]);
mkdirSync('artifacts/stencil-grid', { recursive: true });
for (const [name, edit, area] of [
  ['rounded', defaultGrid, undefined],
  ['target', { ...defaultGrid, coveragePercent: 50 }, undefined],
  ['copper', { ...defaultGrid, coveragePercent: 40, coverageReference: 'copper' as const }, 120],
] as const) {
  const geometry = advancedGrid(input, edit, area);
  for (const units of ['mm', 'in'] as const)
    writeFileSync(`artifacts/stencil-grid/${name}-${units}.dxf`, exportDxf(geometry, { units }));
}
