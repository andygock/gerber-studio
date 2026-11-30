import { readFileSync } from 'node:fs';
import { resolveExposures, selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';
import {
  makeStencilOperation,
  stencilCoverage,
  stencilOperands,
} from '../../apps/web/artwork/stencil-modifications';
import { editAperture, type ShapeEdit } from '../../apps/web/artwork/stencil-shapes';

const truth = JSON.parse(
  readFileSync('tests/fixtures/stencil-modifications/manifest.json', 'utf8'),
);
const rectangle = resolveExposures([
  { polarity: 'dark', shape: { kind: 'rectangle', centre: { x: 0, y: 0 }, width: 4, height: 2 } },
]);
const defaults: ShapeEdit = {
  kind: 'shape',
  shape: 'rounded',
  widthMm: 4,
  heightMm: 2,
  radiusMm: 0.25,
  rotationDegrees: 0,
  anchor: 'centre',
  offset: { x: 0, y: 0 },
};
it('resolves mixed target sizing, directional parameters and placement against their respective spans', () => {
  const input = resolveExposures([
    {
      polarity: 'dark',
      shape: { kind: 'rectangle', centre: { x: 0, y: 0 }, width: 12, height: 8 },
    },
  ]);
  const target = editAperture(input, {
    kind: 'target',
    widthMm: 0.2,
    heightMm: 0,
    mixedUnits: { width: 90, height: 75 },
  });
  expect(target.areaMm2).toBeCloseTo(66, 8);
  const output = editAperture(input, {
    ...defaults,
    shape: 'u',
    dimensionUnits: 'percent',
    widthMm: 75,
    heightMm: 50,
    radiusMm: 0,
    depth: 20,
    mouth: 40,
    parameterUnits: 'percent',
    splitGapMm: 0,
    flipX: false,
    directionConfirmed: true,
    offset: { x: 0.3, y: 0.5 },
    mixedUnits: { width: 1, height: 1, depth: 0.5, mouth: 0.5, offsetX: 10, offsetY: -12.5 },
  });
  expect(output.areaMm2).toBeCloseTo(43.75, 8);
  expect(output.boundsMm).toEqual({ min: { x: -3.5, y: -3 }, max: { x: 6.5, y: 2 } });
});

it('retains exact rounded corners and obround/circle dimensions against independent arc mathematics', () => {
  const rounded = editAperture(rectangle, defaults),
    item = selectionItems(rounded)[0];
  expect(rounded.areaMm2).toBeCloseTo(truth.cases.rounded.areaMm2, 9);
  expect(item?.perimeter).toBeCloseTo(truth.cases.rounded.perimeterMm, 9);
  expect(rounded.approximated).toBe(false);
  expect(editAperture(rectangle, { ...defaults, shape: 'obround' }).areaMm2).toBeCloseTo(
    4 + Math.PI,
    9,
  );
  expect(
    editAperture(rectangle, { ...defaults, shape: 'circle', widthMm: 2, heightMm: 2 }).areaMm2,
  ).toBeCloseTo(Math.PI, 9);
  expect(() => editAperture(rectangle, { ...defaults, shape: 'circle' })).toThrow('agree');
  expect(() => editAperture(rectangle, { ...defaults, radiusMm: 1 })).toThrow('radius');
});

it('reduces relative, mixed and fixed sizing before generating the replacement', () => {
  const reductionFirstPercent = 36;
  const relative = editAperture(rectangle, {
    ...defaults,
    shape: 'rectangle',
    dimensionUnits: 'percent',
    widthMm: 75,
    heightMm: 50,
    reductionFirstPercent,
  });
  expect(relative.areaMm2).toBeCloseTo(1.92, 10);
  const mixed = editAperture(rectangle, {
    ...defaults,
    shape: 'rectangle',
    dimensionUnits: 'percent',
    widthMm: 75,
    heightMm: 100,
    mixedUnits: { width: 0.5 },
    reductionFirstPercent,
  });
  expect(mixed.boundsMm?.max.x).toBeCloseTo(1.4, 10);
  expect(mixed.areaMm2).toBeCloseTo(4.48, 10);
  const circle = editAperture(rectangle, {
    ...defaults,
    shape: 'circle',
    widthMm: 2,
    heightMm: 2,
    offset: { x: 0.3, y: 0 },
    reductionFirstPercent,
  });
  expect(circle.contours[0]).toMatchObject({
    kind: 'circle',
    centre: { x: 0.3, y: 0 },
    radius: 0.8,
  });
  expect(circle.areaMm2).toBeCloseTo(0.64 * Math.PI, 10);
  const home = editAperture(rectangle, {
    ...defaults,
    shape: 'home',
    radiusMm: 0,
    depth: 1,
    mouth: 1,
    parameterUnits: 'mm',
    directionConfirmed: true,
    flipX: false,
    splitGapMm: 0,
    reductionFirstPercent,
  });
  expect(home.areaMm2).toBeCloseTo(4.8, 10);
  expect(() => editAperture(rectangle, { ...defaults, reductionFirstPercent: 100 })).toThrow(
    'Reduction first must be from 0% to below 100%',
  );
});
// Exact spans from docs/reference-fixtures/STENCIL-SHAPE-TARGET-COVERAGE.md.
it.each([
  ['proportional', 2 * Math.SQRT2, Math.SQRT2],
  ['keepWidth', 4, 1],
  ['keepHeight', 2, 2],
] as const)('fits rectangular coverage with %s sizing', (adjust, width, height) => {
  const output = editAperture(rectangle, {
    ...defaults,
    shape: 'rectangle',
    reductionFirstPercent: 36,
    shapeCoverage: { percent: 50, adjust },
  });
  expect(output.areaMm2).toBeCloseTo(4, 10);
  expect(output.boundsMm?.max.x).toBeCloseTo(width / 2, 10);
  expect(output.boundsMm?.max.y).toBeCloseTo(height / 2, 10);
});

it('generates both obround branches and keeps the rounded corner radius fixed', () => {
  for (const [area, height] of [
    [1 + Math.PI / 4, 1],
    [2 + Math.PI, 3],
  ] as const) {
    const output = editAperture(rectangle, {
      ...defaults,
      shape: 'obround',
      widthMm: 2,
      shapeCoverage: { percent: (100 * area) / 8, adjust: 'keepWidth' },
    });
    expect(output.areaMm2).toBeCloseTo(area, 10);
    expect(output.boundsMm?.max.x).toBeCloseTo(1, 10);
    expect(output.boundsMm?.max.y).toBeCloseTo(height / 2, 10);
  }
  const rounded = editAperture(rectangle, {
    ...defaults,
    shapeCoverage: { percent: 50, adjust: 'keepWidth' },
  });
  expect(rounded.areaMm2).toBeCloseTo(4, 10);
  expect(rounded.boundsMm?.max.y).toBeCloseTo((4 + (4 - Math.PI) / 16) / 8, 10);
  expect(() =>
    editAperture(rectangle, {
      ...defaults,
      shapeCoverage: { percent: 5, adjust: 'keepWidth' },
    }),
  ).toThrow('corner radius fixed');
});

it('fits a circle about its placement anchor without scaling the placement offset', () => {
  const output = editAperture(rectangle, {
    ...defaults,
    shape: 'circle',
    widthMm: 2,
    heightMm: 2,
    offset: { x: 0.3, y: -0.2 },
    shapeCoverage: { percent: 50, adjust: 'proportional' },
  });
  expect(output.areaMm2).toBeCloseTo(4, 10);
  expect(output.contours[0]).toMatchObject({ kind: 'circle', centre: { x: 0.3, y: -0.2 } });
  expect(output.boundsMm?.max.x).toBeCloseTo(0.3 + 2 / Math.sqrt(Math.PI), 10);
});

it('fits each source flash against its own opening area and reports combined coverage', () => {
  const base = interpretGerber(
    '%FSLAX26Y26*%\n%MOMM*%\n%ADD10R,4X2*%\n%ADD11R,2X2*%\nD10*\nX0Y0D03*\nD11*\nX6000000Y0D03*\nM02*',
  ).geometry;
  if (!base) throw new Error('Missing source');
  const recipe = {
    version: 1,
    mode: 'flashes',
    targets: ['0', '1'],
    flashesOnly: false,
    edit: {
      ...defaults,
      shape: 'rectangle',
      dimensionUnits: 'percent',
      widthMm: 100,
      heightMm: 100,
      shapeCoverage: { percent: 50, adjust: 'keepWidth' },
    },
  } as const;
  const rows = stencilOperands(base, recipe);
  expect(rows.map((row) => row.output.areaMm2)).toEqual([4, 2]);
  expect(rows.map((row) => row.shapeDimensions)).toEqual([
    { widthMm: 4, heightMm: 1 },
    { widthMm: 2, heightMm: 1 },
  ]);
  expect(stencilCoverage(recipe, rows).originalPercent).toBe(50);
});

it('uses local axes and inherits reflection, rotation and scale exactly once', () => {
  const base = interpretGerber(
    '%FSLAX26Y26*%\n%MOMM*%\n%ADD10R,4X2*%\n%LMX*%\n%LR90*%\n%LS2*%\nD10*\nX10000000Y20000000D03*\nM02*',
  ).geometry;
  if (!base) throw new Error('Missing source');
  const recipe = {
    version: 1 as const,
    mode: 'flashes' as const,
    targets: ['0'],
    flashesOnly: false,
    frame: { axes: 'local' as const, angleDegrees: 0 },
    edit: { kind: 'target' as const, widthMm: 2, heightMm: 1 },
  };
  const output = stencilOperands(base, recipe)[0]?.output;
  expect(output?.areaMm2).toBeCloseTo(8, 8);
  expect(output?.boundsMm?.min.x).toBeCloseTo(9, 8);
  expect(output?.boundsMm?.max.x).toBeCloseTo(11, 8);
  expect(output?.boundsMm?.min.y).toBeCloseTo(18, 8);
  expect(output?.boundsMm?.max.y).toBeCloseTo(22, 8);
  const offset = stencilOperands(base, {
    ...recipe,
    edit: { kind: 'offset', distanceMm: -0.25 },
  })[0]?.output;
  expect(offset?.areaMm2).toBeCloseTo(7.5 * 3.5, 8);
});
it('keeps target dimensions/holes and explicit custom origin, with optional fit', () => {
  expect(editAperture(rectangle, { kind: 'target', widthMm: 2, heightMm: 1 }).areaMm2).toBe(2);
  const ring = resolveExposures([
    { polarity: 'dark', shape: { kind: 'rectangle', width: 4, height: 2, centre: { x: 5, y: 3 } } },
    { polarity: 'clear', shape: { kind: 'circle', radius: 0.25, centre: { x: 5, y: 3 } } },
  ]);
  const custom = editAperture(rectangle, {
    ...defaults,
    shape: 'library',
    pattern: ring,
    patternAnchor: { x: 5, y: 3 },
    fit: false,
    anchor: 'origin',
  });
  expect(custom.holes).toBe(1);
  expect(custom.boundsMm).toEqual(rectangle.boundsMm);
  const reduced = editAperture(rectangle, {
    ...defaults,
    shape: 'library',
    pattern: ring,
    patternAnchor: { x: 4, y: 2 },
    fit: false,
    anchor: 'origin',
    reductionFirstPercent: 36,
  });
  expect(reduced.holes).toBe(1);
  expect(reduced.areaMm2).toBeCloseTo(5.12 - 0.04 * Math.PI, 10);
  const hole = reduced.contours.find((contour) => contour.kind === 'circle' && contour.depth === 1);
  if (hole?.kind !== 'circle') throw new Error('Missing scaled circular hole');
  expect(hole.radius).toBeCloseTo(0.2, 10);
  expect(hole.centre.x).toBeCloseTo(0.8, 10);
  expect(hole.centre.y).toBeCloseTo(0.8, 10);
  const op = makeStencilOperation(
    rectangle,
    {
      version: 1,
      mode: 'resolved',
      targets: selectionItems(rectangle).map((i) => i.id),
      flashesOnly: false,
      edit: {
        ...defaults,
        shape: 'library',
        pattern: ring,
        patternAnchor: { x: 5, y: 3 },
        fit: false,
      },
    },
    'Custom',
    'custom',
  );
  expect(JSON.parse(op.recipe).stencil.edit.pattern.holes).toBe(1);
});
it('resizes inch-derived targets in physical mm without a second unit conversion', () => {
  const base = interpretGerber(
    '%FSLAX26Y26*%\n%MOIN*%\n%ADD10R,0.4X0.2*%\nD10*\nX0Y0D03*\nM02*',
  ).geometry;
  if (!base) throw new Error('Missing source');
  const output = stencilOperands(base, {
    version: 1,
    mode: 'flashes',
    targets: ['0'],
    flashesOnly: false,
    frame: { axes: 'local', angleDegrees: 0 },
    edit: { kind: 'target', widthMm: 4, heightMm: 2 },
  })[0]?.output;
  expect(output?.areaMm2).toBeCloseTo(8, 8);
});

const roundTruth = JSON.parse(
  readFileSync('tests/fixtures/stencil-modifications/rounding.json', 'utf8'),
);
it.each(['home', 'crown', 'v', 'u'] as const)(
  'validates %s shape, exact fillets and split against independent references',
  (shape) => {
    const edit: ShapeEdit = {
      ...defaults,
      shape,
      radiusMm: 0,
      depth: 1,
      mouth: 1,
      parameterUnits: 'mm',
      splitGapMm: 0,
      flipX: false,
      directionConfirmed: true,
    };
    const original = editAperture(rectangle, edit);
    expect(original.areaMm2).toBeCloseTo(truth.cases[shape].areaMm2, 8);
    expect(selectionItems(original)[0]?.perimeter).toBeCloseTo(truth.cases[shape].perimeterMm, 8);
    const rounded = editAperture(rectangle, { ...edit, radiusMm: 0.1 });
    expect(rounded.approximated).toBe(false);
    expect(rounded.areaMm2).toBeCloseTo(roundTruth.cases[shape].areaMm2, 8);
    expect(selectionItems(rounded)[0]?.perimeter).toBeCloseTo(
      roundTruth.cases[shape].perimeterMm,
      8,
    );
    const split = editAperture(rectangle, { ...edit, splitGapMm: 0.2 });
    expect(split.components).toBe(2);
    expect(split.areaMm2).toBeCloseTo(truth.cases[shape].splitAreaMm2, 8);
    expect(selectionItems(split).reduce((p, i) => p + i.perimeter, 0)).toBeCloseTo(
      truth.cases[shape].splitPerimeterMm,
      8,
    );
    const turned = editAperture(rectangle, { ...edit, rotationDegrees: 37, flipX: true });
    expect(turned.areaMm2).toBeCloseTo(original.areaMm2, 8);
    expect(() => editAperture(rectangle, { ...edit, directionConfirmed: false })).toThrow('Review');
    expect(() => editAperture(rectangle, { ...edit, radiusMm: 1 })).toThrow('radius');
    expect(() => editAperture(rectangle, { ...edit, depth: 4 })).toThrow('fit');
  },
);

// Independent rectangle algebra: home removes two triangles, each 1 × 0.5 / 2.
// Uniform doubling multiplies area by four; no production output supplies these expectations.
it('scales percentage shapes and window webs independently with each original opening', () => {
  const home: ShapeEdit = {
    ...defaults,
    shape: 'home',
    dimensionUnits: 'percent',
    widthMm: 100,
    heightMm: 100,
    radiusMm: 0,
    depth: 25,
    mouth: 50,
    parameterUnits: 'percent',
    splitGapMm: 0,
    flipX: false,
    directionConfirmed: true,
  };
  const larger = resolveExposures([
    {
      polarity: 'dark',
      shape: {
        kind: 'rectangle',
        width: 8,
        height: 4,
        centre: { x: 10, y: 20 },
      },
    },
  ]);
  expect(editAperture(rectangle, home).areaMm2).toBeCloseTo(7.5, 9);
  expect(editAperture(larger, home).areaMm2).toBeCloseTo(30, 9);
  const grid = {
    kind: 'grid' as const,
    dimensionUnits: 'percent' as const,
    rows: 2,
    columns: 3,
    webXmm: 5,
    webYmm: 5,
    marginXmm: 0,
    marginYmm: 0,
    radiusMm: 0,
    rotationDegrees: 0,
    coveragePercent: null,
    coverageReference: 'original' as const,
  };
  // Total retained width is 90%, height 95%: 8 × .9 × .95 = 6.84 mm².
  expect(editAperture(rectangle, grid).areaMm2).toBeCloseTo(6.84, 7);
  expect(editAperture(larger, grid).areaMm2).toBeCloseTo(27.36, 7);
});
