import { exportBatch } from '../export/batch';
import type { BatchResponse, ExportRequest } from '../export/worker';

self.onmessage = async (event: MessageEvent<ExportRequest>) => {
  const send = (response: BatchResponse) => self.postMessage(response);
  try {
    const request = event.data;
    let bytes: Uint8Array;
    if ('kind' in request && request.kind === 'stencilReport') {
      const { stencilReportCsv, reportLines } = await import('../artwork/stencil-report');
      if (
        request.report.version !== 1 ||
        request.report.rows.length > 1000 ||
        request.project.length > 500
      )
        throw new Error('Invalid report snapshot.');
      if (request.format === 'csv') bytes = stencilReportCsv(request.report, request.project);
      else {
        const { exportTextReport } = await import('@gerber-studio/exporter-pdf');
        bytes = await exportTextReport(
          'Stencil modification report',
          reportLines(request.report, request.project),
        );
      }
      if (bytes.length > 8000000) throw new Error('Report exceeds 8 MB.');
    } else if ('kind' in request && request.kind === 'centroidMap') {
      const { layers, points, sourceName, side } = request;
      if (request.format === 'pdf') {
        const { exportCentroidMapPdf } = await import('../pick-and-place/map-print');
        bytes = await exportCentroidMapPdf(
          layers,
          points,
          sourceName,
          side,
          request.pdf,
          request.layout,
        );
      } else {
        const { exportCentroidMapSvg } = await import('../pick-and-place/map-svg');
        bytes = new TextEncoder().encode(
          exportCentroidMapSvg(layers, points, sourceName, side, request.layout),
        );
      }
    } else if ('kind' in request && request.kind === 'svg') {
      const { exportSvgLayers } = await import('@gerber-studio/exporter-svg');
      const { validateSvgExport } = await import('../artwork/svg-wasm');
      const source = exportSvgLayers(request.layers, request.options);
      await validateSvgExport(source);
      bytes = new TextEncoder().encode(source);
    } else if ('kind' in request) {
      send({ kind: 'progress', message: 'Exporting vector PDF' });
      const { exportPdfLayers } = await import('@gerber-studio/exporter-pdf');
      // The application printing policy also applies at the Worker boundary, independently of modal defaults.
      bytes = await exportPdfLayers(request.layers, { ...request.options, appearance: 'black' });
    } else {
      const checkSvg =
        request.options.format === 'svg'
          ? (await import('../artwork/svg-wasm')).validateSvgExport
          : undefined;
      bytes = await exportBatch(
        request.layers,
        request.options,
        (message) => send({ kind: 'progress', message }),
        checkSvg,
      );
    }
    // Transfer the finished PDF/ZIP buffer back without cloning; no subsequent work reuses this buffer.
    self.postMessage({ kind: 'result', bytes }, { transfer: [bytes.buffer] });
  } catch (error) {
    send({ kind: 'error', message: error instanceof Error ? error.message : 'Export failed.' });
  }
};
