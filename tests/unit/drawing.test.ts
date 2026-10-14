import { resolveExposures } from '@gerber-studio/geometry';
import type { DrawingDefinition } from '@gerber-studio/shared';
import { describe, expect, it } from 'vitest';
import { drawingGeometry, replayDrawings } from '../../apps/web/artwork/drawing';
import { worldFrame } from '../../apps/web/viewer/coordinates';
import { drawingPoint, finishPolyline } from '../../apps/web/viewer/drawing-input';

// Mathematical truth predates production implementation in docs/milestones/M15.md.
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
