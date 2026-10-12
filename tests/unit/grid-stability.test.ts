import { resolveShapes, scaledCoordinate, type Vertex } from '@gerber-studio/geometry';
import { describe, expect, it } from 'vitest';

const triangle = (base: number, offsets: readonly (readonly [number, number])[]) => ({
  kind: 'region' as const,
  contours: [offsets.map(([x, y]): Vertex => [(base + x) / 1e6, (base + y) / 1e6, 0])],
});
describe('independent integer-grid translation stability', () => {
  it.each([0, 1e14, -1e14])('rejects a half-grid-square triangle at origin %s', (base) => {
    const shape = triangle(base, [
      [0, 0],
      [-13, 33],
      [37, -94],
    ]);
    expect(() => resolveShapes([shape])).toThrow(/Degenerate/);
  });
  it.each([0, 1e14, -1e14])('retains a valid grid-square triangle at origin %s', (base) => {
    const geometry = resolveShapes([
      triangle(base, [
        [0, 0],
        [1, 0],
        [0, 2],
      ]),
    ]);
    expect(geometry.components).toBe(1);
    expect(geometry.holes).toBe(0);
    expect(geometry.contours).toHaveLength(1);
    const contour = geometry.contours[0];
    if (contour?.kind !== 'path') throw new Error('Missing triangle');
    expect(
      new Set(
        contour.vertices.map(
          ([x, y]) => `${scaledCoordinate(x) - base},${scaledCoordinate(y) - base}`,
        ),
      ),
    ).toEqual(new Set(['0,0', '1,0', '0,2']));
  });
  it.each([0, 100000000, -100000000])(
    'preserves translated overlapping material and holes at %s mm',
    (base) => {
      const geometry = resolveShapes([
        { kind: 'rectangle', centre: { x: base, y: base }, width: 4, height: 4 },
        { kind: 'rectangle', centre: { x: base + 2, y: base }, width: 4, height: 4 },
      ]);
      expect(geometry.areaMm2).toBe(24);
      expect(geometry.components).toBe(1);
      expect(geometry.holes).toBe(0);
    },
  );
});
