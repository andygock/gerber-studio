import { resolveExposures, resolveShapes, selectionItems } from '@gerber-studio/geometry';
import type { DrawingArray, DrawingDefinition } from '@gerber-studio/shared';
import { describe, expect, it } from 'vitest';
import { arrayGeometry, arrayTransforms } from '../../apps/web/artwork/arrays';
import { replayDrawings } from '../../apps/web/artwork/drawing';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

// Independent array centre/area/bounds expectations were established before code in M15.
const rect: DrawingArray = {
  kind: 'rectangular',
  rows: 2,
  columns: 3,
  columnPitch: 10,
  rowPitch: 20,
  angle: 0,
};
describe('physical arrays', () => {
  it('uses distinct full-turn placements, signed partial sweeps and optional item rotation', () => {
    const polar: DrawingArray = {
      kind: 'polar',
      count: 4,
      centre: { x: 0, y: 0 },
      sweep: 360,
      rotateItems: true,
    };
    const circle = resolveShapes([{ kind: 'circle', centre: { x: 5, y: 0 }, radius: 1 }]),
      result = arrayGeometry(circle, polar);
    expect(result.areaMm2).toBeCloseTo(4 * Math.PI, 8);
    expect(result.components).toBe(4);
    expect(result.boundsMm?.min.x).toBeCloseTo(-6, 8);
    expect(result.boundsMm?.max.y).toBeCloseTo(6, 8);
    expect(arrayTransforms(polar).map((t) => t.angle)).toEqual([
      0,
      Math.PI / 2,
      Math.PI,
      (3 * Math.PI) / 2,
    ]);
    expect(arrayTransforms({ ...polar, count: 3, sweep: -180 }).map((t) => t.angle)).toEqual([
      -0,
      -Math.PI / 2,
      -Math.PI,
    ]);
    expect(arrayGeometry(circle, { ...polar, count: 1, sweep: 0 }).areaMm2).toBeCloseTo(Math.PI, 8);
    const rectangle = resolveShapes([
      { kind: 'rectangle', centre: { x: 5, y: 0 }, width: 2, height: 1 },
    ]);
    expect(arrayGeometry(rectangle, polar).boundsMm?.max.y).toBeCloseTo(6, 8);
    expect(arrayGeometry(rectangle, { ...polar, rotateItems: false }).boundsMm?.max.y).toBeCloseTo(
      5.5,
      8,
    );
    expect(() => arrayTransforms({ ...polar, sweep: 361 })).toThrow('sweep');
    expect(() => arrayTransforms({ ...polar, sweep: 0 })).toThrow('non-zero');
    expect(() => arrayTransforms({ ...polar, count: 513 })).toThrow('512');
  });
  it('includes the seed once and uses physical pitch rather than bounding-box gaps', () => {
    const circle = resolveShapes([{ kind: 'circle', centre: { x: 0, y: 0 }, radius: 1 }]),
      result = arrayGeometry(circle, rect);
    expect(result.areaMm2).toBeCloseTo(6 * Math.PI, 8);
    expect(result.components).toBe(6);
    expect(result.holes).toBe(0);
    expect(result.boundsMm).toEqual({ min: { x: -1, y: -1 }, max: { x: 21, y: 21 } });
    expect(arrayTransforms({ ...rect, angle: 90 })[1]?.translation.y).toBeCloseTo(10, 10);
    const material = executeReplacementJob({
      kind: 'array',
      geometry: circle,
      ids: selectionItems(circle).map((i) => i.id),
      array: rect,
    });
    if (!('areaMm2' in material)) throw new Error('Wrong Worker result.');
    expect(material.areaMm2).toBeCloseTo(6 * Math.PI, 4);
    expect(material.components).toBe(6);
  });
  it('retains parametric clear arrays and rejects excessive counts, pitches and world extents', () => {
    const plate = resolveShapes([
      { kind: 'rectangle', centre: { x: 10, y: 10 }, width: 30, height: 30 },
    ]);
    const definition: DrawingDefinition = {
      id: 'holes',
      enabled: true,
      polarity: 'clear',
      primitive: { kind: 'circle', centre: { x: 0, y: 0 }, radius: 1 },
      array: rect,
    };
    const result = replayDrawings(plate, [definition]);
    expect(result.areaMm2).toBeCloseTo(900 - 6 * Math.PI, 8);
    expect(result.holes).toBe(6);
    expect(() => arrayTransforms({ ...rect, rows: 512 })).toThrow('512');
    expect(() => arrayTransforms({ ...rect, columnPitch: 0 })).toThrow('non-zero');
    expect(() => arrayGeometry(plate, { ...rect, columnPitch: 1_000_000 })).toThrow(
      'coordinate envelope',
    );
    expect(
      replayDrawings(resolveExposures([]), [{ ...definition, polarity: 'dark' }]).components,
    ).toBe(6);
  });
});
