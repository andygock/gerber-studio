import { abortError } from '../import/worker';
import type { ProjectSnapshot } from './codec';

export type ProjectRequest =
  | { kind: 'save'; snapshot: ProjectSnapshot }
  | { kind: 'open'; bytes: Uint8Array };
export type ProjectResponse =
  | { kind: 'saved'; bytes: Uint8Array }
  | { kind: 'opened'; snapshot: ProjectSnapshot }
  | { kind: 'error'; message: string };
// A project operation owns a terminable Worker. Late captured callbacks cannot publish after cancellation
// and every completion/error path releases the Worker and the signal listener.
export function projectInWorker(
  request: ProjectRequest,
  signal: AbortSignal,
): Promise<Exclude<ProjectResponse, { kind: 'error' }>> {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/project.ts', import.meta.url), {
      type: 'module',
    });
    let settled = false;
    const clean = () => {
      settled = true;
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
    worker.onerror = (event) => {
      clean();
      reject(new Error(event.message || 'Project Worker failed.'));
    };
    worker.onmessageerror = () => {
      clean();
      reject(new Error('Project response could not be read.'));
    };
    worker.onmessage = (event: MessageEvent<ProjectResponse>) => {
      if (settled) return;
      clean();
      if (event.data.kind === 'error') reject(new Error(event.data.message));
      else if (
        (request.kind === 'save' && event.data.kind !== 'saved') ||
        (request.kind === 'open' && event.data.kind !== 'opened')
      )
        reject(new Error('Unexpected project Worker response.'));
      else resolve(event.data);
    };
    try {
      worker.postMessage(request);
    } catch (error) {
      clean();
      reject(error);
    }
  });
}
