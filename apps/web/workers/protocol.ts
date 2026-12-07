import type { ProcessingProgress } from '@gerber-studio/geometry';
import type { ImportInterpretation } from '../import/contracts';
export interface WorkerRequest {
  readonly source: string;
}
// Progress may repeat; result/error are terminal. Dedicated Worker lifetime isolates each file request.
export type WorkerResponse =
  | { readonly kind: 'ready' }
  | { readonly kind: 'progress'; readonly message: string; readonly progress?: ProcessingProgress }
  | {
      readonly kind: 'result';
      readonly interpretation: ImportInterpretation;
      readonly finishedAt: number;
      readonly processingMs: number;
    }
  | { readonly kind: 'error'; readonly message: string };
