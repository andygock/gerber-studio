import { abortError } from '../import/worker';
import type { CentroidInput, parseCentroidInput } from './import';

type Result = Awaited<ReturnType<typeof parseCentroidInput>>;
export type CentroidResponse = { result: Result } | { error: string };
type WorkerTransport = Pick<
  Worker,
  'onmessage' | 'onmessageerror' | 'onerror' | 'postMessage' | 'terminate'
>;

// Each placement file has a dedicated Worker so cancellation also interrupts synchronous XML parsing.
export function parseCentroidsInWorker(
  input: CentroidInput,
  signal: AbortSignal,
  makeWorker: () => WorkerTransport = () =>
    new Worker(new URL('../workers/centroids.ts', import.meta.url), { type: 'module' }),
): Promise<Result> {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const worker = makeWorker();
    let settled = false;
    const clean = () => {
      settled = true;
      signal.removeEventListener('abort', cancel);
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
    };
    const fail = (error: Error) => {
      if (settled) return;
      clean();
      reject(error);
    };
    const cancel = () => fail(abortError());
    signal.addEventListener('abort', cancel, { once: true });
    worker.onerror = (event) => fail(new Error(event.message || 'Placement Worker failed.'));
    worker.onmessageerror = () => fail(new Error('Placement Worker response could not be read.'));
    worker.onmessage = ({ data }: MessageEvent<CentroidResponse>) => {
      if (settled) return;
      if ('error' in data) fail(new Error(data.error));
      else {
        clean();
        resolve(data.result);
      }
    };
    try {
      worker.postMessage(input, input.bytes ? [input.bytes] : []);
    } catch (error) {
      fail(error instanceof Error ? error : new Error(String(error)));
    }
  });
}
