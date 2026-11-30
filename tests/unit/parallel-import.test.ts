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
    const files = [file('a.gbr'), file('b.gbr'), file('c.gbr')];
    const controller = new AbortController();
    const result = importFiles(files, () => 'id', 0, {
      concurrency: 2,
      signal: controller.signal,
      process: (source) =>
        processInWorker(source, controller.signal, progress, () => {
          const worker = new Transport();
          workers.push(worker);
          return worker;
        }),
    });
    await vi.waitFor(() => expect(workers).toHaveLength(2));
    const late = workers.map((worker) => worker.onmessage);
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers.every((worker) => worker.terminate.mock.calls.length === 1)).toBe(true);
    expect(files[2]?.text).not.toHaveBeenCalled();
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
          : processInWorker(source, new AbortController().signal, vi.fn(), () => worker),
    });
    expect(rows.map((row) => row.state)).toEqual(['error', 'ready']);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(worker.onmessageerror).toBeNull();
  });

  it('selects bounded CPU concurrency and rejects invalid requested parallelism', async () => {
    expect([1, 2, 4, 32, NaN].map(importConcurrency)).toEqual([1, 1, 3, 4, 2]);
    await expect(importFiles([], () => 'id', 0, { concurrency: 5 })).rejects.toThrow('1 to 4');
  });
});
