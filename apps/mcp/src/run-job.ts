import { Worker } from 'node:worker_threads';
import type { Jobs, Reply } from './project-worker.js';

export async function runJob<K extends keyof Jobs>(
  kind: K,
  input: Jobs[K]['input'],
  signal: AbortSignal,
  transferList: ArrayBuffer[] = [],
): Promise<Jobs[K]['output']> {
  signal.throwIfAborted();
  const worker = new Worker(new URL('./project-worker.js', import.meta.url), {
    workerData: { kind, input },
    transferList,
    stdout: true,
    stderr: true,
  });
  worker.stdout.pipe(process.stderr, { end: false });
  worker.stderr.pipe(process.stderr, { end: false });
  let cancel = () => {};
  try {
    const reply = await new Promise<Reply<Jobs[K]['output']>>((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', () => reject(new Error('The project worker exited before replying.')));
    });
    signal.throwIfAborted();
    if ('error' in reply) throw new Error(reply.error);
    return reply.result;
  } finally {
    signal.removeEventListener('abort', cancel);
    await worker.terminate();
  }
}
