import { resolveExposures } from '@gerber-studio/geometry';
import type { DrawingDefinition } from '@gerber-studio/shared';
import { describe, expect, it } from 'vitest';
import { drawingGeometry, freezeDrawings, replayDrawings } from '../../apps/web/artwork/drawing';
import {
  emptyArtworkHistory,
  recordArtworkEdit,
  replayArtworkEdit,
} from '../../apps/web/artwork/history';
import { newArtworkLayer } from '../../apps/web/artwork/layers';
import { worldFrame } from '../../apps/web/viewer/coordinates';
import {
  constrainDrawingPoint,
  drawingDimension,
  drawingLengthPoint,
  drawingPoint,
  finishPolyline,
} from '../../apps/web/viewer/drawing-input';

// The drawing expectations were calculated independently of the production implementation.
const line: DrawingDefinition = {
  id: 'line',
  enabled: true,
  polarity: 'dark',
  primitive: {
    kind: 'line',
    points: [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
    ],
    width: 1,
    closed: false,
  },
};
describe('physical precision drawing', () => {
  it('admits small translated regions without cancellation and rejects generated out-of-range bounds', () => {
    const primitive = {
      kind: 'rectangle' as const,
      origin: { x: 900000, y: 900000 },
      width: 0.001,
      height: 0.001,
      angle: 0,
    };
    expect(drawingGeometry({ ...line, primitive }).areaMm2).toBeCloseTo(0.000001, 10);
    expect(() =>
      drawingGeometry({
        ...line,
        primitive: { kind: 'circle', centre: { x: 1_000_000, y: 0 }, radius: 1 },
      }),
    ).toThrow('coordinate envelope');
  });
  it('rejects aggregate array work before replay and cyclic definition extensions before freezing', () => {
    const definition: DrawingDefinition = {
      id: 'large',
      enabled: true,
      polarity: 'dark',
      primitive: { kind: 'polygon', centre: { x: 0, y: 0 }, radius: 2, sides: 256, angle: 0 },
      array: { kind: 'polar', count: 512, centre: { x: 0, y: 0 }, sweep: 360, rotateItems: true },
    };
    expect(() =>
      replayDrawings(
        resolveExposures([]),
        Array.from({ length: 31 }, (_, i) => ({ ...definition, id: `array-${i}` })),
      ),
    ).toThrow('vertex budget');
    const cyclic = { ...line, extension: {} as Record<string, unknown> };
    cyclic.extension.self = cyclic.extension;
    expect(() => freezeDrawings([cyclic])).toThrow('structural limits');
  });
  it('retains definition identity through enable-only undo and redo', () => {
    const definitions = freezeDrawings([line]),
      base = resolveExposures([]),
      geometry = replayDrawings(base, definitions);
    const before = {
      ...newArtworkLayer('draw', 'Drawing', geometry),
      drawingBase: base,
      drawings: definitions,
    };
    const changed = { ...before, drawings: freezeDrawings([{ ...line, enabled: false }]) };
    const history = recordArtworkEdit(
      emptyArtworkHistory,
      'Disable shape',
      [before],
      [changed],
      'draw',
      'draw',
    );
    const undo = replayArtworkEdit(history, [changed], 'undo');
    expect(undo?.layers[0]?.drawings?.[0]?.enabled).toBe(true);
    if (!undo) throw new Error('Missing undo.');
    expect(
      replayArtworkEdit(undo.history, undo.layers, 'redo')?.layers[0]?.drawings?.[0]?.enabled,
    ).toBe(false);
  });
  it('projects Ortho in rotated UCS, preserves polar distance and accepts exact dimensions', () => {
    const frame = { origin: { x: 10, y: 20 }, angle: 90 };
    const p = constrainDrawingPoint({ x: 8, y: 25 }, { x: 10, y: 20 }, frame, true, 45);
    expect(p.x).toBeCloseTo(10, 10);
    expect(p.y).toBeCloseTo(25, 10);
    const polar = constrainDrawingPoint({ x: 4, y: 3 }, { x: 0, y: 0 }, worldFrame, false, 45);
    expect(polar.x).toBeCloseTo(5 / Math.sqrt(2), 10);
    expect(polar.y).toBeCloseTo(5 / Math.sqrt(2), 10);
    const input = {
      kind: 'rectangle' as const,
      points: [{ x: 1, y: 2 }],
      width: 1,
      sides: 6,
      frame,
    };
    expect(drawingDimension(input, '8,6')).toMatchObject({
      kind: 'rectangle',
      origin: { x: 1, y: 2 },
      width: 8,
      height: 6,
      angle: 90,
    });
    expect(
      drawingDimension({ ...input, kind: 'circle', dimensionMode: 'diameter' }, '4'),
    ).toMatchObject({ radius: 2 });
    expect(drawingLengthPoint({ ...input, kind: 'line' }, '10', { x: 4, y: 6 })).toEqual({
      x: 7,
      y: 10,
    });
    expect(() => drawingDimension(input, '8,0')).toThrow('positive');
  });
  it('builds regular polygons from circumradius with independent area and vertex orientation', () => {
    const input = {
      kind: 'polygon' as const,
      points: [{ x: 0, y: 0 }],
      sides: 4,
      width: 1,
      frame: worldFrame,
    };
    const primitive = drawingDimension(input, '2');
    const g = drawingGeometry({ ...line, primitive });
    expect(g.areaMm2).toBeCloseTo(8, 8);
    expect(g.components).toBe(1);
    expect(g.boundsMm?.min.x).toBeCloseTo(-2, 8);
    expect(drawingPoint(input, { x: 0, y: 2 }).primitive).toMatchObject({
      angle: 90,
      sides: 4,
      radius: 2,
    });
    expect(() =>
      drawingGeometry({
        ...line,
        primitive: { kind: 'polygon', centre: { x: 0, y: 0 }, radius: 2, sides: 2, angle: 0 },
      }),
    ).toThrow('3–256');
  });
  it('retains analytic circles and subtracts them as holes in operation order', () => {
    const circle = {
      ...line,
      id: 'circle',
      primitive: { kind: 'circle' as const, centre: { x: 0, y: 0 }, radius: 2 },
    };
    expect(drawingGeometry(circle).areaMm2).toBeCloseTo(4 * Math.PI, 10);
    expect(drawingGeometry(circle).contours[0]?.kind).toBe('circle');
    const base = drawingGeometry({
      ...line,
      primitive: { kind: 'rectangle', origin: { x: -4, y: -3 }, width: 8, height: 6, angle: 0 },
    });
    const result = replayDrawings(base, [
      { ...circle, polarity: 'clear', primitive: { ...circle.primitive, radius: 1 } },
    ]);
    expect(result.areaMm2).toBeCloseTo(48 - Math.PI, 8);
    expect(result.holes).toBe(1);
    const input = {
      kind: 'circle' as const,
      points: [{ x: 0, y: 0 }],
      width: 1,
      sides: 6,
      frame: worldFrame,
    };
    expect(drawingDimension(input, '2')).toEqual(circle.primitive);
    expect(() => drawingDimension(input, '0')).toThrow('positive');
  });
  it('keeps rectangle dimensions in UCS while resolving rotated world bounds', () => {
    const primitive = {
      kind: 'rectangle' as const,
      origin: { x: 0, y: 0 },
      width: 8,
      height: 6,
      angle: 90,
    };
    const g = drawingGeometry({ ...line, primitive });
    expect(g.areaMm2).toBeCloseTo(48, 8);
    expect(g.boundsMm?.min.x).toBeCloseTo(-6, 8);
    expect(g.boundsMm?.max.y).toBeCloseTo(8, 8);
    const entered = drawingPoint(
      {
        kind: 'rectangle',
        points: [{ x: 0, y: 0 }],
        width: 1,
        sides: 6,
        frame: { origin: { x: 0, y: 0 }, angle: 90 },
      },
      { x: -6, y: 8 },
    ).primitive;
    expect(entered?.kind).toBe('rectangle');
    if (entered?.kind === 'rectangle') {
      expect(entered.width).toBeCloseTo(8, 10);
      expect(entered.height).toBeCloseTo(6, 10);
      expect(entered.angle).toBe(90);
    }
  });
  it('resolves round-ended strokes with independent area/bounds and unions repeated segments', () => {
    const g = drawingGeometry(line);
    expect(g.areaMm2).toBeCloseTo(4 + Math.PI / 4, 8);
    expect(g.boundsMm).toEqual({ min: { x: -0.5, y: -0.5 }, max: { x: 4.5, y: 0.5 } });
    expect(g.holes).toBe(0);
    expect(
      replayDrawings(resolveExposures([]), [line, { ...line, id: 'duplicate' }]).areaMm2,
    ).toBeCloseTo(g.areaMm2, 4);
  });
  it('supports open polyline completion and rejects self-crossing closed boundaries', () => {
    const input = {
      kind: 'polyline' as const,
      points: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
      ],
      width: 1,
      sides: 6,
      frame: worldFrame,
    };
    expect(finishPolyline(input, false).kind).toBe('polyline');
    expect(() => finishPolyline(input, true)).toThrow('three');
    expect(
      drawingPoint({ ...input, kind: 'line', points: [{ x: 0, y: 0 }] }, { x: 4, y: 0 }).primitive,
    ).toEqual(line.primitive);
    expect(() =>
      drawingGeometry({
        ...line,
        primitive: {
          kind: 'polyline',
          points: [
            { x: 0, y: 0 },
            { x: 4, y: 4 },
            { x: 0, y: 4 },
            { x: 4, y: 0 },
          ],
          closed: true,
          width: 1,
        },
      }),
    ).toThrow('cross');
    expect(() =>
      drawingGeometry({
        ...line,
        primitive: {
          kind: 'line',
          points: [
            { x: 0, y: 0 },
            { x: 0, y: 0 },
          ],
          width: 1,
          closed: false,
        },
      }),
    ).toThrow('distinct');
  });
});
