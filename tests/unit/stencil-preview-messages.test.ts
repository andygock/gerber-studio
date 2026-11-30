import { resolveExposures, selectionItems } from '@gerber-studio/geometry';
import { expect, it } from 'vitest';
import { defaultGrid } from '../../apps/web/artwork/stencil-grid';
import type {
  StencilModification,
  StencilModificationPreview,
} from '../../apps/web/artwork/stencil-modifications';
import { stencilPreviewMessages } from '../../apps/web/viewer/stencil-preview-messages';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

it('labels proven segmentation as information but retains hole-loss and ambiguous-source warnings', () => {
  const input = resolveExposures([
    {
      polarity: 'dark',
      shape: { kind: 'rectangle', width: 12, height: 8, centre: { x: 0, y: 0 } },
    },
  ]);
  const recipe: StencilModification = {
    version: 1,
    mode: 'resolved',
    targets: selectionItems(input).map((i) => i.id),
    flashesOnly: false,
    edit: defaultGrid,
  };
  const preview = executeReplacementJob({
    kind: 'stencilModification',
    current: input,
    input,
    baseline: input,
    operations: [],
    recipe,
    adjustId: null,
  }) as StencilModificationPreview;
  expect(stencilPreviewMessages(input, preview, recipe).information).toHaveLength(1);
  expect(stencilPreviewMessages(input, preview, recipe).warnings).toHaveLength(0);
  expect(stencilPreviewMessages({ ...input, holes: 1 }, preview, recipe).warnings).toEqual(
    preview.warnings,
  );
  expect(stencilPreviewMessages(input, preview, { ...recipe, mode: 'flashes' }).warnings).toEqual(
    preview.warnings,
  );
  expect(
    stencilPreviewMessages(
      input,
      { ...preview, geometry: { ...preview.geometry, components: 1 } },
      recipe,
    ).warnings,
  ).toEqual(preview.warnings);
});
