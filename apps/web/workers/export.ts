import { exportBatch } from '../export/batch';
import type { BatchRequest, BatchResponse } from '../export/worker';

self.onmessage = (event: MessageEvent<BatchRequest>) => {
  const send = (response: BatchResponse) => self.postMessage(response);
  try {
    const bytes = exportBatch(event.data.layers, event.data.options, (message) =>
      send({ kind: 'progress', message }),
    );
    // Transfer the finished ZIP buffer back without cloning; no subsequent work reuses this buffer.
    self.postMessage({ kind: 'result', bytes }, { transfer: [bytes.buffer] });
  } catch (error) {
    send({ kind: 'error', message: error instanceof Error ? error.message : 'Export failed.' });
  }
};
