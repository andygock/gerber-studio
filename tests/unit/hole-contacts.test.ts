import { readFileSync } from 'node:fs';
import {
  containsPoint,
  freezeGeometry,
  itemContains,
  resolveExposures,
  SelectionIndex,
  selectionItems,
} from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';

const load = (n: number) =>
  interpretGerber(readFileSync(`tests/fixtures/hole-contacts/f0${n}.gbr`, 'utf8'));

describe('independently approved hole contacts', () => {
  for (const n of [63, 64, 65, 66, 67, 68]) {
    it(`F0${n} preserves holes, owners, area and hit testing through Worker-style transfer`, () => {
      const expected = JSON.parse(readFileSync(`tests/fixtures/hole-contacts/f0${n}.json`, 'utf8'));
      const result = load(n);
      expect(result.diagnostics).toEqual([]);
      if (!result.geometry?.boundsMm) throw new Error('Missing approved hole-contact geometry');
      const geometry = freezeGeometry(structuredClone(result.geometry));
      expect(geometry.areaMm2).toBeCloseTo(expected.area_mm2, 9);
      expect(geometry.holes).toBe(expected.holes);
      expect(geometry.components).toBe(expected.components);
      expect(geometry.contours).toHaveLength(expected.contours);
      expect(geometry.approximated).toBe(false);
      const { min, max } = result.geometry.boundsMm;
      [min.x, min.y, max.x, max.y].forEach((v, i) => {
        expect(v).toBeCloseTo(expected.bounds_mm[i], 9);
      });
      const items = selectionItems(geometry);
      expect(items).toHaveLength(expected.components);
      expect(items.reduce((sum, item) => sum + item.geometry.holes, 0)).toBe(expected.holes);
      expect(items.reduce((sum, item) => sum + item.geometry.areaMm2, 0)).toBeCloseTo(
        expected.area_mm2,
        9,
      );
      const areas: Record<number, number[]> = {
        63: [28],
        64: [28, 36],
        65: [14.5, 14.5],
        66: [28],
        67: [31],
        68: [593.5472],
      };
      items
        .map((item) => item.geometry.areaMm2)
        .sort((a, b) => a - b)
        .forEach((v, i) => {
          expect(v).toBeCloseTo(areas[n]?.[i] ?? 0, 9);
        });
      const probes: Record<number, [number, number, boolean][]> = {
        63: [
          [0.5, 0.5, true],
          [2, 2, false],
          [4, 4, false],
          [3, 3, false],
        ],
        64: [
          [0.5, 0.5, true],
          [1.5, 1.5, false],
          [2.5, 2.5, true],
          [4, 4, false],
          [6, 6, false],
          [5, 5, false],
        ],
        65: [
          [1, 1, true],
          [3, 3, false],
          [7, 7, true],
          [5, 5, false],
          [4, 4, false],
        ],
        66: [
          [179.5, 142.099987, true],
          [181, 143.599987, false],
          [183, 145.599987, false],
          [182, 144.599987, false],
        ],
        67: [
          [0.5, 0.5, true],
          [2, 2.5, false],
          [4, 4, false],
          [4.5, 2.8, false],
          [3, 3, false],
        ],
        68: [
          [1, 1, true],
          [7.62, 7.62, false],
          [12.7, 12.7, false],
          [10.16, 10.16, false],
        ],
      };
      const index = new SelectionIndex(items);
      for (const [x, y, material] of probes[n] ?? []) {
        expect(containsPoint(geometry, { x, y })).toBe(material);
        expect(items.some((item) => itemContains(item, { x, y }))).toBe(material);
        expect(Boolean(index.hit({ x, y }))).toBe(material);
      }
      expect(Object.isFrozen(geometry.contourParents)).toBe(true);
    });
  }

  it('resolves later finite-width clear bridges before classifying hole contacts', () => {
    const geometry = load(63).geometry;
    if (!geometry?.sourceOperations) throw new Error('Missing approved provenance');
    const bridged = resolveExposures([
      ...geometry.sourceOperations.map(({ shape, polarity }) => ({ shape, polarity })),
      {
        shape: { kind: 'rectangle', centre: { x: 3, y: 3 }, width: 1, height: 1 },
        polarity: 'clear',
      },
    ]);
    expect(bridged.areaMm2).toBe(27.5);
    expect(bridged.holes).toBe(1);
    expect(selectionItems(bridged)[0]?.geometry.holes).toBe(1);
  });

  it('keeps unrelated ancestor contact failures explicit with physical diagnostics', () => {
    expect(() =>
      resolveExposures([
        {
          shape: { kind: 'rectangle', centre: { x: 4, y: 4 }, width: 8, height: 8 },
          polarity: 'dark',
        },
        {
          shape: { kind: 'rectangle', centre: { x: 4, y: 4 }, width: 6, height: 6 },
          polarity: 'clear',
        },
        {
          shape: {
            kind: 'region',
            contours: [
              [
                [1, 4, 0],
                [2, 3, 0],
                [2, 5, 0],
              ],
            ],
          },
          polarity: 'dark',
        },
      ]),
    ).toThrow(/point tangency at \(1, 4\).*depth 1.*depth 2.*clipping grid 0\.000001 mm/);
  });
});
