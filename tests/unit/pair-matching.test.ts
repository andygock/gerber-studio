import {
  type Contour,
  findPatternMatches,
  type GeometryDocument,
  selectionItems,
} from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';
import {
  defaultPairFilters,
  disjointPairs,
  filterPairs,
  matchingPairs,
  pairAlternatives,
  pairMembership,
  proposePairs,
  suppliedPairComponents,
} from '../../apps/web/viewer/pair-matching';

const geometryAt = (points: readonly (readonly [number, number])[]): GeometryDocument => ({
  contours: points.map(
    ([x, y]): Contour => ({ kind: 'circle', depth: 0, centre: { x, y }, radius: 0.2 }),
  ),
  shapes: [],
  boundsMm: null,
  areaMm2: 0,
  components: 0,
  holes: 0,
  approximated: false,
  toleranceMm: 0.005,
});
const chain = () => {
  const items = selectionItems(
    geometryAt([
      [0, 0],
      [2, 0],
      [4, 0],
      [6, 0],
      [8, 0],
      [10, 0],
    ]),
  );
  const result = findPatternMatches(items, ['item-0', 'item-1'], { toleranceMm: 0.005 });
  return { items, result, pairs: matchingPairs(result, ['item-0', 'item-1']) };
};

describe('overlapping pair review', () => {
  it('keeps all geometric alternatives and proposes disjoint neighbours with the original fixed', () => {
    const { pairs, result } = chain();
    // Six equally spaced pads give exactly five neighbour pairs. Keeping AB
    // permits CD and EF; the cross-component alternatives BC and DE remain valid.
    expect(result.matches.map((match) => match.itemIds)).toEqual([
      ['item-1', 'item-2'],
      ['item-2', 'item-3'],
      ['item-3', 'item-4'],
      ['item-4', 'item-5'],
    ]);
    expect(proposePairs(pairs, [-1])).toEqual([-1, 3, 1]);
    const middle = pairs[2];
    if (!middle) throw new Error('Missing middle pair');
    expect(pairAlternatives(middle, pairMembership(pairs))).toEqual([0, 2]);
    expect(pairs).toHaveLength(5);
  });

  it('replaces only conflicting accepted pairs and preserves unrelated manual choices', () => {
    const { pairs } = chain();
    expect(disjointPairs(pairs, [0, -1, 1, 3])).toEqual([0, 3]);
    expect(proposePairs(pairs, [0, 3]).slice(0, 2)).toEqual([0, 3]);
    expect(disjointPairs(pairs, [0, 0, 3, 999])).toEqual([0, 3]);
  });

  it('does not turn single-aperture or larger-pattern results into inferred pairs', () => {
    const { result } = chain();
    expect(matchingPairs(result, ['item-0'])).toEqual([]);
    expect(matchingPairs(result, ['item-0', 'item-1', 'item-2'])).toEqual([]);
    expect(matchingPairs(null, ['item-0', 'item-1'])).toEqual([]);
  });

  it('uses complete pad bounds and rejects invalid region inputs', () => {
    const { pairs, items } = chain();
    const filters = {
      ...defaultPairFilters,
      region: true,
      minX: '-0.2',
      minY: '-0.2',
      maxX: '2.2',
      maxY: '0.2',
    };
    expect(filterPairs(pairs, items, filters).eligible.map((pair) => pair.key)).toEqual([-1]);
    expect(filterPairs(pairs, items, { ...filters, maxX: '2' }).eligible).toEqual([]);
    expect(filterPairs(pairs, items, { ...filters, minX: '' }).error).toMatch(/finite region/);
    expect(filterPairs(pairs, items, { ...filters, minX: '10' }).error).toMatch(/minimum/);
  });

  it('filters undirected pair angles without confusing symmetric 180-degree correspondence', () => {
    const items = selectionItems(
      geometryAt([
        [0, 0],
        [2, 0],
        [20, 0],
        [18, 0],
        [30, 0],
        [30, 2],
      ]),
    );
    const pairs = [
      { key: -1, ids: ['item-0', 'item-1'] as const, residual: 0 },
      { key: 0, ids: ['item-2', 'item-3'] as const, residual: 0 },
      { key: 1, ids: ['item-4', 'item-5'] as const, residual: 0 },
    ];
    const parallel = filterPairs(pairs, items, { ...defaultPairFilters, angle: 'parallel' });
    expect(parallel.eligible.map((pair) => pair.key)).toEqual([-1, 0]);
    expect(
      filterPairs(pairs, items, { ...defaultPairFilters, angle: 'perpendicular' }).eligible.map(
        (pair) => pair.key,
      ),
    ).toEqual([1]);
    expect(
      filterPairs(pairs, items, {
        ...defaultPairFilters,
        angle: 'custom',
        degrees: '270',
      }).eligible.map((pair) => pair.key),
    ).toEqual([1]);
    expect(
      filterPairs(pairs, items, { ...defaultPairFilters, angle: 'custom', degrees: '' }).error,
    ).toMatch(/finite angle/);
  });

  it('requires both members to have the same explicit component and rejects missing attribution', () => {
    const { pairs, items } = chain();
    const filters = { ...defaultPairFilters, sameComponent: true };
    const components = new Map([
      ['item-0', 'R1'],
      ['item-1', 'R1'],
      ['item-2', 'R2'],
      ['item-3', 'R2'],
    ]);
    expect(filterPairs(pairs, items, filters, components).eligible.map((pair) => pair.key)).toEqual(
      [-1, 1],
    );
    expect(filterPairs(pairs, items, filters).error).toMatch(/No unambiguous/);
  });
});

describe('explicit component provenance for resolved pairs', () => {
  const imported = (commands: string) => {
    const geometry = interpretGerber(
      `%FSLAX66Y66*%\n%MOMM*%\n%ADD10C,1*%\nD10*\n${commands}\nM02*`,
    ).geometry;
    if (!geometry) throw new Error('Missing reference geometry');
    return geometry;
  };
  it('associates only exact unchanged flash contours with supplied .C identifiers', () => {
    const geometry = imported('%TO.C,R1*%\nX0Y0D03*\nX2000000Y0D03*\n%TO.C,R2*%\nX4000000Y0D03*');
    expect([...suppliedPairComponents(geometry, selectionItems(geometry)).values()]).toEqual([
      'R1',
      'R1',
      'R2',
    ]);
  });
  it('leaves merged material and conflicting coincident component sources unattributed', () => {
    const geometry = imported(
      '%TO.C,R1*%\nX0Y0D03*\n%TO.C,R2*%\nX0Y0D03*\nX4000000Y0D03*\nX4500000Y0D03*',
    );
    expect(suppliedPairComponents(geometry, selectionItems(geometry)).size).toBe(0);
  });
  it('refuses attribution when a coincident non-flash operand also contributes the same outline', () => {
    const geometry = imported('%TO.C,R1*%\nX0Y0D03*');
    const source = geometry.sourceOperations?.[0];
    if (!source) throw new Error('Missing source operation');
    const { flash: _flash, ...metadata } = source.metadata;
    const ambiguous = { ...geometry, sourceOperations: [source, { ...source, metadata }] };
    expect(suppliedPairComponents(ambiguous, selectionItems(ambiguous)).size).toBe(0);
  });
});
