import { resolveExposures, selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';
import { setGerberAnchor } from '../../apps/web/artwork/gerber-anchors';
import { replayReplacements } from '../../apps/web/artwork/operations';
import {
  makeStencilOperation,
  type StencilModification,
  stencilOperands,
  stencilRecipe,
  validateStencilModification,
} from '../../apps/web/artwork/stencil-modifications';
import { exportGerber } from '../../apps/web/export/gerber';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

// Independent rectangle algebra is frozen before implementation in the reference manifest.
const gerber = (body: string) => {
  const result = interpretGerber(`%FSLAX26Y26*%\n%MOMM*%\n${body}\nM02*`);
  if (!result.geometry) throw new Error(JSON.stringify(result.diagnostics));
  return result.geometry;
};
const base = gerber('%ADD10R,4X2*%\nD10*\nX0Y0D03*\nX2000000Y0D03*');
const recipe: StencilModification = {
  version: 1,
  mode: 'flashes',
  targets: ['0'],
  flashesOnly: false,
  edit: { kind: 'dimensions', widthPercent: 50, heightPercent: 100 },
};
it('changes one overlapping flash without deleting retained material, and toggles from the original baseline', () => {
  const a = makeStencilOperation(base, recipe, 'First', 'a');
  expect(replayReplacements(base, [a]).areaMm2).toBe(10);
  const b = makeStencilOperation(base, { ...recipe, targets: ['1'] }, 'Second', 'b');
  expect(replayReplacements(base, [a, b]).areaMm2).toBe(8);
  expect(replayReplacements(base, [{ ...a, enabled: false }, b]).areaMm2).toBe(10);
  expect(replayReplacements(base, [a]).sourceOperations).toBeUndefined();
  expect(stencilRecipe(a)).toEqual(recipe);
});
it('replays clear and later dark operations in original source order', () => {
  const ordered = gerber(
    '%ADD10R,8X8*%\n%ADD11R,2X2*%\n%ADD12R,2X2*%\nD10*\nX0Y0D03*\n%LPC*%\nD11*\nX0Y0D03*\n%LPD*%\nD12*\nX0Y0D03*',
  );
  const op = makeStencilOperation(
    ordered,
    {
      ...recipe,
      targets: ['1'],
      edit: { kind: 'dimensions', widthPercent: 200, heightPercent: 100 },
    },
    'Clear',
    'c',
  );
  expect(replayReplacements(ordered, [op]).areaMm2).toBe(60);
});
it('previews adjustments by replaying later physical masks and rejects forged targets/parameters', () => {
  const op = makeStencilOperation(base, recipe, 'Resize', 'a');
  const current = replayReplacements(base, [op]);
  const result = executeReplacementJob({
    kind: 'stencilModification',
    current,
    input: base,
    baseline: base,
    operations: [op],
    recipe: { ...recipe, edit: { kind: 'area', reductionPercent: 0 } },
    adjustId: 'a',
  });
  expect('geometry' in result && result.geometry?.areaMm2).toBe(12);
  expect(() => validateStencilModification({ ...recipe, targets: ['999'] }, base)).toThrow(
    'references',
  );
  expect(() =>
    validateStencilModification({ ...recipe, edit: { kind: 'area', reductionPercent: NaN } }, base),
  ).toThrow('dimensions');
  expect(() =>
    makeStencilOperation(
      base,
      { ...recipe, edit: { kind: 'offset', distanceMm: -100 } },
      'Empty',
      'empty',
    ),
  ).toThrow('entire target');
});
it('retains complete resolved holes in an editable physical mask', () => {
  const ring = resolveExposures([
    { polarity: 'dark', shape: { kind: 'rectangle', width: 8, height: 8, centre: { x: 0, y: 0 } } },
    {
      polarity: 'clear',
      shape: { kind: 'rectangle', width: 4, height: 4, centre: { x: 0, y: 0 } },
    },
  ]);
  const op = makeStencilOperation(
    ring,
    {
      version: 1,
      mode: 'resolved',
      targets: selectionItems(ring).map((i) => i.id),
      flashesOnly: false,
      edit: { kind: 'offset', distanceMm: -0.5 },
    },
    'Ring',
    'ring',
  );
  const result = replayReplacements(ring, [op]);
  expect(result.areaMm2).toBe(24);
  expect(result.holes).toBe(1);
});

it('retains a chosen Gerber reference when a resolved pad is resized one-to-one', () => {
  const source = gerber('%ADD10R,4X2*%\nD10*\nX10000000Y20000000D03*');
  const custom = setGerberAnchor(source, 0, { x: 9, y: 19.5 });
  const op = makeStencilOperation(
    custom,
    { ...recipe, mode: 'resolved', targets: ['item-0'] },
    'Resize',
    'resize',
  );
  const output = replayReplacements(custom, [op]);
  expect(output.areaMm2).toBe(4);
  expect(exportGerber(output)).toContain('X9000000Y19500000D03*');
});

it('only warns about approximate boundaries on the targets or changed by the edit', () => {
  const rectangle = {
    kind: 'rectangle' as const,
    width: 2,
    height: 2,
    centre: { x: 0, y: 0 },
  };
  const circle = (x: number) => ({ kind: 'circle' as const, radius: 1, centre: { x, y: 0 } });
  // Circles at 10 and 11 mm overlap. The circle at 3 mm is disjoint from the original
  // rectangle but intersects it when its right edge expands from 1 to 2.5 mm.
  const input = resolveExposures(
    [rectangle, circle(3), circle(10), circle(11)].map((shape) => ({ polarity: 'dark', shape })),
  );
  const items = selectionItems(input);
  const exactTarget = items.find((item) => item.bounds.min.x === -1);
  const curvedTarget = items.find((item) => item.bounds.min.x === 2);
  const approximateTarget = items.find((item) => item.bounds.min.x >= 9);
  if (!exactTarget || !curvedTarget || !approximateTarget)
    throw new Error('Missing fixture target');

  const preview = (target: string, width: number, height = width) => {
    const result = executeReplacementJob({
      kind: 'stencilModification',
      current: input,
      input,
      baseline: input,
      operations: [],
      recipe: {
        ...recipe,
        mode: 'resolved',
        targets: [target],
        edit: { kind: 'dimensions', widthPercent: width, heightPercent: height },
      },
      adjustId: null,
    });
    if (!('geometry' in result && 'warnings' in result))
      throw new Error('Expected a stencil modification preview');
    return result;
  };
  const warning = expect.stringContaining('Approximate boundaries affected by this edit');
  const exactEdit = preview(exactTarget.id, 50);
  expect(exactEdit.geometry.approximated).toBe(true);
  expect(exactEdit.warnings).toEqual([]);
  expect(preview(approximateTarget.id, 50).warnings).toContainEqual(warning);
  expect(preview(curvedTarget.id, 50, 75).warnings).toContainEqual(warning);
  expect(preview(exactTarget.id, 250, 100).warnings).toContainEqual(warning);
});

it('assigns reviewed inward/outward pair directions, including reflected source frames', async () => {
  const { pairDirections } = await import('../../apps/web/artwork/stencil-modifications');
  const separated = gerber(
    '%ADD10R,4X2*%\n%LMX*%\n%LR90*%\n%LS2*%\nD10*\nX0Y0D03*\nX10000000Y0D03*',
  );
  const recipe = {
    version: 1 as const,
    mode: 'flashes' as const,
    targets: ['0', '1'],
    flashesOnly: false,
    frame: { axes: 'local' as const, angleDegrees: 0 },
    edit: {
      kind: 'shape' as const,
      shape: 'home' as const,
      widthMm: 4,
      heightMm: 2,
      radiusMm: 0,
      depth: 1,
      mouth: 1,
      parameterUnits: 'mm' as const,
      splitGapMm: 0,
      flipX: false,
      directionConfirmed: true,
      rotationDegrees: 0,
      anchor: 'centre' as const,
      offset: { x: 0, y: 0 },
    },
  };
  const directions = pairDirections(separated, recipe, 0, false);
  expect(directions.map((d) => d.worldDegrees)).toEqual([0, 180]);
  expect(pairDirections(separated, recipe, 0, true).map((d) => d.worldDegrees)).toEqual([180, 360]);
  expect(() => pairDirections(separated, recipe, 90, false)).toThrow('align');
  const { stencilOperands } = await import('../../apps/web/artwork/stencil-modifications');
  const output = stencilOperands(separated, { ...recipe, directions });
  // The clipped end points inward even though source mirror and rotation would otherwise reverse it.
  const { containsPoint } = await import('@gerber-studio/geometry');
  if (!output[0] || !output[1]) throw new Error('Missing pair results');
  expect(containsPoint(output[0].output, { x: 3.9, y: 1.9 })).toBe(false);
  expect(containsPoint(output[0].output, { x: -3.9, y: 1.9 })).toBe(true);
  expect(containsPoint(output[1].output, { x: 6.1, y: 1.9 })).toBe(false);
});

it('refuses a removed adjustment and retains combined rounded split topology', async () => {
  const { editAperture } = await import('../../apps/web/artwork/stencil-shapes');
  const input = resolveExposures([
    { polarity: 'dark', shape: { kind: 'rectangle', width: 4, height: 2, centre: { x: 0, y: 0 } } },
  ]);
  const output = editAperture(input, {
    kind: 'shape',
    shape: 'home',
    widthMm: 4,
    heightMm: 2,
    radiusMm: 0.1,
    rotationDegrees: 0,
    anchor: 'centre',
    offset: { x: 0, y: 0 },
    depth: 1,
    mouth: 1,
    parameterUnits: 'mm',
    splitGapMm: 0.2,
    flipX: false,
    directionConfirmed: true,
  });
  expect(output.components).toBe(2);
  expect(output.areaMm2).toBeCloseTo(7.494333887210905 - 0.4, 2);
  expect(() =>
    executeReplacementJob({
      kind: 'stencilModification',
      current: base,
      input: base,
      baseline: base,
      operations: [],
      recipe,
      adjustId: 'removed',
    }),
  ).toThrow('no longer available');
});

it('flags a merge into an unselected retained opening', () => {
  const input = gerber('%ADD10R,2X2*%\nD10*\nX0Y0D03*\nX3000000Y0D03*');
  const result = executeReplacementJob({
    kind: 'stencilModification',
    current: input,
    input,
    baseline: input,
    operations: [],
    adjustId: null,
    recipe: { ...recipe, edit: { kind: 'dimensions', widthPercent: 300, heightPercent: 100 } },
  });
  expect('warnings' in result && result.warnings.some((w) => w.includes('retained openings'))).toBe(
    true,
  );
});

// Identity assertions verify avoided work; the established rectangle reference still checks geometry.
it('reuses operands for equivalent recipes and invalidates changed settings or input', () => {
  const first = stencilOperands(base, recipe);
  expect(stencilOperands(base, structuredClone(recipe))).toBe(first);
  expect(Object.isFrozen(first)).toBe(true);
  expect(Object.isFrozen(first[0])).toBe(true);
  expect(first[0]?.output.areaMm2).toBe(4);
  const changed = {
    ...recipe,
    edit: { kind: 'dimensions' as const, widthPercent: 75, heightPercent: 100 },
  };
  expect(stencilOperands(base, changed)).not.toBe(first);
  expect(stencilOperands(base, changed)[0]?.output.areaMm2).toBe(6);
  expect(stencilOperands(structuredClone(base), recipe)).not.toBe(first);
  expect(() => stencilOperands(base, { ...recipe, targets: ['999'] })).toThrow();
});
