import { exportBatch } from '../export/batch';
import type { BatchResponse, ExportRequest } from '../export/worker';

self.onmessage = async (event: MessageEvent<ExportRequest>) => {
  const send = (response: BatchResponse) => self.postMessage(response);
  try {
    const request = event.data;
    let bytes: Uint8Array;
    if ('kind' in request) {
      send({ kind: 'progress', message: 'Exporting vector PDF' });
      const { exportPdfLayers } = await import('@gerber-studio/exporter-pdf');
      // The application printing policy also applies at the Worker boundary, independently of modal defaults.
      bytes = await exportPdfLayers(request.layers, { ...request.options, appearance: 'black' });
    } else {
      bytes = await exportBatch(request.layers, request.options, (message) =>
        send({ kind: 'progress', message }),
      );
    }
    // Transfer the finished PDF/ZIP buffer back without cloning; no subsequent work reuses this buffer.
    self.postMessage({ kind: 'result', bytes }, { transfer: [bytes.buffer] });
  } catch (error) {
    send({ kind: 'error', message: error instanceof Error ? error.message : 'Export failed.' });
  }
};
