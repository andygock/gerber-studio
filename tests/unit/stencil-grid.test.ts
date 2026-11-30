import { readFileSync } from 'node:fs';
import { containsPoint, resolveExposures, selectionItems } from '@gerber-studio/geometry';
import { expect, it } from 'vitest';
import {
  advancedGrid,
  defaultGrid,
  fitAdvancedGrid,
  gridLengths,
  gridMeasures,
} from '../../apps/web/artwork/stencil-grid';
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
  expect(() =>
    advancedGrid(
      input,
      { ...defaultGrid, coverageReference: 'copper', coveragePercent: 40 },
      Infinity,
    ),
  ).toThrow('paired');
  expect(() => advancedGrid(input, { ...defaultGrid, coveragePercent: 99 })).toThrow('exceeds');
  expect(() => advancedGrid(input, { ...defaultGrid, radiusMm: 2 })).toThrow('radius');
});
it('adds physical and proportional web and margin terms before measuring actual coverage', () => {
  // STENCIL-MIXED-UNITS.md independently establishes six cells totalling 48 mm².
  const output = advancedGrid(input, {
    ...defaultGrid,
    dimensionUnits: 'percent',
    webXmm: 5,
    webYmm: 5,
    marginXmm: 5,
    marginYmm: 2.5,
    radiusMm: 0,
    mixedUnits: { webXmm: 0.4, webYmm: 0.6, marginXmm: 0.4, marginYmm: 0.3 },
  });
  expect(output.components).toBe(6);
  expect(output.areaMm2).toBeCloseTo(48, 5);
  expect(gridMeasures(output).minimumGapMm).toBeCloseTo(1, 5);
  expect(() => advancedGrid(input, { ...defaultGrid, mixedUnits: { webXmm: -10 } })).toThrow(
    'Invalid grid',
  );
});

// These rounded-cell targets were established in STENCIL-ADVANCED-COVERAGE-SOLVE.md.
it.each([
  ['webXmm', 0.8, 53.70849555921539],
  ['webYmm', 1, 55.14849555921539],
  ['marginXmm', 1.4, 53.70849555921539],
  ['marginYmm', 0.8, 53.3084955592154],
  ['radiusMm', 0.3, 58.41646003293849],
] as const)('solves %s and holds the other grid dimensions fixed', (key, length, area) => {
  const fitted = fitAdvancedGrid(input, {
    ...defaultGrid,
    coveragePercent: (100 * area) / 96,
    coverageSolve: key,
  });
  expect(Math.abs(fitted.geometry.areaMm2 - area)).toBeLessThan(0.000096);
  expect(fitted.geometry.components).toBe(6);
  expect(fitted.dimensions[key]).toBeCloseTo(length, 4);
  for (const fixed of gridLengths.filter((field) => field !== key))
    expect(fitted.dimensions[fixed]).toBe(defaultGrid[fixed]);
});

it('fits the clipped area and honours the copper denominator when solving a web', () => {
  const holed = resolveExposures([
    {
      polarity: 'dark',
      shape: { kind: 'rectangle', width: 12, height: 8, centre: { x: 0, y: 0 } },
    },
    {
      polarity: 'clear',
      shape: { kind: 'rectangle', width: 0.2, height: 0.2, centre: { x: -4, y: -2 } },
    },
  ]);
  const area = 53.66849555921539;
  const fitted = fitAdvancedGrid(
    holed,
    {
      ...defaultGrid,
      coverageReference: 'copper',
      coveragePercent: (100 * area) / 120,
      coverageSolve: 'webXmm',
    },
    120,
  );
  expect(Math.abs(fitted.geometry.areaMm2 - area)).toBeLessThan(0.00012);
  expect(fitted.geometry.holes).toBe(1);
  expect(fitted.dimensions.webXmm).toBeCloseTo(0.8, 4);
  expect(() =>
    advancedGrid(input, {
      ...defaultGrid,
      columns: 1,
      coveragePercent: 50,
      coverageSolve: 'webXmm',
    }),
  ).toThrow('at least two columns');
  expect(() =>
    advancedGrid(input, {
      ...defaultGrid,
      coveragePercent: 99,
      coverageSolve: 'radiusMm',
    }),
  ).toThrow('other grid dimensions fixed');
});

it('reports fitted margins, webs and radius after uniform coverage shrinking', () => {
  const fitted = fitAdvancedGrid(input, {
    ...defaultGrid,
    coveragePercent: ((truth.areaMm2 * 0.64) / 96) * 100,
  });
  expect(fitted.dimensions.marginXmm).toBeCloseTo(98 / 75, 5);
  expect(fitted.dimensions.marginYmm).toBeCloseTo(0.82, 5);
  expect(fitted.dimensions.webXmm).toBeCloseTo(76 / 75, 5);
  expect(fitted.dimensions.webYmm).toBeCloseTo(1.24, 5);
  expect(fitted.dimensions.radiusMm).toBeCloseTo(0.08, 5);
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
