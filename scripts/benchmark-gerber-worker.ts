import { parentPort } from 'node:worker_threads';
import type { WorkerRequest, WorkerResponse } from '../apps/web/workers/protocol';

if (!parentPort) throw new Error('Expected a benchmark worker thread.');
const port = parentPort;
const scope = {
  onmessage: undefined as ((event: { data: WorkerRequest }) => void) | undefined,
  postMessage: (message: WorkerResponse) => port.postMessage(message),
};

// Supply the dedicated Worker interface before loading the app's Gerber endpoint.
Object.assign(globalThis, { self: scope });
port.on('message', (data: WorkerRequest) => scope.onmessage?.({ data }));
void import('../apps/web/workers/gerber');
