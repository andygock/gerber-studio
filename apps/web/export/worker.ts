import type { PdfOptions } from '@gerber-studio/exporter-pdf';
import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { abortError } from '../import/worker';
import type { BatchOptions } from './batch';
export interface BatchRequest {
  layers: readonly BoardLayer<GeometryDocument>[];
  options: BatchOptions;
}
// Single-file and ZIP jobs use the same transport/cancellation ownership, but keep distinct settings contracts.
export interface PdfRequest {
  kind: 'pdf';
  layers: readonly BoardLayer<GeometryDocument>[];
  options: PdfOptions;
}
export interface StencilReportRequest {
  readonly kind: 'stencilReport';
  readonly report: import('../artwork/stencil-report').PortableStencilReport;
  readonly project: string;
  readonly format: 'csv' | 'pdf';
}
export type ExportRequest = BatchRequest | PdfRequest | StencilReportRequest;
export function exportStencilReportInWorker(
  request: Omit<StencilReportRequest, 'kind'>,
  signal: AbortSignal,
): Promise<Uint8Array> {
  return runExportWorker({ kind: 'stencilReport', ...request }, signal, () => {});
}
export type BatchResponse =
  | { kind: 'progress'; message: string }
  | { kind: 'result'; bytes: Uint8Array }
  | { kind: 'error'; message: string };
// Export a supplied snapshot off-thread; termination interrupts paths, async PDF serialisation and ZIP packing.
export function exportInWorker(
  request: BatchRequest,
  signal: AbortSignal,
  progress: (message: string) => void,
): Promise<Uint8Array> {
  return runExportWorker(request, signal, progress);
}
export function exportPdfInWorker(
  request: Omit<PdfRequest, 'kind'>,
  signal: AbortSignal,
  progress: (message: string) => void,
): Promise<Uint8Array> {
  return runExportWorker({ kind: 'pdf', ...request }, signal, progress);
}
function runExportWorker(
  request: ExportRequest,
  signal: AbortSignal,
  progress: (message: string) => void,
): Promise<Uint8Array> {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/export.ts', import.meta.url), { type: 'module' });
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
      reject(new Error(event.message || 'Export worker failed.'));
    };
    worker.onmessageerror = () => {
      clean();
      reject(new Error('Export response could not be read.'));
    };
    worker.onmessage = (event: MessageEvent<BatchResponse>) => {
      // Captured handlers or queued progress after cancellation must not overwrite a newer job's status.
      if (settled) return;
      const response = event.data;
      if (response.kind === 'progress') progress(response.message);
      else if (response.kind === 'error') {
        clean();
        reject(new Error(response.message));
      } else {
        clean();
        resolve(response.bytes);
      }
    };
    try {
      worker.postMessage(request);
    } catch (error) {
      clean();
      reject(error);
    }
  });
}
