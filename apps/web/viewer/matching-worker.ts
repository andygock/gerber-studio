import type { MatchingResult, SelectionItem } from '@gerber-studio/geometry';
import type { MatchingRequest, MatchingResponse } from '../workers/matching';

export interface MatchingTransport {
  onmessage: ((event: MessageEvent<MatchingResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(request: MatchingRequest): void;
  terminate(): void;
}
let nextRequest = 0;
function cancelled(): Error {
  const error = new Error('Pattern search cancelled.');
  error.name = 'AbortError';
  return error;
}
// A dedicated Worker handles one search; request IDs and settled guards reject captured stale callbacks.
export function searchInWorker(
  items: readonly SelectionItem[],
  selected: readonly string[],
  toleranceMm: number,
  signal: AbortSignal,
  onProgress: (progress: number) => void,
  makeWorker: () => MatchingTransport = () =>
    new Worker(new URL('../workers/matching.ts', import.meta.url), { type: 'module' }),
): Promise<MatchingResult & { processingMs: number }> {
  if (signal.aborted) return Promise.reject(cancelled());
  return new Promise((resolve, reject) => {
    let worker: MatchingTransport;
    try {
      worker = makeWorker();
    } catch (error) {
      reject(error);
      return;
    }
    const requestId = ++nextRequest;
    let settled = false;
    const clean = () => {
      settled = true;
      signal.removeEventListener('abort', abort);
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };
    const abort = () => {
      if (!settled) {
        clean();
        reject(cancelled());
      }
    };
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = (event) => {
      if (!settled) {
        clean();
        reject(new Error(event.message || 'Matching Worker failed.'));
      }
    };
    worker.onmessage = (event) => {
      if (settled || event.data.requestId !== requestId) return;
      const response = event.data;
      if (response.kind === 'progress') onProgress(response.progress);
      else if (response.kind === 'error') {
        clean();
        reject(new Error(response.message));
      } else {
        clean();
        resolve({ ...response.result, processingMs: response.processingMs });
      }
    };
    try {
      worker.postMessage({ requestId, items, selected, toleranceMm });
    } catch (error) {
      if (!settled) {
        clean();
        reject(error);
      }
    }
  });
}
