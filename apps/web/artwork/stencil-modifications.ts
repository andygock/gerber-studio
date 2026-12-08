import type { GeometryDocument } from '@gerber-studio/geometry';
import type {
  StencilVisualPreview,
  stencilOperands,
} from '@gerber-studio/project/artwork/stencil-modifications';
import type { ArtworkReplacement } from '@gerber-studio/shared';
import type { ReplacementPreview } from './replacement';
import type { StencilAnalysis } from './stencil-analysis';
import type { gridMeasures } from './stencil-grid';
import type { PortableStencilReport } from './stencil-report';

export * from '@gerber-studio/project/artwork/stencil-modifications';

export interface StencilModificationPreview extends ReplacementPreview {
  readonly operation: ArtworkReplacement<GeometryDocument>;
  readonly coverage?: StencilVisualPreview['coverage'];
  readonly targetRows?: ReturnType<typeof stencilOperands>;
  readonly segmentation?: ReturnType<typeof gridMeasures>;
  readonly analysis?: StencilAnalysis;
  readonly report?: PortableStencilReport;
}
