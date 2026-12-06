import type { Interpretation } from '@gerber-studio/gerber-interpreter';
export interface WorkerRequest {
  readonly source: string;
}
// Progress may repeat; result/error are terminal. Dedicated Worker lifetime isolates each file request.
export type WorkerResponse =
  | { readonly kind: 'ready' }
  | { readonly kind: 'progress'; readonly message: string; readonly progress?: ProcessingProgress }
  | {
      readonly kind: 'result';
      readonly interpretation: Interpretation;
      readonly finishedAt: number;
      readonly processingMs: number;
    }
  | { readonly kind: 'error'; readonly message: string };

import type { ProcessingProgress } from '@gerber-studio/geometry';
