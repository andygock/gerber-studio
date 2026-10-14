import type { DrawingPrimitive } from '@gerber-studio/shared';
import { expect, it } from 'vitest';
import { extendPath, trimPath } from '../../apps/web/artwork/path-editing';

const line = (ax: number, ay: number, bx: number, by: number): DrawingPrimitive => ({
  kind: 'line',
  closed: false,
  width: 1,
  points: [
    { x: ax, y: ay },
    { x: bx, y: by },
  ],
});
// Independent axis intersections verify the retained side and physical centreline, including two cuts.
it('trims the picked side and extends only forward to a finite boundary', () => {
  expect(trimPath(line(0, 0, 10, 0), line(4, -2, 4, 2), { x: 8, y: 0 })).toEqual([
    line(0, 0, 4, 0),
  ]);
  expect(extendPath(line(0, 0, 10, 0), line(12, -2, 12, 2), { x: 10, y: 0 })).toEqual(
    line(0, 0, 12, 0),
  );
  expect(() => extendPath(line(0, 0, 10, 0), line(4, -2, 4, 2), { x: 10, y: 0 })).toThrow();
});
it('splits a centreline at two analytic circle intersections', () => {
  expect(
    trimPath(
      line(0, 0, 10, 0),
      { kind: 'circle', centre: { x: 5, y: 0 }, radius: 1 },
      { x: 5, y: 0 },
    ),
  ).toEqual([line(0, 0, 4, 0), line(6, 0, 10, 0)]);
});
