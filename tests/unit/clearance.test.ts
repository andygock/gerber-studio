import type { Contour, GeometryDocument } from '@gerber-studio/geometry';
import { expect, it } from 'vitest';
import { closestEdges, measureClearance } from '../../apps/web/viewer/clearance.js';

function geometry(contours: Contour[]): GeometryDocument {
  return {
    contours,
    shapes: [],
    boundsMm: null,
    areaMm2: 0,
    components: 1,
    holes: 0,
    toleranceMm: 0.005,
    approximated: false,
  };
}
const circle = (x: number, radius: number, depth = 0): Contour => ({
  kind: 'circle',
  centre: { x, y: 0 },
  radius,
  depth,
});
it('finds analytic circle gaps and closest points, including inner hole boundaries', () => {
  const gap = measureClearance(geometry([circle(0, 1)]), geometry([circle(5, 2)]));
  expect(gap.distance).toBe(2);
  expect(gap.a).toEqual({ x: 1, y: 0 });
  expect(gap.b).toEqual({ x: 3, y: 0 });
  expect(gap.relation).toBe('gap');
  expect(
    measureClearance(geometry([circle(0, 5), circle(0, 3, 1)]), geometry([circle(0, 1)])).distance,
  ).toBeCloseTo(2, 12);
});
it('reports containment, coincident artwork and crossing artwork as zero-distance overlap', () => {
  for (const [a, b] of [
    [circle(0, 10), circle(0, 1)],
    [circle(0, 1), circle(0, 1)],
    [circle(0, 1), circle(1, 1)],
  ]) {
    if (!a || !b) throw new Error('Missing test contour');
    const result = measureClearance(geometry([a]), geometry([b]));
    expect(result.distance).toBe(0);
    expect(result.relation).toBe('overlap');
  }
  expect(measureClearance(geometry([circle(0, 1)]), geometry([circle(2, 1)])).relation).toBe(
    'contact',
  );
});
it('finds finite line/circle stationary minima and intersections', () => {
  const line = { start: { x: -5, y: 3 }, end: { x: 5, y: 3 }, arc: null };
  const arc = {
    start: { x: 1, y: 0 },
    end: { x: 1, y: 0 },
    arc: { centre: { x: 0, y: 0 }, radius: 1, startAngle: 0, sweep: 2 * Math.PI },
  };
  const gap = closestEdges(line, arc);
  expect(gap.distance).toBeCloseTo(2, 12);
  expect(gap.a.x).toBeCloseTo(0, 12);
  expect(gap.b.y).toBeCloseTo(1, 12);
  expect(closestEdges({ ...line, start: { x: -5, y: 0 }, end: { x: 5, y: 0 } }, arc).distance).toBe(
    0,
  );
});
it('respects finite arc sweeps and reports conservative boundary uncertainty', () => {
  const quarter = {
    start: { x: 1, y: 0 },
    end: { x: 0, y: 1 },
    arc: { centre: { x: 0, y: 0 }, radius: 1, startAngle: 0, sweep: Math.PI / 2 },
  };
  expect(
    closestEdges(quarter, { start: { x: -2, y: 0 }, end: { x: -2, y: 0 }, arc: null }).distance,
  ).toBeCloseTo(Math.sqrt(5), 12);
  const result = measureClearance(
    { ...geometry([circle(0, 1)]), approximated: true },
    geometry([circle(2.001, 1)]),
  );
  expect(result.uncertaintyMm).toBeCloseTo(0.005001, 12);
  expect(result.relation).toBe('contact');
});
it('fails explicitly before exceeding the boundary-pair resource limit', () => {
  const contour: Contour = {
    kind: 'path',
    depth: 0,
    vertices: Array.from({ length: 500 }, (_, index) => [index, 0, 0] as const),
  };
  expect(() => measureClearance(geometry([contour]), geometry([contour]))).toThrow(
    '200000 boundary pairs',
  );
});
