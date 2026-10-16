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
});
