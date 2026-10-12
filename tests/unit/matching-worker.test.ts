import type { MatchingResult } from '@gerber-studio/geometry';
import { describe, expect, it } from 'vitest';
import { type MatchingTransport, searchInWorker } from '../../apps/web/viewer/matching-worker.js';
import {
  applySelection,
  selectionOperation,
  selectionRectangle,
} from '../../apps/web/viewer/selection.js';
import type { MatchingRequest } from '../../apps/web/workers/matching.js';

describe('selection operations and matching transport', () => {
  it('uses Ctrl precedence and consistent marquee directions', () => {
    expect(selectionOperation({ shiftKey: true, ctrlKey: true })).toBe('toggle');
    expect(applySelection(['a', 'b'], ['b', 'c'], 'toggle')).toEqual(['a', 'c']);
    expect(applySelection(['a'], [], 'add')).toEqual(['a']);
    expect(applySelection(['a'], [], 'replace')).toEqual([]);
    expect(selectionRectangle({ x: 4, y: -1 }, { x: -2, y: 5 })).toEqual({
      min: { x: -2, y: -1 },
      max: { x: 4, y: 5 },
    });
  });
  it('ignores responses for other requests and terminates once on success', async () => {
    let terminated = 0;
    const result: MatchingResult = {
      status: 'complete',
      matches: [],
      uncertain: 0,
      hypotheses: 1,
      reason: null,
    };
    const worker: MatchingTransport = {
      onmessage: null,
      onerror: null,
      terminate: () => {
        terminated++;
      },
      postMessage: (request) =>
        queueMicrotask(() => {
          worker.onmessage?.({
            data: { requestId: request.requestId + 1, kind: 'error', message: 'Stale' },
          } as MessageEvent);
          worker.onmessage?.({
            data: { requestId: request.requestId, kind: 'result', result, processingMs: 2 },
          } as MessageEvent);
        }),
    };
    expect(
      await searchInWorker(
        [],
        [],
        0.005,
        new AbortController().signal,
        () => {},
        () => worker,
      ),
    ).toMatchObject({ status: 'complete', processingMs: 2 });
    expect(terminated).toBe(1);
    expect(worker.onmessage).toBeNull();
  });
  it('aborts and discards even a captured late result handler', async () => {
    let terminated = 0,
      request: MatchingRequest | null = null;
    const worker: MatchingTransport = {
      onmessage: null,
      onerror: null,
      terminate: () => {
        terminated++;
      },
      postMessage: (r) => {
        request = r;
      },
    };
    const abort = new AbortController(),
      pending = searchInWorker(
        [],
        [],
        0.005,
        abort.signal,
        () => {},
        () => worker,
      );
    const late = worker.onmessage;
    abort.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    if (request)
      late?.({
        data: { requestId: (request as MatchingRequest).requestId, kind: 'error', message: 'Late' },
      } as MessageEvent);
    expect(terminated).toBe(1);
    await expect(
      searchInWorker(
        [],
        [],
        0.005,
        abort.signal,
        () => {},
        () => {
          throw new Error('Must not create');
        },
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('cleans up a failed postMessage', async () => {
    let terminated = 0;
    const worker: MatchingTransport = {
      onmessage: null,
      onerror: null,
      terminate: () => {
        terminated++;
      },
      postMessage: () => {
        throw new Error('Clone failed');
      },
    };
    await expect(
      searchInWorker(
        [],
        [],
        0.005,
        new AbortController().signal,
        () => {},
        () => worker,
      ),
    ).rejects.toThrow('Clone failed');
    expect(terminated).toBe(1);
  });
});
