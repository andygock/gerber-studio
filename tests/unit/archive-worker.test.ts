import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  exportInWorker,
  exportPdfInWorker,
  exportStencilReportInWorker,
} from '../../apps/web/export/worker';
import { extractInWorker } from '../../apps/web/import/archive-worker';

class Transport {
  static latest: Transport;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminated = false;
  constructor() {
    Transport.latest = this;
  }
  postMessage() {}
  terminate() {
    this.terminated = true;
  }
}
afterEach(() => vi.unstubAllGlobals());
describe('archive and export Worker ownership', () => {
  for (const kind of ['archive', 'export', 'pdf', 'report']) {
    const start = (signal: AbortSignal, progress: (message: string) => void) =>
      kind === 'report'
        ? exportStencilReportInWorker(
            { report: { version: 1, rows: [] } as never, project: 'Board', format: 'pdf' },
            signal,
          )
        : kind === 'archive'
          ? extractInWorker(new Uint8Array(), signal, progress)
          : kind === 'pdf'
            ? exportPdfInWorker({ layers: [], options: {} }, signal, progress)
            : exportInWorker(
                {
                  layers: [],
                  options: { format: 'svg', arrangement: 'individual', svg: {}, dxf: {} },
                },
                signal,
                progress,
              );
    it(`${kind} terminates live work on abort and ignores late results`, async () => {
      vi.stubGlobal('Worker', Transport);
      const controller = new AbortController();
      const progress = vi.fn();
      const promise = start(controller.signal, progress);
      const worker = Transport.latest;
      const late = worker.onmessage;
      controller.abort();
      await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
      expect(worker.terminated).toBe(true);
      expect(worker.onmessage).toBeNull();
      late?.({
        data:
          kind === 'archive'
            ? { kind: 'result', entries: [] }
            : { kind: 'result', bytes: new Uint8Array() },
      });
      if (kind !== 'archive') {
        late?.({ data: { kind: 'progress', message: 'Stale PDF export' } });
        expect(progress).not.toHaveBeenCalled();
      }
    });
    it(`${kind} releases work on deserialisation failure`, async () => {
      vi.stubGlobal('Worker', Transport);
      const promise = start(new AbortController().signal, () => {});
      Transport.latest.onmessageerror?.();
      await expect(promise).rejects.toThrow(/could not be read/);
      expect(Transport.latest.terminated).toBe(true);
    });
    it(`${kind} forwards progress then releases the final result`, async () => {
      vi.stubGlobal('Worker', Transport);
      const progress = vi.fn();
      const promise = start(new AbortController().signal, progress);
      Transport.latest.onmessage?.({ data: { kind: 'progress', message: 'Working' } });
      if (kind !== 'report') expect(progress).toHaveBeenCalledWith('Working');
      else expect(progress).not.toHaveBeenCalled();
      Transport.latest.onmessage?.({
        data:
          kind === 'archive'
            ? { kind: 'result', entries: [] }
            : { kind: 'result', bytes: new Uint8Array() },
      });
      await promise;
      expect(Transport.latest.terminated).toBe(true);
    });
  }
});
