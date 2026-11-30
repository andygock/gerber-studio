import { type Contour, type GeometryDocument, selectionItems } from '@gerber-studio/geometry';
import { describe, expect, it } from 'vitest';
import { MatchingIndex } from '../../packages/geometry/src/matching-index.js';

const itemsAt = (points: readonly (readonly [number, number])[]) =>
  selectionItems({
    // Different radii deliberately make centroid order differ from bounds order.
    contours: points.map(
      ([x, y], i): Contour => ({
        kind: 'circle',
        depth: 0,
        centre: { x, y },
        radius: 0.1 + (i % 5) * 0.01,
      }),
    ),
    shapes: [],
    boundsMm: null,
    areaMm2: 0,
    components: 0,
    holes: 0,
    approximated: false,
    toleranceMm: 0.005,
  } satisfies GeometryDocument);

describe('matching centroid index', () => {
  it('agrees with exhaustive radius queries, including ties and negative coordinates', () => {
    const items = itemsAt(Array.from({ length: 200 }, (_, i) => [(i % 17) - 8, (i % 13) - 6]));
    const index = new MatchingIndex(items);
    const ordered = [...items].sort((a, b) => a.bounds.min.x - b.bounds.min.x);
    // Direct Euclidean arithmetic supplies truth independently of index traversal.
    for (const x of [-8, -2.5, 0, 8, 50])
      for (const y of [-6, 0, 3.5, 6])
        for (const radius of [0, 0.5, 1, 5, 100]) {
          expect(index.near({ x, y }, radius, () => {})).toEqual(
            ordered.filter((item) => Math.hypot(item.centre.x - x, item.centre.y - y) <= radius),
          );
        }
  });

  it('includes exact box boundaries and excludes overlapping material with an outside centroid', () => {
    const items = itemsAt([
      [-1, -1],
      [1, 1],
      [1.05, 0],
      [0, 0],
    ]);
    expect(
      new MatchingIndex(items).query({ min: { x: -1, y: -1 }, max: { x: 1, y: 1 } }, () => {}),
    ).toEqual([items[0], items[3], items[1]]);
  });

  it.each(['row', 'column'] as const)(
    'prunes distant %s entries and charges scanning to the work budget',
    (axis) => {
      const items = itemsAt(
        Array.from({ length: 1000 }, (_, i) => (axis === 'row' ? [i * 2, 0] : [0, i * 2])),
      );
      const index = new MatchingIndex(items);
      let work = 0;
      const point = axis === 'row' ? { x: 1000, y: 0 } : { x: 0, y: 1000 };
      expect(
        index.near(point, 2, () => {
          work++;
        }),
      ).toHaveLength(3);
      expect(work).toBe(3);
      expect(() =>
        index.near(point, 2, () => {
          throw new Error('Cancelled');
        }),
      ).toThrow('Cancelled');
    },
  );
});
