import type { BoundaryEdge } from '@gerber-studio/geometry';
import { expect, it } from 'vitest';
import { distanceSummary, nearestPoint, onArc } from '../../apps/web/viewer/measurements.js';

const line: BoundaryEdge = { start: { x: 1, y: 2 }, end: { x: 5, y: 2 }, arc: null };
it('projects points on finite segments and preserves signed deltas/angle', () => {
  expect(nearestPoint({ x: 3, y: 8 }, line)).toEqual({ x: 3, y: 2 });
  expect(nearestPoint({ x: -4, y: 2 }, line)).toEqual({ x: 1, y: 2 });
  expect(distanceSummary({ x: 4, y: 5 }, { x: 1, y: 1 })).toEqual({
    distance: 5,
    dx: -3,
    dy: -4,
    angle: (Math.atan2(-4, -3) * 180) / Math.PI,
  });
});
it('projects on exact circle/partial-arc boundaries without polygon sampling', () => {
  const arc: BoundaryEdge = {
    start: { x: 2, y: 0 },
    end: { x: 0, y: 2 },
    arc: { centre: { x: 0, y: 0 }, radius: 2, startAngle: 0, sweep: Math.PI / 2 },
  };
  const projected = nearestPoint({ x: 3, y: 3 }, arc);
  expect(projected.x).toBeCloseTo(Math.SQRT2, 12);
  expect(projected.y).toBeCloseTo(Math.SQRT2, 12);
  expect(nearestPoint({ x: -3, y: 0 }, arc)).toEqual({ x: 0, y: 2 });
  if (!arc.arc) throw new Error('Missing arc');
  expect(
    onArc({ ...arc, arc: { ...arc.arc, startAngle: 0, sweep: -Math.PI / 2 } }, { x: 0, y: -2 }),
  ).toBe(true);
});
