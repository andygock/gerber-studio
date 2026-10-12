import { readFileSync } from 'node:fs';
import {
  containsPoint,
  freezeGeometry,
  type GeometryDocument,
  itemContains,
  resolveExposures,
  SelectionIndex,
  selectionItems,
} from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';

describe('authoritative resolved contour parents', () => {
  it('F058 reference hole belongs to one outer even when its first vertex touches both', () => {
    const expected = JSON.parse(readFileSync('tests/fixtures/touching-holes/f058.json', 'utf8'));
    // Supply the known F058 parent array [null, 0, null] directly to isolate selection consumer behaviour; the approved Gerber cases below separately exercise ownership produced by the resolver.
    const reference: GeometryDocument = {
      shapes: [],
      contours: expected.boundaries.map(([vertices, depth]: [number[][], number]) => ({
        kind: 'path',
        vertices: vertices.map(([x, y]) => [x, y, 0]),
        depth,
      })),
      contourParents: [null, 0, null],
      boundsMm: null,
      areaMm2: 30.5,
      holes: 1,
      components: 2,
      toleranceMm: 0.000001,
      approximated: false,
    };
    const items = selectionItems(reference);
    expect(items.map((item) => item.geometry.areaMm2)).toEqual([14.5, 16]);
    expect(items.map((item) => item.geometry.holes)).toEqual([1, 0]);
    expect(items.map((item) => itemContains(item, { x: 3, y: 3 }))).toEqual([false, false]);
    expect(items.map((item) => itemContains(item, { x: 6, y: 6 }))).toEqual([false, true]);
    expect(items[0]?.geometry.contourParents).toEqual([null, 0]);
    expect(() => containsPoint({ ...reference, contourParents: [null] }, { x: 1, y: 1 })).toThrow(
      /parent topology/,
    );
    expect(() => selectionItems({ ...reference, contourParents: [null] })).toThrow(
      /parent topology/,
    );
    expect(() => selectionItems({ ...reference, contourParents: [null, 1, null] })).toThrow(
      /parent topology/,
    );
  });

  it('retains parents across independent interaction partitions and Worker-style transfer', () => {
    const source = readFileSync('tests/fixtures/point-contacts/f054.gbr', 'utf8');
    const ring = interpretGerber(source).geometry;
    if (!ring?.sourceOperations) throw new Error('Missing approved ring provenance');
    const geometry = resolveExposures([
      {
        shape: { kind: 'rectangle', centre: { x: -20, y: -20 }, width: 2, height: 2 },
        polarity: 'dark',
      },
      ...ring.sourceOperations.map(({ shape, polarity }) => ({ shape, polarity })),
    ]);
    expect(geometry.contourParents).toEqual([null, null, 1, null, 3]);
    const transferred = freezeGeometry(structuredClone(geometry));
    expect(Object.isFrozen(transferred.contourParents)).toBe(true);
    expect(selectionItems(transferred).map((item) => item.geometry.holes)).toEqual([0, 1, 1]);
    expect(selectionItems(transferred).reduce((sum, item) => sum + item.geometry.areaMm2, 0)).toBe(
      28,
    );
  });
});

describe('approved touching outer/hole geometry', () => {
  for (const n of [58, 59, 60, 61, 62]) {
    it(`F0${n} preserves physical geometry and selection ownership`, () => {
      const stem = `tests/fixtures/touching-holes/f0${n}`;
      const expected = JSON.parse(readFileSync(`${stem}.json`, 'utf8'));
      const result = interpretGerber(readFileSync(`${stem}.gbr`, 'utf8'));
      expect(result.diagnostics).toEqual([]);
      const geometry = result.geometry;
      if (!geometry?.boundsMm) throw new Error('Missing approved touching-hole geometry');
      expect(geometry.areaMm2).toBeCloseTo(expected.area_mm2, 9);
      expect(geometry.holes).toBe(expected.holes);
      expect(geometry.components).toBe(expected.components);
      expect(geometry.contours).toHaveLength(expected.contours);
      const { min, max } = geometry.boundsMm;
      [min.x, min.y, max.x, max.y].forEach((v, i) => {
        expect(v).toBeCloseTo(expected.bounds_mm[i], 9);
      });
      expect(geometry.approximated).toBe(false);
      const transferred = freezeGeometry(structuredClone(geometry));
      const items = selectionItems(transferred);
      expect(items.reduce((sum, item) => sum + item.geometry.areaMm2, 0)).toBeCloseTo(
        expected.area_mm2,
        9,
      );
      expect(items.reduce((sum, item) => sum + item.geometry.holes, 0)).toBe(expected.holes);
      const areas: Record<number, number[]> = {
        58: [14.5, 16],
        59: [14, 36],
        60: [32],
        61: [14],
        62: [564.515],
      };
      const actual = items.map((item) => item.geometry.areaMm2).sort((a, b) => a - b);
      actual.forEach((v, i) => {
        expect(v).toBeCloseTo(areas[n]?.[i] ?? 0, 9);
      });
      const probes: Record<number, [number, number, boolean][]> = {
        58: [
          [1, 1, true],
          [3, 3, false],
          [6, 6, true],
          [4, 4, true],
        ],
        59: [
          [0.5, 0.5, true],
          [1.5, 1.5, false],
          [3, 3, true],
          [5, 4, false],
          [6, 4, false],
        ],
        60: [
          [3, 3, true],
          [1, 3, false],
          [5, 3, false],
          [0, 3, false],
          [6, 3, false],
        ],
        61: [
          [182.789921, 107.9536, true],
          [184.789921, 108.9536, false],
          [185.789921, 108.9536, false],
        ],
        62: [
          [5, 5, true],
          [19.05, 12.7, false],
          [25.4, 12.7, false],
        ],
      };
      const index = new SelectionIndex(items);
      for (const [x, y, material] of probes[n] ?? []) {
        expect(containsPoint(transferred, { x, y })).toBe(material);
        expect(Boolean(index.hit({ x, y }))).toBe(material);
      }
      if (n === 58) {
        const holed = items.find((item) => item.geometry.holes === 1);
        expect(holed?.centre.x).toBeCloseTo(55 / 29, 12);
        expect(holed?.centre.y).toBeCloseTo(55 / 29, 12);
      }
    });
  }

  it('preserves exact circular holes tangent to a straight outer edge', () => {
    const geometry = resolveExposures([
      {
        shape: { kind: 'rectangle', centre: { x: 2, y: 2 }, width: 4, height: 4 },
        polarity: 'dark',
      },
      { shape: { kind: 'circle', centre: { x: 3, y: 2 }, radius: 1 }, polarity: 'clear' },
    ]);
    expect(geometry.areaMm2).toBeCloseTo(16 - Math.PI, 12);
    expect(geometry.contours.some((c) => c.kind === 'circle' && c.depth === 1)).toBe(true);
    const items = selectionItems(geometry);
    expect(items).toHaveLength(1);
    expect(itemContains(items[0] as (typeof items)[number], { x: 3, y: 2 })).toBe(false);
    expect(itemContains(items[0] as (typeof items)[number], { x: 4, y: 2 })).toBe(false);
  });
});
