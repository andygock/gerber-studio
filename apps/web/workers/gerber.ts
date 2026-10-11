import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { gerberOptions } from '../import/config';
import type { WorkerRequest, WorkerResponse } from './protocol';

const scope = self as unknown as {
  postMessage(message: WorkerResponse): void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};
scope.onmessage = (event) => {
  scope.postMessage({ kind: 'progress', message: 'Parsing and resolving geometry' });
  const start = performance.now();
  try {
    const interpretation = interpretGerber(event.data.source, gerberOptions);
    scope.postMessage({ kind: 'result', interpretation, processingMs: performance.now() - start });
  } catch (error) {
    scope.postMessage({
      kind: 'error',
      message: error instanceof Error ? error.message : 'Worker processing failed.',
    });
  }
};
