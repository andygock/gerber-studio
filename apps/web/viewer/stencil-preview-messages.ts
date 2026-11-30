import type { GeometryDocument } from '@gerber-studio/geometry';
import type {
  StencilModification,
  StencilModificationPreview,
} from '../artwork/stencil-modifications';

// Suppression is presentation-only and deliberately conservative: it needs the exact resolved count delta,
// no holes before/after and no additional component loss. Ambiguous source overlap retains every warning.
export function stencilPreviewMessages(
  before: GeometryDocument,
  preview: StencilModificationPreview,
  recipe: StencilModification,
) {
  const segmented =
    recipe.edit.kind === 'grid' || (recipe.edit.kind === 'shape' && !!recipe.edit.splitGapMm);
  const expected =
    segmented &&
    recipe.mode === 'resolved' &&
    !before.holes &&
    !preview.geometry.holes &&
    !preview.removalMask.holes &&
    !preview.inserted.holes &&
    preview.inserted.components > preview.removalMask.components &&
    preview.geometry.components - before.components ===
      preview.inserted.components - preview.removalMask.components;
  return {
    warnings: expected
      ? preview.warnings.filter(
          (w) =>
            !w.startsWith('Target topology changes;') && !w.startsWith('Layer topology changes,'),
        )
      : preview.warnings,
    information: expected
      ? [
          `Expected segmentation: ${preview.removalMask.components} openings become ${preview.inserted.components} windows.`,
        ]
      : [],
  };
}
