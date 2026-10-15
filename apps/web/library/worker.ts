import type { GeometryDocument, MatchingResult } from '@gerber-studio/geometry';
import { decodeLibrary, encodeLibrary } from './codec';
import { findLibraryMatches } from './matching';
import type { ApertureLibrary } from './model';

type Job =
  | { kind: 'encode'; library: ApertureLibrary }
  | { kind: 'decode'; bytes: Uint8Array }
  | { kind: 'match'; source: GeometryDocument; target: GeometryDocument; toleranceMm: number };
type Result<T extends Job> = T extends { kind: 'encode' }
  ? Uint8Array
  : T extends { kind: 'match' }
    ? MatchingResult
    : ApertureLibrary;
type Response = { result: ApertureLibrary | Uint8Array | MatchingResult } | { error: string };
// Compression, hashing and untrusted archive validation stay off the UI thread. Termination is cancellation.
export function libraryInWorker<T extends Job>(job: T, signal: AbortSignal): Promise<Result<T>> {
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
      else resolve(event.data.result as Result<T>);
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
          : event.data.kind === 'decode'
            ? await decodeLibrary(event.data.bytes)
            : findLibraryMatches(event.data.source, event.data.target, event.data.toleranceMm);
      self.postMessage({ result });
    } catch (error) {
      self.postMessage({ error: error instanceof Error ? error.message : String(error) });
    }
  };
}
