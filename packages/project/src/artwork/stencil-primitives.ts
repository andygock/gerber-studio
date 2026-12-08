import { type GeometryDocument, resolveExposures } from '@gerber-studio/geometry';

// Eight tangent points and quarter-circle bulges give exact rounded rectangles, without tessellation.
export function roundedRectangle(width: number, height: number, r: number): GeometryDocument {
  const x = width / 2,
    y = height / 2,
    b = Math.tan(Math.PI / 8);
  return resolveExposures([
    {
      polarity: 'dark',
      shape: {
        kind: 'region',
        contours: [
          [
            [-x + r, -y, 0],
            [x - r, -y, b],
            [x, -y + r, 0],
            [x, y - r, b],
            [x - r, y, 0],
            [-x + r, y, b],
            [-x, y - r, 0],
            [-x, -y + r, b],
          ],
        ],
      },
    },
  ]);
}
