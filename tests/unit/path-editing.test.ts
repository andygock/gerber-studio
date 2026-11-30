import type { DrawingPrimitive } from '@gerber-studio/shared';
import { expect, it } from 'vitest';
import {
  breakPathDistance,
  extendPath,
  joinPaths,
  trimPath,
} from '../../apps/web/artwork/path-editing';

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
it('joins reversed matching endpoints and breaks at numerical physical distance', () => {
  const joined = joinPaths(line(0, 0, 4, 0), line(8, 0, 4, 0));
  expect(joined).toEqual({
    kind: 'polyline',
    closed: false,
    width: 1,
    points: [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 8, y: 0 },
    ],
  });
  expect(breakPathDistance(joined, 5)).toEqual([
    {
      kind: 'polyline',
      closed: false,
      width: 1,
      points: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 5, y: 0 },
      ],
    },
    line(5, 0, 8, 0),
  ]);
  expect(() => joinPaths(line(0, 0, 4, 0), line(5, 0, 8, 0))).toThrow();
  expect(() => breakPathDistance(joined, 8)).toThrow();
});
it('trims at an existing vertex and keeps numerical break ownership at self-crossings', () => {
  const p = {
    kind: 'polyline' as const,
    width: 1,
    closed: false,
    points: [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 8, y: 0 },
    ],
  };
  expect(trimPath(p, line(4, -1, 4, 1), { x: 2, y: 0 })).toEqual([line(4, 0, 8, 0)]);
  const crossing = {
    ...p,
    points: [
      { x: 0, y: 0 },
      { x: 4, y: 4 },
      { x: 0, y: 4 },
      { x: 4, y: 0 },
    ],
  };
  const parts = breakPathDistance(crossing, 6 * Math.SQRT2 + 4);
  const first = parts[0];
  if (first?.kind !== 'polyline') throw new Error('Missing ordered path.');
  expect(first.points.length).toBe(4);
  expect(first.points.at(-1)?.x).toBeCloseTo(2);
  expect(first.points.at(-1)?.y).toBeCloseTo(2);
});
