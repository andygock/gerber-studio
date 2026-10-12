import type { Interpretation } from '@gerber-studio/gerber-interpreter';
import type { WorkerRequest, WorkerResponse } from '../workers/protocol';

// Minimal transport boundary permits local test doubles without coupling imports to browser globals.
export interface WorkerTransport {
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: WorkerRequest): void;
  terminate(): void;
}
export function abortError(): Error {
  const error = new Error('Import cancelled.');
  error.name = 'AbortError';
  return error;
}
// One Worker per file isolates modal state; termination also interrupts synchronous geometry work.
export function processInWorker(
  source: string,
  signal: AbortSignal,
  onProgress: (message: string, progress?: ProcessingProgress) => void,
  makeWorker: () => WorkerTransport = () =>
    new Worker(new URL('../workers/gerber.ts', import.meta.url), { type: 'module' }),
): Promise<Interpretation & { processingMs: number }> {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    let active = true;
    let worker: WorkerTransport;
    try {
      worker = makeWorker();
    } catch (error) {
      reject(error);
      return;
    }
    // Mark inactive first: a captured handler may still be invoked after cancellation or completion.
    const clean = () => {
      active = false;
      signal.removeEventListener('abort', cancel);
      worker.terminate();
      worker.onmessage = null;
      worker.onerror = null;
    };
    const cancel = () => {
      clean();
      reject(abortError());
    };
    signal.addEventListener('abort', cancel, { once: true });
    worker.onerror = (event) => {
      if (!active) return;
      clean();
      reject(new Error(event.message || 'Worker failed.'));
    };
    worker.onmessage = (event) => {
      if (!active) return;
      const response = event.data;
      if (response.kind === 'progress') onProgress(response.message, response.progress);
      else if (response.kind === 'error') {
        clean();
        reject(new Error(response.message));
      } else {
        clean();
        resolve({ ...response.interpretation, processingMs: response.processingMs });
      }
    };
    try {
      worker.postMessage({ source });
    } catch (error) {
      clean();
      reject(error);
    }
  });
}

import type { ProcessingProgress } from '@gerber-studio/geometry';
