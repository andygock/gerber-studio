import {
  findPatternMatches,
  type MatchingResult,
  type SelectionItem,
} from '@gerber-studio/geometry';

// Echo requestId in every response so adapters can reject results from a superseded search.
export interface MatchingRequest {
  readonly requestId: number;
  readonly items: readonly SelectionItem[];
  readonly selected: readonly string[];
  readonly toleranceMm: number;
}
export type MatchingResponse =
  | { readonly requestId: number; readonly kind: 'progress'; readonly progress: number }
  | {
      readonly requestId: number;
      readonly kind: 'result';
      readonly result: MatchingResult;
      readonly processingMs: number;
    }
  | { readonly requestId: number; readonly kind: 'error'; readonly message: string };

self.onmessage = (event: MessageEvent<MatchingRequest>) => {
  const request = event.data,
    start = performance.now();
  // A fast search can visit thousands of seeds between browser paints. Bound
  // message traffic while always forwarding initial and completed progress.
  let lastProgress = -Infinity;
  try {
    const result = findPatternMatches(request.items, request.selected, {
      toleranceMm: request.toleranceMm,
      onProgress: (progress) => {
        const now = performance.now();
        if (progress !== 0 && progress !== 1 && now - lastProgress < 50) return;
        lastProgress = now;
        self.postMessage({
          requestId: request.requestId,
          kind: 'progress',
          progress,
        } satisfies MatchingResponse);
      },
    });
    self.postMessage({
      requestId: request.requestId,
      kind: 'result',
      result,
      processingMs: performance.now() - start,
    } satisfies MatchingResponse);
  } catch (error) {
    self.postMessage({
      requestId: request.requestId,
      kind: 'error',
      message: error instanceof Error ? error.message : 'Pattern search failed.',
    } satisfies MatchingResponse);
  }
};
