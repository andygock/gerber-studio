import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { gerberOptions } from '../import/config';
import type { WorkerRequest, WorkerResponse } from './protocol';

// This endpoint owns CPU work only; file reading, board publication and cancellation live in the web adapter.
const scope = self as unknown as {
  postMessage(message: WorkerResponse): void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};
scope.onmessage = (event) => {
  const start = performance.now();
  let lastSent = -Infinity;
  try {
    const interpretation = interpretGerber(event.data.source, gerberOptions, (progress) => {
      const now = performance.now();
      // Group transitions can occur thousands of times per second. Sample the
      // current progress synchronously since timers cannot run during interpretation.
      if (now - lastSent >= 100) {
        scope.postMessage({
          kind: 'progress',
          message: `${progress.stage}: ${progress.completed.toLocaleString('en-AU')}/${progress.total.toLocaleString('en-AU')}`,
          progress,
        });
        lastSent = now;
      }
    });
    const finished = performance.now();
    scope.postMessage({
      kind: 'result',
      interpretation,
      processingMs: finished - start,
      finishedAt: performance.timeOrigin + finished,
    });
  } catch (error) {
    scope.postMessage({
      kind: 'error',
      message: error instanceof Error ? error.message : 'Worker processing failed.',
    });
  }
};
scope.postMessage({ kind: 'ready' });
