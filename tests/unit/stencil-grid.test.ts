import { readFileSync } from 'node:fs';
import { containsPoint, resolveExposures, selectionItems } from '@gerber-studio/geometry';
import { expect, it } from 'vitest';
import { advancedGrid, defaultGrid, gridMeasures } from '../../apps/web/artwork/stencil-grid';
import {
  makeStencilOperation,
  type StencilModification,
  stencilOperands,
} from '../../apps/web/artwork/stencil-modifications';

const truth = JSON.parse(readFileSync('tests/fixtures/stencil-grid/manifest.json', 'utf8'));
const input = resolveExposures([
  { polarity: 'dark', shape: { kind: 'rectangle', width: 12, height: 8, centre: { x: 0, y: 0 } } },
]);
it('matches independent exact rounded-grid area/perimeter/bounds with asymmetric webs and margins', () => {
  const output = advancedGrid(input, defaultGrid),
    items = selectionItems(output);
  expect(output.components).toBe(6);
  expect(output.approximated).toBe(false);
  expect(output.areaMm2).toBeCloseTo(truth.areaMm2, 8);
  expect(items.reduce((p, i) => p + i.perimeter, 0)).toBeCloseTo(truth.perimeterMm, 8);
  expect(output.boundsMm?.min.x).toBeCloseTo(-5, 9);
  expect(output.boundsMm?.min.y).toBeCloseTo(-3.5, 9);
  expect(output.boundsMm?.max.x).toBeCloseTo(5, 9);
  expect(output.boundsMm?.max.y).toBeCloseTo(3.5, 9);
  expect(gridMeasures(output).minimumGapMm).toBeCloseTo(0.4, 8);
});
it('solves actual coverage with explicit original/copper denominators and refuses impossible targets', () => {
  expect(advancedGrid(input, { ...defaultGrid, coveragePercent: 50 }).areaMm2).toBeCloseTo(48, 3);
  expect(
    advancedGrid(input, { ...defaultGrid, coverageReference: 'copper', coveragePercent: 40 }, 120)
      .areaMm2,
  ).toBeCloseTo(48, 3);
  expect(() =>
    advancedGrid(input, { ...defaultGrid, coverageReference: 'copper', coveragePercent: 40 }),
  ).toThrow('paired');
  expect(() => advancedGrid(input, { ...defaultGrid, coveragePercent: 99 })).toThrow('exceeds');
  expect(() => advancedGrid(input, { ...defaultGrid, radiusMm: 2 })).toThrow('radius');
});
it('clips rotated cells to actual ring material rather than its bounds', () => {
  const ring = resolveExposures([
    {
      polarity: 'dark',
      shape: { kind: 'rectangle', width: 12, height: 8, centre: { x: 0, y: 0 } },
    },
    { polarity: 'clear', shape: { kind: 'circle', radius: 1, centre: { x: 0, y: 0 } } },
  ]);
  const output = advancedGrid(ring, { ...defaultGrid, rotationDegrees: 37, radiusMm: 0 });
  expect(containsPoint(output, { x: 0, y: 0 })).toBe(false);
  expect(output.areaMm2).toBeLessThan(ring.areaMm2);
  expect(containsPoint(output, { x: 6.1, y: 0 })).toBe(false);
});
it('embeds reviewed copper references and bounds aggregate grid resources', () => {
  const recipe: StencilModification = {
    version: 1,
    mode: 'resolved',
    targets: selectionItems(input).map((i) => i.id),
    flashesOnly: false,
    edit: { ...defaultGrid, coverageReference: 'copper', coveragePercent: 40 },
    copper: [
      {
        target: selectionItems(input)[0]?.id ?? '',
        layerId: 'copper',
        layerName: 'Copper',
        itemId: 'pad',
        alignmentReviewed: true,
        geometry: resolveExposures([
          {
            polarity: 'dark',
            shape: { kind: 'rectangle', width: 12, height: 10, centre: { x: 0, y: 0 } },
          },
        ]),
      },
    ],
  };
  const op = makeStencilOperation(input, recipe, 'Grid', 'grid');
  expect(op.inserted.areaMm2).toBeCloseTo(48, 3);
  expect(JSON.parse(op.recipe).stencil.copper[0].geometry.areaMm2).toBe(120);
  expect(() =>
    makeStencilOperation(input, { ...recipe, copper: [] }, 'Missing', 'missing'),
  ).toThrow('Pair each');
});

// Reference derivations and the conservative pruning proof precede implementation in M16.
it('measures sparse arrays within budget and reuses immutable geometry measurements', () => {
  const array = resolveExposures(
    Array.from({ length: 300 }, (_, i) => ({
      polarity: 'dark' as const,
      shape: { kind: 'rectangle' as const, width: 1, height: 1, centre: { x: i * 10, y: 0 } },
    })),
  );
  const result = gridMeasures(array);
  expect(result).toEqual({ windows: 300, minimumSpanMm: 1, minimumGapMm: 9, complete: true });
  expect(gridMeasures(array)).toBe(result);
  expect(Object.isFrozen(result)).toBe(true);
  expect(gridMeasures(structuredClone(array))).not.toBe(result);
});
it('keeps diagonal and nested overlapping-box boundaries in the exact gap search', () => {
  const diagonal = resolveExposures(
    [
      { x: 0, y: 0 },
      { x: 5, y: 6 },
    ].map((centre) => ({
      polarity: 'dark' as const,
      shape: { kind: 'rectangle' as const, width: 2, height: 2, centre },
    })),
  );
  expect(gridMeasures(diagonal).minimumGapMm).toBeCloseTo(5, 9);
  const nested = resolveExposures(
    [10, 8, 1].map((radius, i) => ({
      polarity: i === 1 ? ('clear' as const) : ('dark' as const),
      shape: { kind: 'circle' as const, centre: { x: 0, y: 0 }, radius },
    })),
  );
  expect(gridMeasures(nested).minimumGapMm).toBeCloseTo(7, 9);
});

it('does not let non-finite coverage alias a cached null-coverage recipe', () => {
  const recipe: StencilModification = {
    version: 1,
    mode: 'resolved',
    targets: selectionItems(input).map((i) => i.id),
    flashesOnly: false,
    edit: defaultGrid,
  };
  stencilOperands(input, recipe);
  expect(() =>
    stencilOperands(input, { ...recipe, edit: { ...defaultGrid, coveragePercent: NaN } }),
  ).toThrow();
  expect(() =>
    stencilOperands(input, { ...recipe, edit: { ...defaultGrid, coveragePercent: Infinity } }),
  ).toThrow();
});
