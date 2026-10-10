import type { Interpretation } from '@gerber-studio/gerber-interpreter';
export interface WorkerRequest {
  readonly source: string;
}
export type WorkerResponse =
  | { readonly kind: 'progress'; readonly message: string }
  | {
      readonly kind: 'result';
      readonly interpretation: Interpretation;
      readonly processingMs: number;
    }
  | { readonly kind: 'error'; readonly message: string };
