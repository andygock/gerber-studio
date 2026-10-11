import { readFileSync } from 'node:fs';
import {
  type Contour,
  findPatternMatches,
  type GeometryDocument,
  selectionItems,
} from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';

function imported(id: string): GeometryDocument {
  const geometry = interpretGerber(
    readFileSync(`tests/fixtures/selection/${id}.gbr`, 'utf8'),
  ).geometry;
  if (!geometry) throw new Error('Reference import failed.');
  return geometry;
}

const document = (contours: Contour[], approximated = false): GeometryDocument => ({
  contours,
  shapes: [],
  boundsMm: null,
  areaMm2: 0,
  components: 0,
  holes: 0,
  approximated,
  toleranceMm: 0.005,
});
const facts = (id: string) =>
  JSON.parse(readFileSync(`tests/fixtures/selection/${id}.json`, 'utf8')) as {
    contours: Contour[];
    groups: { items: number[]; angle: number }[];
  };
describe('geometry-based arbitrary-angle patterns', () => {
  it('finds a feasible rigid translation when the least-squares mean exceeds the tolerance', () => {
    const contours: Contour[] = [-2, 0, 2, 27.9951, 30.0049, 32.0049].map((x) => ({
      kind: 'circle',
      depth: 0,
      centre: { x, y: 0 },
      radius: 0.3,
    }));
    // Translation (30,0) deviates by at most 4.9 µm, strictly inside the 5 µm tolerance.
    const result = findPatternMatches(
      selectionItems(document(contours)),
      ['item-0', 'item-1', 'item-2'],
      { toleranceMm: 0.005 },
    );
    expect(result.matches.map((m) => m.itemIds)).toEqual([['item-3', 'item-4', 'item-5']]);
  });
  it('verifies hole locations rather than accepting matching area and outer bounds', () => {
    const contours: Contour[] = [0, 4, 30, 34].flatMap((x, i) => [
      { kind: 'circle', depth: 0, centre: { x, y: 0 }, radius: 0.6 },
      { kind: 'circle', depth: 1, centre: { x: x + (i > 1 ? 0.02 : 0), y: 0 }, radius: 0.05 },
    ]);
    expect(
      findPatternMatches(selectionItems(document(contours)), ['item-0', 'item-2'], {
        toleranceMm: 0.005,
      }).matches,
    ).toEqual([]);
  });
  it('accepts equivalent circular geometry represented as exact bulged paths', () => {
    const contours: Contour[] = [0, 2].map((x) => ({
      kind: 'circle',
      depth: 0,
      centre: { x, y: 0 },
      radius: 0.3,
    }));
    for (const x of [30, 32])
      contours.push({
        kind: 'path',
        depth: 0,
        vertices: [
          [x + 0.3, 0, 1],
          [x - 0.3, 0, 1],
        ],
      });
    expect(
      findPatternMatches(selectionItems(document(contours)), ['item-0', 'item-1'], {
        toleranceMm: 0.005,
      }).matches.map((m) => m.itemIds),
    ).toEqual([['item-2', 'item-3']]);
  });
  it('checks physical dimension changes on both sides of the tolerance boundary', () => {
    for (const [difference, count] of [
      [0.004, 1],
      [0.006, 0],
    ]) {
      const contours: Contour[] = [0, 2, 30, 32].map((x, i) => ({
        kind: 'circle',
        depth: 0,
        centre: { x, y: 0 },
        radius: 0.3 + (i > 1 ? (difference ?? 0) : 0),
      }));
      expect(
        findPatternMatches(selectionItems(document(contours)), ['item-0', 'item-1'], {
          toleranceMm: 0.005,
        }).matches,
      ).toHaveLength(count ?? 0);
    }
  });
  it('uses boundary orientation refinement when centroid rounding tilts a long pad pair', () => {
    const rectangles: Contour[] = [
      [0, 0],
      [2, 0],
      [30, 0],
      [32, 0.004],
    ].map(([x = 0, y = 0]) => ({
      kind: 'path',
      depth: 0,
      vertices: [
        [x - 0.25, y - 5, 0],
        [x + 0.25, y - 5, 0],
        [x + 0.25, y + 5, 0],
        [x - 0.25, y + 5, 0],
      ],
    }));
    const result = findPatternMatches(selectionItems(document(rectangles)), ['item-0', 'item-1'], {
      toleranceMm: 0.005,
    });
    expect(result.matches.map((match) => match.itemIds)).toEqual([['item-2', 'item-3']]);
  });
  it('finds all independent F045 rotations and rejects the spacing distractor', () => {
    const expected = facts('f045'),
      items = selectionItems(imported('f045'));
    const source = ['item-0', 'item-2', 'item-3'];
    const result = findPatternMatches(items, source, { toleranceMm: 0.005 });
    expect(result.status).toBe('complete');
    expect(result.matches.map((m) => m.itemIds.join(',')).sort()).toEqual(
      expected.groups
        .slice(1)
        .map((g) =>
          g.items
            .map((n) => `item-${n}`)
            .sort()
            .join(','),
        )
        .sort(),
    );
    expect(result.uncertain).toBe(0);
    for (const match of result.matches) expect(match.residualMm).toBeLessThan(0.005);
  });
  it('matches every independently defined F046 geometry family, including compound pieces', () => {
    const expected = JSON.parse(readFileSync('tests/fixtures/selection/f046.json', 'utf8')) as {
      contours: Contour[];
      groups: { start: number; end: number }[][];
    };
    const items = selectionItems(imported('f046'));
    for (const pair of expected.groups) {
      const [source, target] = pair;
      if (!source || !target) throw new Error();
      const select = items.filter(
        (item) => Number(item.id.slice(5)) >= source.start && Number(item.id.slice(5)) < source.end,
      );
      const expectedIds = items
        .filter(
          (item) =>
            Number(item.id.slice(5)) >= target.start && Number(item.id.slice(5)) < target.end,
        )
        .map((item) => item.id)
        .sort()
        .join(',');
      const result = findPatternMatches(
        items,
        select.map((item) => item.id),
        { toleranceMm: 0.005 },
      );
      expect(result.status).toBe('complete');
      expect(result.matches.some((match) => match.itemIds.join(',') === expectedIds)).toBe(true);
    }
  });
  it('deduplicates symmetric assignments while retaining occurrences sharing items', () => {
    const items = selectionItems(
      document(
        [0, 2, 4, 6].map((x) => ({ kind: 'circle', depth: 0, centre: { x, y: 0 }, radius: 0.3 })),
      ),
    );
    const result = findPatternMatches(items, ['item-0', 'item-1'], { toleranceMm: 0.005 });
    expect(result.matches.map((m) => m.itemIds)).toEqual([
      ['item-1', 'item-2'],
      ['item-2', 'item-3'],
    ]);
    expect(result.matches.every((m) => m.ambiguous)).toBe(true);
  });
  it('does not accept different holes, size, scale or reflection merely from descriptors', () => {
    const original = facts('f045');
    const mirrored = original.contours
      .slice(0, 4)
      .map(
        (c): Contour =>
          c.kind === 'circle'
            ? { ...c, centre: { x: 30 - c.centre.x, y: c.centre.y } }
            : { ...c, vertices: c.vertices.map(([x, y, bulge]) => [30 - x, y, -bulge]) },
      );
    const items = selectionItems(document([...original.contours.slice(0, 4), ...mirrored]));
    expect(
      findPatternMatches(items, ['item-0', 'item-2', 'item-3'], { toleranceMm: 0.005 }).matches,
    ).toEqual([]);
  });
  it('reports numerical uncertainty and bounded/cancelled searches honestly', () => {
    const items = selectionItems(document(facts('f045').contours, true));
    const options = { toleranceMm: 0.005 };
    expect(
      findPatternMatches(items, ['item-0', 'item-2', 'item-3'], options).uncertain,
    ).toBeGreaterThan(0);
    expect(findPatternMatches(items, ['item-0', 'item-2'], { ...options, maxWork: 1 }).status).toBe(
      'incomplete',
    );
    expect(() => findPatternMatches(items, ['old'], options)).toThrow(/earlier/);
    expect(() => findPatternMatches(items, ['item-0'], options)).toThrow(/two/);
    expect(() => findPatternMatches(items, ['item-0', 'item-2'], { toleranceMm: NaN })).toThrow(
      /tolerance/,
    );
  });
});
