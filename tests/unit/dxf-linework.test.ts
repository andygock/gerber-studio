import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readDxf } from '../../apps/web/artwork/dxf';
import {
  dxfLinework,
  outsideDxfPolylines,
  uniqueDxfEdges,
  writeDxfLinework,
} from '../../apps/web/artwork/dxf/linework';

// Synthetic grid truth is independently approved: four 3x4 cells, four circles and twelve unique edges.
describe('static DXF linework', () => {
  const pattern = () => readDxf(readFileSync('tests/fixtures/dxf-simplification/grid.dxf', 'utf8'));
  it('preserves independent closed shapes and physical placement without material nesting', () => {
    const p = pattern(),
      drawing = dxfLinework(p, 'mm', p.layers, ['CIRCLE', 'LWPOLYLINE']);
    expect(drawing.entities).toHaveLength(8);
    expect(drawing.bounds).toEqual({ min: { x: 0, y: 0 }, max: { x: 6, y: 8 } });
    const output = readDxf(writeDxfLinework(drawing, 'in'));
    expect(output.units).toBe('in');
    const bounds = dxfLinework(output, 'in', output.layers, ['CIRCLE', 'LWPOLYLINE']).bounds;
    expect(bounds?.max.x).toBeCloseTo(6, 12);
    expect(bounds?.max.y).toBeCloseTo(8, 12);
    expect(bounds?.min).toEqual(drawing.bounds?.min);
    expect(output.entities.filter((e) => e.type === 'LWPOLYLINE')).toHaveLength(4);
  });
  it('removes exact shared edges only and is idempotent', () => {
    const p = pattern(),
      drawing = dxfLinework(p, 'mm', p.layers, ['CIRCLE', 'LWPOLYLINE']);
    const cleaned = uniqueDxfEdges(drawing);
    expect(cleaned.removed).toBe(4);
    expect(cleaned.drawing.entities.filter((e) => e.primitive.type === 'LINE')).toHaveLength(12);
    expect(uniqueDxfEdges(cleaned.drawing).removed).toBe(0);
    const first = cleaned.drawing.entities.find((e) => e.primitive.type === 'LINE');
    if (first?.primitive.type !== 'LINE') throw new Error('Missing line');
    const near = {
      ...first,
      primitive: {
        ...first.primitive,
        end: [first.primitive.end[0] + 1e-9, first.primitive.end[1]] as const,
      },
    };
    expect(
      uniqueDxfEdges({ ...drawing, entities: [first, near, { ...first, layer: 'Other' }] }).removed,
    ).toBe(0);
  });
  it('compares directed arcs modulo whole turns without snapping nearby edges', () => {
    // Independent rational reduction gives one quarter-turn, its complementary sweep and a nearby arc.
    const angles = [
      [0, 90],
      [360, 450],
      [-360, -270],
      [90, 0],
      [0, 90.000001],
    ] as const;
    const entities = angles.map(([start, end], index) => ({
      id: String(index),
      layer: '0',
      primitive: { type: 'ARC' as const, centre: [0, 0] as const, radius: 1, start, end },
    }));
    const cleaned = uniqueDxfEdges({ entities, bounds: null });
    expect(cleaned.removed).toBe(2);
    expect(cleaned.drawing.entities.map((e) => e.primitive)).toEqual([
      entities[0]?.primitive,
      entities[3]?.primitive,
      entities[4]?.primitive,
    ]);
  });
  it('reduces only selected closed straight polylines to their outer perimeter', () => {
    const p = pattern(),
      drawing = dxfLinework(p, 'mm', p.layers, ['CIRCLE', 'LWPOLYLINE']);
    const reduced = outsideDxfPolylines(drawing);
    expect(reduced.entities.filter((e) => e.primitive.type === 'CIRCLE')).toHaveLength(4);
    const paths = reduced.entities.filter((e) => e.primitive.type === 'LWPOLYLINE');
    expect(paths).toHaveLength(1);
    expect(reduced.bounds).toEqual(drawing.bounds);
    expect(() =>
      outsideDxfPolylines({
        ...drawing,
        entities: drawing.entities.map((e) =>
          e.primitive.type === 'LWPOLYLINE'
            ? { ...e, primitive: { ...e.primitive, closed: false } }
            : e,
        ),
      }),
    ).toThrow('closed straight');
  });
  it('selects circles independently of same-layer rectangle boundaries', () => {
    const p = pattern(),
      drawing = dxfLinework(p, 'mm', p.layers, ['CIRCLE']);
    expect(drawing.entities).toHaveLength(4);
    expect(drawing.entities.every((e) => e.primitive.type === 'CIRCLE')).toBe(true);
    expect(() => dxfLinework(p, 'mm', p.layers, [])).toThrow('Choose');
  });
  it('uses partial-arc bounds and refuses hidden or degenerate selected geometry', () => {
    const source = (body: string) => `0\nSECTION\n2\nENTITIES\n${body}0\nENDSEC\n0\nEOF\n`;
    const body = '0\nARC\n10\n0\n20\n0\n40\n2\n50\n0\n51\n90\n';
    const p = readDxf(source(body)),
      drawing = dxfLinework(p, 'mm', p.layers, ['ARC']);
    expect(drawing.bounds?.min.x).toBeCloseTo(0, 12);
    expect(drawing.bounds?.min.y).toBeCloseTo(0, 12);
    expect(drawing.bounds?.max).toEqual({ x: 2, y: 2 });
    expect(() => dxfLinework(readDxf(source(`${body}60\n1\n`)), 'mm', ['0'], ['ARC'])).toThrow(
      'visible',
    );
    expect(() =>
      dxfLinework(readDxf(source(body.replace('51\n90', '51\n0'))), 'mm', ['0'], ['ARC']),
    ).toThrow('distinct');
  });
});
