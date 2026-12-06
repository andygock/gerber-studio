import { readFileSync } from 'node:fs';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it, vi } from 'vitest';
import { type ImportFile, importConcurrency, importFiles } from '../../apps/web/import/board';
import { processInWorker, type WorkerTransport } from '../../apps/web/import/worker';
import type { WorkerRequest, WorkerResponse } from '../../apps/web/workers/protocol';

const mm = readFileSync('tests/fixtures/gerber/f005-layer-mm-rectangle.gbr', 'utf8');
const inch = readFileSync('tests/fixtures/gerber/f006-layer-inch-circle.gbr', 'utf8');
const file = (name: string, source = mm, size = source.length): ImportFile => ({
  name,
  size,
  text: vi.fn(async () => source),
});

describe('bounded parallel imports', () => {
  it('reports ordered wall-clock phases for each file, including time in the batch and file queues', async () => {
    let now = 10;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      const layers = await importFiles(
        [4, 7].map((readMs, index) => ({
          ...file(`layer-${index}.gbr`),
          text: async () => {
            now += readMs;
            return mm;
          },
        })),
        () => 'id',
        0,
        {
          batchTiming: { requestedAt: 0, startedAt: 3 },
          process: async (source) => {
            const readyAt = now + 2;
            const finishedAt = readyAt + 11;
            now = finishedAt + 4;
            return {
              ...interpretGerber(source),
              processingMs: 10,
              workerTiming: { readyAt, finishedAt },
            };
          },
        },
      );
      expect(layers.map((layer) => layer.loadTiming?.totalMs)).toEqual([31, 55]);
      expect(
        layers[0]?.loadTiming?.phases.map(({ label, durationMs }) => [label, durationMs]),
      ).toEqual([
        ['Batch queue', 3],
        ['Batch preparation', 7],
        ['File queue', 0],
        ['Read and decode', 4],
        ['Worker startup', 2],
        ['Send source', 1],
        ['Process Gerber', 10],
        ['Receive result', 4],
        ['Prepare layer', 0],
      ]);
      expect(
        layers[1]?.loadTiming?.phases.find(({ label }) => label === 'File queue')?.durationMs,
      ).toBe(21);
    } finally {
      clock.mockRestore();
    }
  });

  it('limits active jobs and preserves duplicate names, IDs, colours, order and approved physical alignment', async () => {
    const files = [file('same.gbr'), file('inch.gbr', inch), file('same.gbr')];
    const started: number[] = [],
      release = new Map<number, () => void>(),
      settled: number[] = [];
    let id = 0,
      active = 0,
      peak = 0;
    const result = importFiles(files, () => `layer-${id++}`, 0, {
      concurrency: 2,
      process: async (source, _file, index) => {
        started.push(index);
        peak = Math.max(peak, ++active);
        await new Promise<void>((resolve) => release.set(index, resolve));
        active--;
        return interpretGerber(source);
      },
      onSettled: (_completed, _total, index) => settled.push(index),
    });
    await vi.waitFor(() => expect(started).toEqual([0, 1]));
    release.get(1)?.();
    await vi.waitFor(() => expect(started).toEqual([0, 1, 2]));
    release.get(2)?.();
    await vi.waitFor(() => expect(settled).toEqual([1, 2]));
    release.get(0)?.();
    const layers = await result;
    expect(peak).toBe(2);
    expect(settled).toEqual([1, 2, 0]);
    expect(layers.map((layer) => layer.id)).toEqual(['layer-0', 'layer-1', 'layer-2']);
    expect(layers.map((layer) => layer.sourceName)).toEqual(['same.gbr', 'inch.gbr', 'same.gbr']);
    expect(layers.map((layer) => layer.colour)).toEqual(['#8ee1bf', '#e5bc74', '#8ab6ed']);
    expect(layers[0]?.geometry?.areaMm2).toBe(24);
    expect(layers[1]?.geometry?.areaMm2).toBeCloseTo(Math.PI * 2.54 ** 2, 9);
    expect(layers[0]?.boundsMm).toEqual({ min: { x: 22.4, y: 10.7 }, max: { x: 28.4, y: 14.7 } });
    const circle = layers[1]?.geometry?.contours[0];
    expect(circle?.kind === 'circle' && circle.centre).toEqual({ x: 25.4, y: 12.7 });
  });

  it('reserves byte/row limits before reads and retains failures without losing successful neighbours', async () => {
    const files = Array.from({ length: 10 }, (_, index) => file(`${index}.gbr`, mm, 1_000_000));
    const layers = await importFiles(files, () => 'id', 0, { concurrency: 4 });
    expect(layers.slice(0, 8).every((layer) => layer.state === 'ready')).toBe(true);
    expect(layers.slice(8).every((layer) => layer.diagnostics[0]?.code === 'RESOURCE_LIMIT')).toBe(
      true,
    );
    expect(files[8]?.text).not.toHaveBeenCalled();
    const rowFiles = [
      file('ok.gbr'),
      {
        ...file('bad.gbr'),
        text: vi.fn(async () => {
          throw new Error('Read failed');
        }),
      },
      file('overflow.gbr'),
    ];
    const rows = await importFiles(rowFiles, () => 'id', 30, { concurrency: 4 });
    expect(rows.map((layer) => layer.state)).toEqual(['ready', 'error', 'error']);
    expect(rows[1]?.diagnostics[0]?.code).toBe('READ_FAILED');
    expect(rows[2]?.diagnostics[0]?.code).toBe('RESOURCE_LIMIT');
    expect(rowFiles[2]?.text).not.toHaveBeenCalled();
  });

  it('terminates all active Gerber Workers, stops queued jobs and ignores late messages on cancellation', async () => {
    class Transport implements WorkerTransport {
      onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      terminate = vi.fn();
      postMessage(_message: WorkerRequest) {}
    }
    const workers: Transport[] = [],
      progress = vi.fn();
    const files = Array.from({ length: 9 }, (_, index) => file(`${index}.gbr`));
    const controller = new AbortController();
    const result = importFiles(files, () => 'id', 0, {
      concurrency: importConcurrency(16),
      signal: controller.signal,
      process: (source) =>
        processInWorker(source, controller.signal, progress, () => {
          const worker = new Transport();
          workers.push(worker);
          return worker;
        }),
    });
    await vi.waitFor(() => expect(workers).toHaveLength(8));
    const late = workers.map((worker) => worker.onmessage);
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers.every((worker) => worker.terminate.mock.calls.length === 1)).toBe(true);
    expect(files[8]?.text).not.toHaveBeenCalled();
    for (const message of late)
      message?.({ data: { kind: 'progress', message: 'Late' } } as MessageEvent<WorkerResponse>);
    expect(progress).not.toHaveBeenCalled();
  });

  it('settles an unreadable worker response and keeps its successful sibling', async () => {
    const worker: WorkerTransport = {
      onmessage: null,
      onerror: null,
      onmessageerror: null,
      terminate: vi.fn(),
      postMessage() {
        queueMicrotask(() => this.onmessageerror?.(new MessageEvent('messageerror')));
      },
    };
    const rows = await importFiles([file('bad.gbr'), file('good.gbr')], () => 'id', 0, {
      process: (source, _, index) =>
        index
          ? Promise.resolve(interpretGerber(source))
          : processInWorker(source, new AbortController().signal, vi.fn(), () => {
              queueMicrotask(() =>
                worker.onmessage?.(
                  new MessageEvent('message', { data: { kind: 'ready' as const } }),
                ),
              );
              return worker;
            }),
    });
    expect(rows.map((row) => row.state)).toEqual(['error', 'ready']);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(worker.onmessageerror).toBeNull();
  });

  it('selects bounded CPU concurrency and rejects invalid requested parallelism', async () => {
    expect([1, 2, 4, 8, 9, 16, NaN].map((cores) => importConcurrency(cores))).toEqual([
      1, 1, 3, 7, 8, 8, 2,
    ]);
    expect(importConcurrency(32, 2)).toBe(2);
    await expect(importFiles([], () => 'id', 0, { concurrency: 9 })).rejects.toThrow('1 to 8');
  });
});

it('retries silent startup once and sends only to a ready worker', async () => {
  vi.useFakeTimers();
  const workers: WorkerTransport[] = [];
  const controller = new AbortController();
  try {
    const pending = processInWorker(mm, controller.signal, vi.fn(), () => {
      const worker = { onmessage: null, onerror: null, terminate: vi.fn(), postMessage: vi.fn() };
      workers.push(worker);
      return worker;
    });
    const stale = workers[0]?.onmessage;
    vi.advanceTimersByTime(30000);
    const ready = new MessageEvent('message', { data: { kind: 'ready' as const } });
    stale?.(ready);
    expect(workers[0]?.postMessage).not.toHaveBeenCalled();
    expect(workers[0]?.terminate).toHaveBeenCalledOnce();
    const current = workers[1];
    expect(current?.postMessage).not.toHaveBeenCalled();
    current?.onmessage?.(ready);
    current?.onmessage?.(ready);
    vi.advanceTimersByTime(60000);
    expect(current?.postMessage).toHaveBeenCalledExactlyOnceWith({ source: mm });
    expect(current?.terminate).not.toHaveBeenCalled();
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  } finally {
    vi.useRealTimers();
  }
});
