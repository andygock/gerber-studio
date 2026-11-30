import { resolveExposures, selectionItems } from '@gerber-studio/geometry';
import { expect, it } from 'vitest';
import {
  analyseModification,
  defaultProfileSnapshot,
  regularWidth,
  stencilMetrics,
} from '../../apps/web/artwork/stencil-analysis';
import {
  makeStencilOperation,
  type StencilModification,
} from '../../apps/web/artwork/stencil-modifications';

const rect = (w: number, h: number) => ({
  kind: 'rectangle' as const,
  centre: { x: 0, y: 0 },
  width: w,
  height: h,
});
const square = resolveExposures([{ polarity: 'dark', shape: rect(2, 2) }]);
it('matches independent square/circle/owned-hole area ratio and nominal volume', () => {
  const circle = resolveExposures([
      { polarity: 'dark', shape: { kind: 'circle', centre: { x: 0, y: 0 }, radius: 1 } },
    ]),
    ring = resolveExposures([
      { polarity: 'dark', shape: rect(4, 4) },
      { polarity: 'clear', shape: rect(2, 2) },
    ]);
  for (const [geometry, area, perimeter] of [
    [square, 4, 8],
    [circle, Math.PI, 2 * Math.PI],
    [ring, 12, 24],
  ] as const) {
    const metrics = stencilMetrics(geometry, defaultProfileSnapshot);
    expect(metrics.areaMm2).toBeCloseTo(area, 9);
    expect(metrics.perimeterMm).toBeCloseTo(perimeter, 9);
    expect(metrics.volumeMm3).toBeCloseTo(area * 0.127, 9);
    expect(metrics.aggregateAreaRatio).toBeCloseTo(0.5 / 0.127, 9);
  }
  expect(regularWidth(ring)).toBeNull();
  expect(regularWidth(square)).toBe(2);
  expect(stencilMetrics(square, defaultProfileSnapshot).aspectRatio).toBeCloseTo(2 / 0.127, 9);
  const thick = stencilMetrics(square, {
    ...defaultProfileSnapshot,
    limits: { ...defaultProfileSnapshot.limits, thicknessMm: 0.2 },
  });
  expect(thick.volumeMm3).toBe(0.8);
  expect(thick.aggregateAreaRatio).toBe(2.5);
});
it('keeps skipped, uncertain, unverified and incomplete scopes explicit', () => {
  const recipe: StencilModification = {
    version: 1,
    mode: 'resolved',
    targets: selectionItems(square).map((i) => i.id),
    flashesOnly: false,
    edit: { kind: 'area', reductionPercent: 10 },
  };
  const op = makeStencilOperation(square, recipe, 'Analysis', 'a');
  const report = analyseModification(
    square,
    op.inserted,
    recipe,
    [{ id: recipe.targets[0] ?? '', input: square, output: op.inserted }],
    0,
  );
  expect(report.complete).toBe(false);
  expect(report.skipped.some((s) => s.includes('Copper'))).toBe(true);
  expect(report.skipped.some((s) => s.includes('Blank'))).toBe(true);
  expect(report.afterChecks.complete).toBe(false);
  expect(stencilMetrics({ ...square, approximated: true }, defaultProfileSnapshot).status).toBe(
    'unverified',
  );
  const uncertain = stencilMetrics(square, {
    ...defaultProfileSnapshot,
    limits: { ...defaultProfileSnapshot.limits, minimumAreaRatio: 0.5 / 0.127 },
  });
  expect(uncertain.status).toBe('uncertain');
});
it('embeds profile snapshots that cannot follow later mutable/local profile edits', () => {
  const limits = { ...defaultProfileSnapshot.limits };
  const recipe: StencilModification = {
    version: 1,
    mode: 'resolved',
    targets: selectionItems(square).map((i) => i.id),
    flashesOnly: false,
    edit: { kind: 'offset', distanceMm: -0.1 },
    profile: { version: 1, name: 'Customer A', revision: 3, limits },
  };
  const op = makeStencilOperation(square, recipe, 'Profile', 'p');
  limits.thicknessMm = 0.2;
  expect(JSON.parse(op.recipe).stencil.profile.limits.thicknessMm).toBe(0.127);
  expect(JSON.parse(op.recipe).stencil.profile.revision).toBe(3);
});

it('recognises exact analytic obround width without using its axis-aligned bounds', () => {
  const shape = resolveExposures([
    {
      polarity: 'dark',
      shape: { kind: 'capsule', start: { x: 0, y: 0 }, end: { x: 3, y: 4 }, radius: 1 },
    },
  ]);
  expect(regularWidth(shape)).toBeCloseTo(2, 9);
});

it('reuses baseline checks only for identical geometry, limits and work budget', () => {
  const recipe: StencilModification = {
    version: 1,
    mode: 'resolved',
    targets: selectionItems(square).map((i) => i.id),
    flashesOnly: false,
    edit: { kind: 'dimensions', widthPercent: 50, heightPercent: 100 },
  };
  const first = analyseModification(square, square, recipe, []);
  const baseline = {
    geometry: square,
    limitsKey: JSON.stringify(first.profile.limits),
    maxCheckWork: 2000000,
    report: first.beforeChecks,
  };
  expect(analyseModification(square, square, recipe, [], 2000000, baseline).beforeChecks).toBe(
    first.beforeChecks,
  );
  expect(
    analyseModification(structuredClone(square), square, recipe, [], 2000000, baseline)
      .beforeChecks,
  ).not.toBe(first.beforeChecks);
  expect(analyseModification(square, square, recipe, [], 1, baseline).beforeChecks).not.toBe(
    first.beforeChecks,
  );
  const changed = {
    ...recipe,
    profile: {
      ...defaultProfileSnapshot,
      limits: { ...defaultProfileSnapshot.limits, minimumWebMm: 0.9 },
    },
  };
  expect(analyseModification(square, square, changed, [], 2000000, baseline).beforeChecks).not.toBe(
    first.beforeChecks,
  );
});
