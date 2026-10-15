import { decodeLibrary, encodeLibrary } from './codec';
import type { ApertureLibrary } from './model';

type Job = { kind: 'encode'; library: ApertureLibrary } | { kind: 'decode'; bytes: Uint8Array };
type Response = { result: ApertureLibrary | Uint8Array } | { error: string };
// Compression, hashing and untrusted archive validation stay off the UI thread. Termination is cancellation.
export function libraryInWorker<T extends Job>(
  job: T,
  signal: AbortSignal,
): Promise<T extends { kind: 'encode' } ? Uint8Array : ApertureLibrary> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Cancelled', 'AbortError'));
      return;
    }
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    let settled = false;
    const cleanup = () => {
      settled = true;
      signal.removeEventListener('abort', abort);
      worker.terminate();
    };
    const abort = () => {
      if (!settled) {
        cleanup();
        reject(new DOMException('Cancelled', 'AbortError'));
      }
    };
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = (event: MessageEvent<Response>) => {
      if (settled) return;
      cleanup();
      if ('error' in event.data) reject(new Error(event.data.error));
      else
        resolve(event.data.result as T extends { kind: 'encode' } ? Uint8Array : ApertureLibrary);
    };
    worker.onerror = (event) => {
      if (!settled) {
        cleanup();
        reject(new Error(event.message || 'Library Worker failed.'));
      }
    };
    try {
      worker.postMessage(job);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}
// Window imports expose only the adapter; a worker global installs the actual archive dispatcher.
if (typeof self !== 'undefined' && typeof document === 'undefined') {
  self.onmessage = async (event: MessageEvent<Job>) => {
    try {
      const result =
        event.data.kind === 'encode'
          ? await encodeLibrary(event.data.library)
          : await decodeLibrary(event.data.bytes);
      self.postMessage({ result });
    } catch (error) {
      self.postMessage({ error: error instanceof Error ? error.message : String(error) });
    }
  };
}
