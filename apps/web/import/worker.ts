import type { Interpretation } from '@gerber-studio/gerber-interpreter';
import { replacementInWorker } from '../artwork/replacement-worker';
import { type ImportInterpretation, svgInterpretation, svgTree } from '../artwork/svg';
import type { WorkerRequest, WorkerResponse } from '../workers/protocol';
import { recordReceipt } from './timing';

// Reuse the cancellable vector Worker; only bounded XML reading happens on the browser thread.
export async function processSvgInWorker(
  source: string,
  signal: AbortSignal,
): Promise<ImportInterpretation & { processingMs: number }> {
  const start = performance.now();
  if (signal.aborted) throw abortError();
  const pattern = await replacementInWorker(
    { kind: 'read', text: source, svg: svgTree(source) },
    signal,
  );
  if (!pattern.geometry) throw new Error('SVG has no artwork.');
  return { ...svgInterpretation(pattern.geometry), processingMs: performance.now() - start };
}

// Minimal transport boundary permits local test doubles without coupling imports to browser globals.
export interface WorkerTransport {
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null;
  onmessageerror?: ((event: MessageEvent) => void) | null;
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
  const run = (retry: boolean): Promise<Interpretation & { processingMs: number }> => {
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
      // Only time out bootstrap. A valid clipping operation can run for minutes.
      let started = false;
      const startup = setTimeout(() => {
        clean();
        if (retry) {
          onProgress('Restarting Gerber worker');
          resolve(run(false));
        } else
          reject(new Error('Gerber worker did not start after two attempts. Reload and retry.'));
      }, 30000);
      // Mark inactive first: a captured handler may still be invoked after cancellation or completion.
      const clean = () => {
        active = false;
        clearTimeout(startup);
        signal.removeEventListener('abort', cancel);
        worker.terminate();
        worker.onmessage = null;
        worker.onerror = null;
        worker.onmessageerror = null;
      };
      const cancel = () => {
        clean();
        reject(abortError());
      };
      signal.addEventListener('abort', cancel, { once: true });
      // A failed structured clone delivers no normal response; release the job so its batch can settle.
      worker.onmessageerror = () => {
        if (!active) return;
        clean();
        reject(new Error('Unable to read the Worker response.'));
      };
      worker.onerror = (event) => {
        if (!active) return;
        clean();
        reject(new Error(event.message || 'Worker failed.'));
      };
      worker.onmessage = (event) => {
        if (!active) return;
        const response = event.data;
        if (response.kind === 'ready') {
          if (started) return;
          started = true;
          clearTimeout(startup);
          try {
            worker.postMessage({ source });
          } catch (error) {
            clean();
            reject(error);
          }
        } else if (response.kind === 'progress') onProgress(response.message, response.progress);
        else if (response.kind === 'error') {
          clean();
          reject(new Error(response.message));
        } else {
          clean();
          if (response.interpretation.geometry)
            recordReceipt(
              response.interpretation.geometry,
              response.finishedAt,
              response.processingMs,
            );
          resolve({ ...response.interpretation, processingMs: response.processingMs });
        }
      };
    });
  };
  return run(true);
}

import type { ProcessingProgress } from '@gerber-studio/geometry';
