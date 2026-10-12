import type { GeometryDocument } from '@gerber-studio/geometry';
import type { ArtworkReplacement } from '@gerber-studio/shared';
import { type DxfPattern, readDxf, resolveDxf } from '../artwork/dxf';
import { replayReplacements } from '../artwork/operations';
import {
  prepareReplacement,
  type ReplacementPreview,
  type ReplacementRequest,
} from '../artwork/replacement';

export type StencilJob =
  | { readonly kind: 'read'; readonly text: string }
  | {
      readonly kind: 'import';
      readonly pattern: DxfPattern;
      readonly units: 'mm' | 'in';
      readonly layers: readonly string[];
    }
  | { readonly kind: 'preview'; readonly request: ReplacementRequest }
  | {
      readonly kind: 'replay';
      readonly base: GeometryDocument;
      readonly operations: readonly ArtworkReplacement<GeometryDocument>[];
    };
export type StencilResult<T extends StencilJob> = T extends { kind: 'read' }
  ? DxfPattern
  : T extends { kind: 'preview' }
    ? ReplacementPreview
    : GeometryDocument;
export type StencilResponse =
  | { readonly requestId: number; readonly kind: 'error'; readonly message: string }
  | {
      readonly requestId: number;
      readonly kind: 'result';
      readonly result: DxfPattern | GeometryDocument | ReplacementPreview;
    };
export function executeStencilJob(
  job: StencilJob,
): DxfPattern | GeometryDocument | ReplacementPreview {
  if (job.kind === 'read') return readDxf(job.text);
  if (job.kind === 'import') return resolveDxf(job.pattern, job.units, job.layers);
  if (job.kind === 'preview') return prepareReplacement(job.request);
  return replayReplacements(job.base, job.operations);
}
if (typeof self !== 'undefined')
  self.onmessage = (event: MessageEvent<{ requestId: number; job: StencilJob }>) => {
    const { requestId, job } = event.data;
    try {
      self.postMessage({
        requestId,
        kind: 'result',
        result: executeStencilJob(job),
      } satisfies StencilResponse);
    } catch (error) {
      self.postMessage({
        requestId,
        kind: 'error',
        message: error instanceof Error ? error.message : 'Stencil operation failed.',
      } satisfies StencilResponse);
    }
  };
