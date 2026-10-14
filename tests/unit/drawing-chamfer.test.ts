import { expect, it } from 'vitest';
import { chamferDrawing } from '../../apps/web/artwork/drawing-chamfer';

const p = {
  kind: 'polyline' as const,
  closed: false,
  width: 0.5,
  points: [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 4 },
  ],
};
it('cuts a right corner by two physical distances or a triangle angle', () => {
  expect(chamferDrawing(p, 1, 1, 2)).toEqual({
    ...p,
    points: [
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 4, y: 2 },
      { x: 4, y: 4 },
    ],
  });
  const angled = chamferDrawing(p, 1, 1, 45, true);
  if (angled.kind !== 'polyline') throw new Error('Missing path.');
  expect(angled.points[2]?.y).toBeCloseTo(1);
  expect(() => chamferDrawing(p, 1, 5, 1)).toThrow();
});
