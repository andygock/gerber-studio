import { resolveExposures, selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';
import { replayReplacements } from '../../apps/web/artwork/operations';
import {
  makeStencilOperation,
  type StencilModification,
  stencilRecipe,
  validateStencilModification,
} from '../../apps/web/artwork/stencil-modifications';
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
