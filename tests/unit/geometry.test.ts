import { readFileSync } from 'node:fs';
import { exportSvg } from '@gerber-studio/exporter-svg';
import {
  resolveExposures,
  resolveShapes,
  type Shape,
  scaledCoordinate,
  tessellate,
  unionBounds,
} from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

it('samples a very shallow circular boundary from the exact vertices', () => {
  const points = tessellate(
    {
      kind: 'path',
      depth: 0,
      vertices: [
        [0, 0, 2.5e-14],
        [10, 0, 0],
        [10, 1, 0],
        [0, 1, 0],
      ],
    },
    5e-14,
  );
  expect(points).toHaveLength(5);
  expect(points[0]).toEqual({ x: 0, y: 0 });
  expect(points[1]?.x).toBeCloseTo(5, 12);
  // Sagitta = half the chord times the bulge, even when the centre is distant.
  expect(Math.abs((points[1]?.y ?? Infinity) + 1.25e-13)).toBeLessThan(1e-14);
  expect(points[2]).toEqual({ x: 10, y: 0 });
});

it('unions large bounds collections and skips absent boxes', () => {
  const box = { min: { x: -2, y: -1 }, max: { x: 1, y: 3 } };
  expect(unionBounds([null])).toBeNull();
  expect(
    unionBounds([...Array(200000).fill(box), null, { min: { x: -3, y: 1 }, max: { x: 4, y: 2 } }]),
  ).toEqual({ min: { x: -3, y: -1 }, max: { x: 4, y: 3 } });
});

