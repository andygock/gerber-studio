import { expect, it } from 'vitest';
import { offsetDrawing } from '../../apps/web/artwork/drawing-offset';

// Unit left normal of (3,4) is (-4/5,3/5), independently giving offset2=(-1.6,1.2).
it('offsets the centreline without changing physical width', () => {
  const result = offsetDrawing(
    {
      kind: 'line',
      points: [
        { x: 0, y: 0 },
        { x: 3, y: 4 },
      ],
      width: 1,
      closed: false,
    },
    2,
  );
  expect(result).toEqual({
    kind: 'line',
    points: [
      { x: -1.6, y: 1.2 },
      { x: 1.4, y: 5.2 },
    ],
    width: 1,
    closed: false,
  });
});
it('insets closed dimensions and refuses collapse', () => {
  expect(
    offsetDrawing({ kind: 'rectangle', origin: { x: 0, y: 0 }, width: 8, height: 6, angle: 0 }, -1),
  ).toEqual({ kind: 'rectangle', origin: { x: 1, y: 1 }, width: 6, height: 4, angle: 0 });
  expect(() => offsetDrawing({ kind: 'circle', centre: { x: 0, y: 0 }, radius: 1 }, -2)).toThrow();
});
