// Production results only; unrelated Python establishes numerical truth and reads these files.
import { mkdirSync, writeFileSync } from 'node:fs';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { resolveExposures } from '@gerber-studio/geometry';
import { editAperture, type ShapeEdit } from '../apps/web/artwork/stencil-shapes';

const input = resolveExposures([
  { polarity: 'dark', shape: { kind: 'rectangle', width: 4, height: 2, centre: { x: 0, y: 0 } } },
]);
const edit: ShapeEdit = {
  kind: 'shape',
  shape: 'rounded',
  widthMm: 4,
  heightMm: 2,
  radiusMm: 0.25,
  rotationDegrees: 0,
  anchor: 'centre',
  offset: { x: 0, y: 0 },
};
mkdirSync('artifacts/stencil-modifications', { recursive: true });
for (const shape of ['rectangle', 'rounded', 'obround', 'circle'] as const) {
  const result = editAperture(input, {
    ...edit,
    shape,
    ...(shape === 'circle' ? { heightMm: 4 } : {}),
  });
  for (const units of ['mm', 'in'] as const)
    writeFileSync(
      `artifacts/stencil-modifications/${shape}-${units}.dxf`,
      exportDxf(result, { units }),
    );
  writeFileSync(`artifacts/stencil-modifications/${shape}.svg`, exportSvg(result));
}

for (const shape of ['home', 'crown', 'v', 'u'] as const) {
  for (const variant of ['plain', 'rounded', 'split'] as const) {
    const result = editAperture(input, {
      ...edit,
      shape,
      radiusMm: variant === 'rounded' ? 0.1 : 0,
      depth: 1,
      mouth: 1,
      parameterUnits: 'mm',
      splitGapMm: variant === 'split' ? 0.2 : 0,
      flipX: false,
      directionConfirmed: true,
    });
    const name = `${shape}-${variant}`;
    for (const units of ['mm', 'in'] as const)
      writeFileSync(
        `artifacts/stencil-modifications/${name}-${units}.dxf`,
        exportDxf(result, { units }),
      );
    writeFileSync(`artifacts/stencil-modifications/${name}.svg`, exportSvg(result));
  }
}