describe('M03 approved independent geometry', () => {
  it('retains the source full-circle radius without inventing microscopic holes', () => {
    for (const direction of ['G02', 'G03']) {
      const result = interpretGerber(
        `%FSLAX44Y44*%%MOMM*%%ADD10C,0.6000*%D10*G75*${direction}*X99090Y919910D02*X99090Y919910I-3000J0D01*M02*`,
      );
      expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      expect(result.geometry?.areaMm2).toBeCloseTo(Math.PI * 0.6 ** 2, 12);
      expect(result.geometry?.holes).toBe(0);
      expect(result.geometry?.components).toBe(1);
      expect(result.geometry?.contours).toHaveLength(1);
      expect(result.geometry?.contours[0]?.kind).toBe('circle');
      expect(result.geometry?.boundsMm?.min.x).toBeCloseTo(9.009, 12);
      expect(result.geometry?.boundsMm?.min.y).toBeCloseTo(91.391, 12);
      expect(result.geometry?.boundsMm?.max.x).toBeCloseTo(10.209, 12);
      expect(result.geometry?.boundsMm?.max.y).toBeCloseTo(92.591, 12);
    }
    const ring = interpretGerber(
      '%FSLAX44Y44*%%MOMM*%%ADD10C,0.6000*%D10*G75*G03*X99090Y919910D02*X99090Y919910I-3001J0D01*M02*',
    );
    expect(ring.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(ring.geometry?.holes).toBe(1);
    expect(ring.geometry?.areaMm2).toBeCloseTo(Math.PI * (0.6001 ** 2 - 0.0001 ** 2), 12);
  });
  it('ignores move-only pending contours without losing F013 material or holes', () => {
    const source = readFileSync('tests/fixtures/m03/f013.gbr', 'utf8');
    for (const moves of ['D02*', 'D02*\nX20000000Y20000000D02*\nD02*']) {
      const result = interpretGerber(source.replaceAll('G37*', `${moves}\nG37*`));
      expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      expect(result.geometry?.areaMm2).toBeCloseTo(64, 10);
      expect(result.geometry?.boundsMm).toEqual({ min: { x: 0, y: 0 }, max: { x: 10, y: 8 } });
      expect(result.geometry?.holes).toBe(2);
      expect(result.geometry?.components).toBe(1);
      expect(result.geometry?.contours).toHaveLength(3);
    }
  });
  it('still rejects empty regions and drawn degenerate contours', () => {
    const header = '%FSLAX36Y36*%%MOMM*%G01*G36*X0Y0D02*';
    for (const tail of ['D02*G37*', 'X0Y0D01*D02*G37*', 'X1000000Y0D01*X0Y0D01*D02*G37*']) {
      const result = interpretGerber(`${header}${tail}M02*`);
      expect(result.geometry).toBeNull();
      expect(result.diagnostics.some((d) => d.severity === 'error')).toBe(true);
    }
  });
  for (let i = 7; i <= 19; i++)
    it(`F${String(i).padStart(3, '0')} physical area, bounds and topology`, () => {
      const stem = `tests/fixtures/m03/f${String(i).padStart(3, '0')}`;
      const expected = JSON.parse(readFileSync(`${stem}.json`, 'utf8'));
      const result = interpretGerber(readFileSync(`${stem}.gbr`, 'utf8'));
      expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      const geometry = result.geometry;
      if (!geometry?.boundsMm) throw new Error('Missing geometry');
      expect(Math.abs(geometry.areaMm2 - expected.area_mm2)).toBeLessThan(
        expected.area_tolerance_mm2,
      );
      const b = geometry.boundsMm;
      [b.min.x, b.min.y, b.max.x, b.max.y].forEach((v, n) => {
        expect(Math.abs(v - expected.bounds_mm[n])).toBeLessThan(0.005001);
      });
      expect(geometry.holes).toBe(expected.holes);
      expect(geometry.components).toBe(expected.components);
      expect(geometry.contours).toHaveLength(expected.contours);
      expect(Object.isFrozen(geometry.contours[0])).toBe(true);
      expect(exportSvg(geometry)).toContain('fill-rule="evenodd"');
      expect(geometry.approximated).toBe(false);
      expect(geometry.areaMm2).toBeCloseTo(expected.area_mm2, 9);
    });
});
const rectangle = (x: number, y: number, w: number, h: number): Shape => ({
  kind: 'rectangle',
  centre: { x, y },
  width: w,
  height: h,
});
describe('bounded clipping and geometric invariants', () => {
  it('reports source-radius rounding on both current and coarse coordinate grids', () => {
    const source =
      '%FSLAX36Y36*%%MOMM*%%ADD10C,1*%D10*G75*G03*X4000000Y0D02*X0Y4000001I-4000000J0D01*M02*';
    const result = interpretGerber(source);
    expect(result.geometry).not.toBeNull();
    expect(result.diagnostics.some((d) => d.code === 'ARC_ROUNDING')).toBe(true);
    const coarse = interpretGerber(
      '%FSLAX30Y30*%%MOMM*%%ADD10C,1*%D10*G75*G03*X4Y0D02*X0Y5I-4J0D01*M02*',
    );
    expect(coarse.geometry?.components).toBe(1);
    expect(coarse.diagnostics.map(({ code }) => code)).toEqual(['LEGACY_FORMAT', 'ARC_ROUNDING']);
  });
  it('rejects degenerate contours and preserves separate corner-touching material interiors', () => {
    expect(() => resolveShapes([rectangle(0, 0, 0, 1)])).toThrow();
    const touching = resolveShapes([rectangle(0, 0, 2, 2), rectangle(2, 2, 2, 2)]);
    expect(touching.areaMm2).toBe(8);
    expect(touching.components).toBe(2);
    expect(touching.contours).toHaveLength(2);
    expect(() =>
      resolveShapes([
        {
          kind: 'region',
          contours: [
            [
              [0, 0, 0],
              [1, 0, 0],
              [2, 0, 0],
            ],
          ],
        },
      ]),
    ).toThrow(/Degenerate/);
  });
  it('rejects a zero-radius arc, an invalid quadrant and an arc with missing quadrant state', () => {
    const prefix = '%FSLAX36Y36*%%MOMM*%%ADD10C,1*%D10*X4000000Y0D02*';
    for (const tail of [
      'G75*G03X0Y5000000I0J0D01*',
      'G74*G02X0Y4000000I4000000J0D01*',
      'G03X0Y4000000I-4000000J0D01*',
    ]) {
      const r = interpretGerber(`${prefix}${tail}M02*`);
      expect(r.geometry).toBeNull();
      expect(r.diagnostics.some((d) => d.code === 'INVALID_ARC')).toBe(true);
    }
  });
  it('union area agrees with independent rectangle intersection formula and is idempotent', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -100, max: 100 }),
        fc.integer({ min: -100, max: 100 }),
        fc.integer({ min: 1, max: 30 }),
        fc.integer({ min: 1, max: 30 }),
        (x, y, w, h) => {
          const a = rectangle(0, 0, 20, 10),
            b = rectangle(x, y, w, h);
          const intersection =
            Math.max(0, Math.min(10, x + w / 2) - Math.max(-10, x - w / 2)) *
            Math.max(0, Math.min(5, y + h / 2) - Math.max(-5, y - h / 2));
          expect(resolveShapes([a, b]).areaMm2).toBeCloseTo(200 + w * h - intersection, 8);
          expect(resolveShapes([a, b, a, b]).areaMm2).toBeCloseTo(200 + w * h - intersection, 8);
        },
      ),
      { seed: 20261011, numRuns: 150 },
    );
  });
  it('clear subtracts in order, touching rectangles merge and edge cut opens a hole', () => {
    const a = rectangle(0, 0, 10, 10),
      b = rectangle(4, 0, 4, 4);
    const g = resolveExposures([
      { shape: a, polarity: 'dark' },
      { shape: b, polarity: 'clear' },
    ]);
    expect(g.holes).toBe(0);
    expect(g.areaMm2).toBe(88);
    expect(resolveShapes([rectangle(0, 0, 2, 2), rectangle(2, 0, 2, 2)]).contours).toHaveLength(1);
    expect(resolveExposures([{ shape: a, polarity: 'clear' }]).boundsMm).toBeNull();
  });
  it('quantisation is bounded and unsafe/non-finite coordinates fail explicitly', () => {
    for (const v of [NaN, Infinity, 3e9]) expect(() => scaledCoordinate(v)).toThrow();
    expect(Math.abs(scaledCoordinate(1.2345678) / 1e6 - 1.2345678)).toBeLessThanOrEqual(0.0000005);
    expect(() => resolveShapes([rectangle(3e9, 0, 1, 1)])).toThrow();
  });
  it('each tessellated circle chord has sagitta at most 0.00025 mm, independent of radius', () => {
    for (const r of [0.0005, 0.1, 1, 100, 10000]) {
      const points = tessellate({ kind: 'circle', centre: { x: 0, y: 0 }, radius: r, depth: 0 });
      for (const [i, p] of points.entries()) {
        const q = points[(i + 1) % points.length];
        if (!q) throw new Error();
        expect(r - Math.hypot((p.x + q.x) / 2, (p.y + q.y) / 2)).toBeLessThanOrEqual(0.000250001);
      }
    }
  });
  it('intersecting circular booleans mark approximation and preserve boundary error budget', () => {
    const g = resolveShapes([
      { kind: 'circle', centre: { x: 0, y: 0 }, radius: 2 },
      rectangle(2, 0, 2, 2),
    ]);
    expect(g.approximated).toBe(true);
    expect(g.holes).toBe(0);
    expect(g.areaMm2).toBeGreaterThan(4 * Math.PI);
    expect(g.areaMm2).toBeLessThan(4 * Math.PI + 4);
  });
});
