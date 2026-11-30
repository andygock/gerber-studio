import { readFileSync } from 'node:fs';
import {
  type Contour,
  findPatternMatches,
  type GeometryDocument,
  selectionItems,
} from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';

// The fixture Gerber is interpreted to build the same resolved items the search receives, while expected F045/F046 occurrence groups live in separate independently authored fixture JSON and the matching plan.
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
  // For concentric circles the maximum boundary distance is exactly the radius change, so these 0.004 mm and 0.006 mm offsets straddle the 0.005 mm geometric tolerance directly.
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
    expect(() => findPatternMatches(items, [], options)).toThrow(/one/);
    expect(() => findPatternMatches(items, ['item-0', 'item-2'], { toleranceMm: NaN })).toThrow(
      /tolerance/,
    );
  });
});

describe('single resolved aperture matching', () => {
  it('rebuilds boundary data when mutable input changes between searches', () => {
    const vertices: [number, number, number][] = [
      [19, -1, 0],
      [21, -1, 0],
      [21, 1, 0],
      [19, 1, 0],
    ];
    const geometry = document([
      {
        kind: 'path',
        depth: 0,
        vertices: [
          [-1, -1, 0],
          [1, -1, 0],
          [1, 1, 0],
          [-1, 1, 0],
        ],
      },
      { kind: 'path', depth: 0, vertices },
    ]);
    const search = () =>
      findPatternMatches(selectionItems(geometry), ['item-0'], { toleranceMm: 0.005 });
    expect(search().matches).toHaveLength(1);
    // A 2 × 2 square becomes a 2 × 1 rectangle; neither rotation nor translation
    // can restore congruence. The same vertices array must not reuse old edges.
    vertices[2] = [21, 0, 0];
    vertices[3] = [19, 0, 0];
    expect(search().matches).toHaveLength(0);
  });
  it.each(['item-0', 'item-2', 'item-3'])(
    'finds the seven independent F045 copies of %s, including rotated copies',
    (id) => {
      const items = selectionItems(imported('f045'));
      const result = findPatternMatches(items, [id], { toleranceMm: 0.005 });
      expect(result.status).toBe('complete');
      expect(result.matches).toHaveLength(7);
      expect(
        result.matches.every((match) => match.itemIds.length === 1 && match.itemIds[0] !== id),
      ).toBe(true);
      if (id !== 'item-3') expect(result.matches.every((match) => match.ambiguous)).toBe(true);
      else expect(result.matches.every((match) => !match.ambiguous)).toBe(true);
    },
  );
  it('matches individual independently rotated F046 curve, hole and compound-piece families', () => {
    const expected = JSON.parse(readFileSync('tests/fixtures/selection/f046.json', 'utf8')) as {
      groups: { start: number; end: number }[][];
    };
    const items = selectionItems(imported('f046'));
    for (const pair of expected.groups) {
      const a = pair[0],
        b = pair[1];
      if (!a || !b) throw new Error('Missing group.');
      const source = items.find((item) => Number(item.id.slice(5)) === a.start);
      const target = items.find((item) => Number(item.id.slice(5)) === b.start);
      if (!source || !target) throw new Error('Missing material item.');
      const result = findPatternMatches(items, [source.id], { toleranceMm: 0.005 });
      expect(result.status).toBe('complete');
      expect(result.matches.some((match) => match.itemIds[0] === target.id)).toBe(true);
    }
  });
  it('derives orientation from offset circular holes rather than assuming zero rotation', () => {
    const angle = (37.5 * Math.PI) / 180;
    const contours: Contour[] = [
      { kind: 'circle', depth: 0, centre: { x: 0, y: 0 }, radius: 2 },
      { kind: 'circle', depth: 1, centre: { x: 0.8, y: 0 }, radius: 0.3 },
      { kind: 'circle', depth: 0, centre: { x: 30, y: 0 }, radius: 2 },
      {
        kind: 'circle',
        depth: 1,
        centre: { x: 30 + 0.8 * Math.cos(angle), y: 0.8 * Math.sin(angle) },
        radius: 0.3,
      },
    ];
    const result = findPatternMatches(selectionItems(document(contours)), ['item-0'], {
      toleranceMm: 0.005,
    });
    expect(result.matches[0]?.itemIds).toEqual(['item-2']);
    expect(result.matches[0]?.transform.angle).toBeCloseTo(angle, 10);
    expect(result.matches[0]?.ambiguous).toBe(false);
  });
  it('checks hole arrangement and rejects a chiral reflection', () => {
    const rectangle: Contour = {
      kind: 'path',
      depth: 0,
      vertices: [
        [-4, -3, 0],
        [4, -3, 0],
        [4, 3, 0],
        [-4, 3, 0],
      ],
    };
    const holes: Contour[] = [
      { kind: 'circle', depth: 1, centre: { x: 1, y: 1 }, radius: 0.2 },
      { kind: 'circle', depth: 1, centre: { x: -1, y: -0.5 }, radius: 0.35 },
    ];
    const originals = [rectangle, ...holes];
    const mirrored = originals.map(
      (c): Contour =>
        c.kind === 'circle'
          ? { ...c, centre: { x: 20 - c.centre.x, y: c.centre.y } }
          : { ...c, vertices: c.vertices.map(([x, y, b]) => [20 - x, y, -b]) },
    );
    expect(
      findPatternMatches(selectionItems(document([...originals, ...mirrored])), ['item-0'], {
        toleranceMm: 0.005,
      }).matches,
    ).toEqual([]);
  });
  it('retains tolerance, uncertainty, resource limits and cancellation for one-item searches', () => {
    const contours: Contour[] = [1, 1.004, 1.006].map((radius, index) => ({
      kind: 'circle',
      depth: 0,
      centre: { x: index * 10, y: 0 },
      radius,
    }));
    const items = selectionItems(document(contours));
    expect(
      findPatternMatches(items, ['item-0'], { toleranceMm: 0.005 }).matches.map((m) => m.itemIds),
    ).toEqual([['item-1']]);
    expect(
      findPatternMatches(selectionItems(document(contours, true)), ['item-0'], {
        toleranceMm: 0.005,
      }).uncertain,
    ).toBeGreaterThan(0);
    expect(findPatternMatches(items, ['item-0'], { toleranceMm: 0.005, maxWork: 1 }).status).toBe(
      'incomplete',
    );
    expect(
      findPatternMatches(items, ['item-0'], { toleranceMm: 0.005, cancelled: () => true }).reason,
    ).toBe('Cancelled');
  });
});
