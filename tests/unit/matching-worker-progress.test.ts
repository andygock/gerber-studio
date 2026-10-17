import { findPatternMatches, type MatchingResult } from '@gerber-studio/geometry';
import { expect, it, vi } from 'vitest';
import type { MatchingRequest, MatchingResponse } from '../../apps/web/workers/matching.js';

vi.mock('@gerber-studio/geometry', () => ({ findPatternMatches: vi.fn() }));

it('bounds progress traffic per request while preserving completion and incomplete results', async () => {
  const messages: MatchingResponse[] = [];
  const worker = {
    onmessage: null as ((event: MessageEvent<MatchingRequest>) => void) | null,
    postMessage: (message: MatchingResponse) => messages.push(message),
  };
  let now = 0;
  vi.stubGlobal('self', worker);
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const result: MatchingResult = {
    status: 'complete',
    matches: [],
    hypotheses: 0,
    uncertain: 0,
    reason: null,
  };
  try {
    await import('../../apps/web/workers/matching.js');
    vi.mocked(findPatternMatches).mockImplementation((_items, _selected, options) => {
      // A thousand callbacks within one interval must not flood the main thread.
      options.onProgress?.(0);
      for (let i = 1; i < 1000; i++) options.onProgress?.(i / 2000);
      now += 50;
      options.onProgress?.(0.75);
      options.onProgress?.(1);
      return result;
    });
    const request = { requestId: 1, items: [], selected: [], toleranceMm: 0.005 };
    worker.onmessage?.(new MessageEvent<MatchingRequest>('message', { data: request }));
    expect(messages.filter((m) => m.kind === 'progress').map((m) => m.progress)).toEqual([
      0, 0.75, 1,
    ]);
    expect(messages.at(-1)).toMatchObject({ kind: 'result', requestId: 1, result });
    messages.length = 0;
    vi.mocked(findPatternMatches).mockImplementation((_items, _selected, options) => {
      options.onProgress?.(0);
      options.onProgress?.(0.2);
      return { ...result, status: 'incomplete', reason: 'Search work limit reached' };
    });
    worker.onmessage?.(
      new MessageEvent<MatchingRequest>('message', { data: { ...request, requestId: 2 } }),
    );
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({ kind: 'progress', requestId: 2, progress: 0 });
    expect(messages[1]).toMatchObject({
      kind: 'result',
      requestId: 2,
      result: { status: 'incomplete' },
    });
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
