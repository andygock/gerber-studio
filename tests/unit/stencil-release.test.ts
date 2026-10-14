import { resolveExposures } from '@gerber-studio/geometry';
import { describe, expect, it } from 'vitest';
import { analyseStencilRelease } from '../../apps/web/artwork/stencil-release';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

const settings = { thicknessMm: 0.1, minimumAreaRatio: 0.66 };
const rect = (size: number) => ({
  kind: 'rectangle' as const,
  centre: { x: 0, y: 0 },
  width: size,
  height: size,
});

// Independent A/(P*t):2×2 square A4/P8 and radius1 circle Aπ/P2π both give5 at0.1mm foil.
describe('stencil release analysis', () => {
  it('matches square/circle wall area, ratio and nominal volume', () => {
    const square = resolveExposures([{ polarity: 'dark', shape: rect(2) }]);
    const circle = resolveExposures([
      { polarity: 'dark', shape: { kind: 'circle', centre: { x: 0, y: 0 }, radius: 1 } },
    ]);
    expect(analyseStencilRelease(square, settings).rows[0]).toMatchObject({
      areaMm2: 4,
      perimeterMm: 8,
      wallAreaMm2: 0.8,
      volumeMm3: 0.4,
      areaRatio: 5,
      status: 'within limit',
    });
    const row = analyseStencilRelease(circle, settings).rows[0];
    expect(row?.areaRatio).toBeCloseTo(5, 10);
    expect(row?.volumeMm3).toBeCloseTo(0.1 * Math.PI, 10);
    expect(row?.ratioRange?.[0]).toBeLessThan(5);
    expect(row?.ratioRange?.[1]).toBeGreaterThan(5);
    expect(
      executeReplacementJob({ kind: 'stencilRelease', geometry: square, settings }),
    ).toMatchObject({ totalVolumeMm3: 0.4 });
  });
  it('counts owned hole walls and shows inverse thickness ratio', () => {
    const ring = resolveExposures([
      { polarity: 'dark', shape: rect(4) },
      { polarity: 'clear', shape: rect(2) },
    ]);
    const row = analyseStencilRelease(ring, settings).rows[0];
    expect(row?.areaMm2).toBe(12);
    expect(row?.perimeterMm).toBe(24);
    expect(row?.areaRatio).toBeCloseTo(5, 10);
    expect(
      analyseStencilRelease(ring, { ...settings, thicknessMm: 0.2 }).rows[0]?.areaRatio,
    ).toBeCloseTo(2.5, 10);
    expect(
      analyseStencilRelease(ring, { ...settings, thicknessMm: 0.2 }).totalVolumeMm3,
    ).toBeCloseTo(2.4, 10);
  });
  it('integrates exact arc walls using arc length rather than chord length', () => {
    const half = resolveExposures([
      {
        polarity: 'dark',
        shape: {
          kind: 'region',
          contours: [
            [
              [0, 0, 1],
              [4, 0, 0],
            ],
          ],
        },
      },
    ]);
    const row = analyseStencilRelease(half, settings).rows[0];
    expect(row?.areaMm2).toBeCloseTo(2 * Math.PI, 10);
    expect(row?.perimeterMm).toBeCloseTo(2 * Math.PI + 4, 10);
    expect(row?.areaRatio).toBeCloseTo((2 * Math.PI) / ((2 * Math.PI + 4) * 0.1), 10);
  });
  it('flags below-limit and uncertainty and never verifies approximate perimeter', () => {
    const square = resolveExposures([{ polarity: 'dark', shape: rect(2) }]);
    expect(
      analyseStencilRelease(square, { ...settings, minimumAreaRatio: 6 }).rows[0]?.status,
    ).toBe('below limit');
    expect(
      analyseStencilRelease(square, { ...settings, minimumAreaRatio: 5 }).rows[0]?.status,
    ).toBe('uncertain');
    const approximate = analyseStencilRelease({ ...square, approximated: true }, settings).rows[0];
    expect(approximate?.status).toBe('unverified');
    expect(approximate?.ratioRange).toBeNull();
  });
  it('rejects invalid thickness/limits and empty material', () => {
    const square = resolveExposures([{ polarity: 'dark', shape: rect(2) }]);
    for (const thicknessMm of [0, -1, Number.NaN, Infinity, 11])
      expect(() => analyseStencilRelease(square, { ...settings, thicknessMm })).toThrow();
    expect(() => analyseStencilRelease(square, { ...settings, minimumAreaRatio: -1 })).toThrow();
    expect(() => analyseStencilRelease(resolveExposures([]), settings)).toThrow();
  });
});
