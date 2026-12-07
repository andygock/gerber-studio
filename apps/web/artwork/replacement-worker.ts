import { freezeGeometry, type GeometryDocument } from '@gerber-studio/geometry';
import type {
  ReplacementJob,
  ReplacementResponse,
  ReplacementResult,
} from '../workers/replacement';

// The injectable transport isolates browser Worker plumbing from deterministic cancellation/message tests.
export interface ReplacementTransport {
  onmessage: ((event: MessageEvent<ReplacementResponse>) => void) | null;
  onmessageerror?: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(request: { requestId: number; job: ReplacementJob }): void;
  terminate(): void;
}
let nextRequest = 0;
const aborted = () => new DOMException('Pattern operation cancelled.', 'AbortError');
// One dedicated Worker per job: termination cancels synchronous Boolean work as well as pending messages.
export function replacementInWorker<T extends ReplacementJob>(
  job: T,
  signal: AbortSignal,
  makeWorker: () => ReplacementTransport = () =>
    new Worker(new URL('../workers/replacement.ts', import.meta.url), { type: 'module' }),
  onPreview?: (preview: import('./stencil-modifications').StencilVisualPreview) => void,
): Promise<ReplacementResult<T>> {
  if (signal.aborted) return Promise.reject(aborted());
  return new Promise((resolve, reject) => {
    let worker: ReplacementTransport;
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
      worker.onmessageerror = null;
      worker.terminate();
    };
    const abort = () => {
      if (!settled) {
        clean();
        reject(aborted());
      }
    };
    signal.addEventListener('abort', abort, { once: true });
    // A failed structured clone delivers no normal response; release the job so its batch can settle.
    worker.onmessageerror = () => {
      if (settled) return;
      clean();
      reject(new Error('Unable to read the Worker response.'));
    };
    worker.onerror = (event) => {
      if (!settled) {
        clean();
        reject(new Error(event.message || 'Pattern Worker failed.'));
      }
    };
    worker.onmessage = (event) => {
      // Captured handlers can run after termination; clearing onmessage alone cannot reject those late callbacks.
      if (settled || event.data.requestId !== requestId) return;
      const response = event.data;
      if (response.kind !== 'preview') clean();
      if (response.kind === 'error') {
        reject(new Error(response.message));
        return;
      }
      const result = response.result;
      // Structured clone removes freezing; restore canonical immutability at the adapter boundary.
      if (response.kind === 'preview') {
        freezeGeometry(response.result.geometry);
        if (response.result.drawingSample) freezeGeometry(response.result.drawingSample);
      }
      if ('contours' in result) freezeGeometry(result as GeometryDocument);
      else if ('output' in result) {
        freezeGeometry(result.input);
        freezeGeometry(result.output);
      } else if ('entities' in result) {
        if (result.geometry) freezeGeometry(result.geometry);
        for (const layer of result.svgLayers ?? []) freezeGeometry(layer.geometry);
      } else if ('removed' in result) {
        for (const key of ['geometry', 'removed', 'inserted', 'unchanged', 'removalMask'] as const)
          freezeGeometry(result[key]);
        if (result.sourcePattern) freezeGeometry(result.sourcePattern);
      }
      if ('operation' in result) {
        const operation =
          result.operation as import('@gerber-studio/shared').ArtworkReplacement<GeometryDocument>;
        for (const key of ['inputGeometry', 'inserted', 'removalMask'] as const)
          freezeGeometry(operation[key]);
        const rows = (result as import('./stencil-modifications').StencilModificationPreview)
          .targetRows;
        for (const row of rows ?? []) {
          freezeGeometry(row.input);
          freezeGeometry(row.output);
        }
      }
      if (response.kind === 'preview') {
        // A preview message neither settles nor disables cancellation of the remaining analysis.
        onPreview?.(response.result);
        return;
      }
      resolve(result as ReplacementResult<T>);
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
