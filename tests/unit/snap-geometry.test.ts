import { readFileSync } from 'node:fs';
import type { BoundaryEdge } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';
import { inspectionLayers } from '../../apps/web/viewer/inspection';
import { snapPoint } from '../../apps/web/viewer/measurements';
import { edgeIntersections, edgeSnapPoints } from '../../apps/web/viewer/snap-geometry';

const line: BoundaryEdge = { start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, arc: null };
const circle: BoundaryEdge = {
  start: { x: 2, y: 0 },
  end: { x: 2, y: 0 },
  arc: { centre: { x: 0, y: 0 }, radius: 2, startAngle: 0, sweep: 2 * Math.PI },
};
const p = { x: 3, y: 3 };
// Expectations use elementary segment projection and circle equations, independent of query code.
it('computes endpoints, segment/arc midpoints, circle centres and cardinal quadrants', () => {
  expect(edgeSnapPoints(line, 'endpoint', p)).toEqual([line.start, line.end]);
  expect(edgeSnapPoints(circle, 'endpoint', p)).toEqual([]);
  expect(edgeSnapPoints(line, 'midpoint', p)).toEqual([{ x: 2, y: 0 }]);
  expect(edgeSnapPoints(circle, 'center', p)).toEqual([{ x: 0, y: 0 }]);
  if (!circle.arc) throw new Error('Missing circle');
  const quarter = { ...circle, end: { x: 0, y: 2 }, arc: { ...circle.arc, sweep: Math.PI / 2 } };
  expect(edgeSnapPoints(quarter, 'midpoint', p)[0]?.x).toBeCloseTo(Math.SQRT2, 12);
  expect(edgeSnapPoints(quarter, 'quadrant', p)).toHaveLength(2);
});
it('uses finite perpendicular feet, analytic tangents and explicit extension/parallel projections', () => {
  expect(edgeSnapPoints(line, 'perpendicular', p, { x: 3, y: 5 })).toEqual([{ x: 3, y: 0 }]);
  expect(edgeSnapPoints(line, 'perpendicular', p, { x: 5, y: 5 })).toEqual([]);
  const tangent = edgeSnapPoints(circle, 'tangent', p, { x: 4, y: 0 });
  expect(tangent).toHaveLength(2);
  expect(tangent[0]?.x).toBeCloseTo(1, 12);
  expect(tangent[0]?.y).toBeCloseTo(Math.sqrt(3), 12);
  expect(edgeSnapPoints(circle, 'tangent', p, { x: 1, y: 0 })).toEqual([]);
  expect(edgeSnapPoints(line, 'extension', { x: 6, y: 2 })).toEqual([{ x: 6, y: 0 }]);
  expect(edgeSnapPoints(line, 'parallel', { x: 6, y: 3 }, { x: 2, y: 2 })).toEqual([
    { x: 6, y: 2 },
  ]);
});
it('distinguishes finite and apparent line intersections and filters circle sweeps', () => {
  const vertical: BoundaryEdge = { start: { x: 6, y: -1 }, end: { x: 6, y: 1 }, arc: null };
  expect(edgeIntersections(line, vertical)).toEqual([]);
  expect(edgeIntersections(line, vertical, true)).toEqual([{ x: 6, y: 0 }]);
  const diameter: BoundaryEdge = { start: { x: -3, y: 0 }, end: { x: 3, y: 0 }, arc: null };
  expect(edgeIntersections(circle, diameter)).toEqual([
    { x: 2, y: 0 },
    { x: -2, y: 0 },
  ]);
  if (!circle.arc) throw new Error('Missing circle');
  const other = { ...circle, arc: { ...circle.arc, centre: { x: 2, y: 0 } } };
  const intersections = edgeIntersections(circle, other);
  expect(intersections[0]?.x).toBe(1);
  expect(intersections[0]?.y).toBeCloseTo(Math.sqrt(3), 12);
  expect(edgeIntersections(circle, circle)).toEqual([]);
});
it('filters every competing snap under an override and respects node/insertion provenance', () => {
  const geometry = interpretGerber(
    readFileSync('tests/fixtures/gerber/f004-clear-hole.gbr', 'utf8'),
  ).geometry;
  if (!geometry) throw new Error('Missing approved ring');
  const layers = inspectionLayers({
    id: 'board',
    worldUnits: 'mm',
    boundsMm: geometry.boundsMm,
    layers: [
      {
        id: 'ring',
        displayName: 'Ring',
        sourceName: 'ring.gbr',
        source: '',
        sourceUnits: 'mm',
        attributes: {},
        diagnostics: [],
        state: 'ready',
        parseResult: null,
        geometry,
        boundsMm: geometry.boundsMm,
        visible: true,
        colour: '#fff',
        opacity: 1,
      },
    ],
  });
  const result = snapPoint(layers, { x: 5, y: 1.1 }, 0.2, {
    override: 'midpoint',
    modes: ['nearest'],
  });
  expect(result.point).toEqual({ x: 5, y: 1 });
  expect(result.label).toContain('Midpoint');
  const firstEndpoint = snapPoint(layers, { x: 1, y: 1 }, 12, { override: 'endpoint' });
  const nextEndpoint = snapPoint(layers, { x: 1, y: 1 }, 12, { override: 'endpoint', index: 1 });
  expect(firstEndpoint.candidateCount).toBe(8);
  expect(nextEndpoint.point).not.toEqual(firstEndpoint.point);
  expect(snapPoint(layers, { x: 1, y: 1 }, 12, { override: 'endpoint', index: 8 }).point).toEqual(
    firstEndpoint.point,
  );
  expect(
    snapPoint(layers, { x: 1, y: 1 }, 12, { override: 'endpoint', index: -1 }).candidateIndex,
  ).toBe(7);

  const first = layers[0];
  if (!first) throw new Error('Missing layer');
  const dense = { ...first, artwork: Array.from({ length: 100 }, () => first.artwork).flat() };
  expect(snapPoint([dense], { x: 5, y: 5 }, 10, { override: 'intersection' }).label).toBe(
    'Snap limit — free point',
  );
  expect(snapPoint(layers, { x: 5, y: 5 }, 0.2, { override: 'endpoint' }).label).toBe('Free point');
  expect(
    snapPoint([], { x: 1, y: 1 }, 0.1, { override: 'node', nodes: [{ x: 1, y: 1 }] }).label,
  ).toBe('Node');
  expect(
    snapPoint([], { x: 1, y: 1 }, 0.1, { override: 'insertion', insertions: [{ x: 1, y: 1 }] })
      .label,
  ).toBe('Clipboard insertion');
});
