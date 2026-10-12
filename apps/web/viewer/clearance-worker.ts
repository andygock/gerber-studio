import type { GeometryDocument } from '@gerber-studio/geometry';
import { abortError } from '../import/worker';
import type { ClearanceResult } from './clearance';

// Pairwise analytic boundary queries run off-thread; terminating the Worker bounds cancellation latency.
export function clearanceInWorker(
  a: GeometryDocument,
  b: GeometryDocument,
  signal: AbortSignal,
): Promise<ClearanceResult> {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/clearance.ts', import.meta.url), {
      type: 'module',
    });
    const clean = () => {
      signal.removeEventListener('abort', cancel);
      worker.terminate();
    };
    const cancel = () => {
      clean();
      reject(abortError());
    };
    signal.addEventListener('abort', cancel, { once: true });
    worker.onmessage = (event: MessageEvent<{ result?: ClearanceResult; error?: string }>) => {
      clean();
      if (event.data.result) resolve(event.data.result);
      else reject(new Error(event.data.error ?? 'Clearance returned no result.'));
    };
    worker.onerror = (event) => {
      clean();
      reject(new Error(event.message || 'Clearance Worker failed.'));
    };
    try {
      worker.postMessage({ a, b });
    } catch (cause) {
      clean();
      reject(cause);
    }
  });
}
