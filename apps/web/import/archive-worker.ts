import { abortError } from './worker';
import type { ZipEntry } from './zip';
export type ZipResponse =
  | { kind: 'progress'; message: string; progress?: ProcessingProgress }
  | { kind: 'result'; entries: ZipEntry[] }
  | { kind: 'error'; message: string };
// Dedicated Workers make synchronous ZIP inflation cancellable by termination.
export function extractInWorker(
  bytes: Uint8Array,
  signal: AbortSignal,
  progress: (message: string, counters?: ProcessingProgress) => void,
): Promise<ZipEntry[]> {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/zip.ts', import.meta.url), { type: 'module' });
    const clean = () => {
      signal.removeEventListener('abort', cancel);
      worker.terminate();
      worker.onmessageerror = () => {
        clean();
        reject(new Error('Archive response could not be read.'));
      };
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
    };
    const cancel = () => {
      clean();
      reject(abortError());
    };
    signal.addEventListener('abort', cancel, { once: true });
    worker.onerror = (event) => {
      clean();
      reject(new Error(event.message || 'Archive worker failed.'));
    };
    worker.onmessageerror = () => {
      clean();
      reject(new Error('Archive response could not be read.'));
    };
    worker.onmessage = (event: MessageEvent<ZipResponse>) => {
      if (event.data.kind === 'progress') {
        if (event.data.progress) progress(event.data.message, event.data.progress);
        else progress(event.data.message);
      } else if (event.data.kind === 'error') {
        clean();
        reject(new Error(event.data.message));
      } else {
        clean();
        resolve(event.data.entries);
      }
    };
    try {
      // Transfer ownership of the input buffer instead of cloning up to 8 MB; the caller must not reuse it.
      worker.postMessage(bytes, [bytes.buffer]);
    } catch (error) {
      clean();
      reject(error);
    }
  });
}

import type { ProcessingProgress } from '@gerber-studio/geometry';
