import { freezeGeometry, type GeometryDocument } from '@gerber-studio/geometry';
import type { StencilJob, StencilResponse, StencilResult } from '../workers/stencil';

export interface StencilTransport {
  onmessage: ((event: MessageEvent<StencilResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(request: { requestId: number; job: StencilJob }): void;
  terminate(): void;
}
let nextRequest = 0;
const aborted = () => new DOMException('Stencil operation cancelled.', 'AbortError');
export function stencilInWorker<T extends StencilJob>(
  job: T,
  signal: AbortSignal,
  makeWorker: () => StencilTransport = () =>
    new Worker(new URL('../workers/stencil.ts', import.meta.url), { type: 'module' }),
): Promise<StencilResult<T>> {
  if (signal.aborted) return Promise.reject(aborted());
  return new Promise((resolve, reject) => {
    let worker: StencilTransport;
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
        reject(aborted());
      }
    };
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = (event) => {
      if (!settled) {
        clean();
        reject(new Error(event.message || 'Stencil Worker failed.'));
      }
    };
    worker.onmessage = (event) => {
      if (settled || event.data.requestId !== requestId) return;
      const response = event.data;
      clean();
      if (response.kind === 'error') {
        reject(new Error(response.message));
        return;
      }
      const result = response.result;
      // Structured clone removes freezing; restore canonical immutability at the adapter boundary.
      if ('contours' in result) freezeGeometry(result as GeometryDocument);
      else if ('geometry' in result)
        for (const key of ['geometry', 'removed', 'inserted', 'unchanged', 'removalMask'] as const)
          freezeGeometry(result[key]);
      resolve(result as StencilResult<T>);
    };
    try {
      worker.postMessage({ requestId, job });
    } catch (error) {
      if (!settled) {
        clean();
        reject(error);
      }
    }
  });
}
