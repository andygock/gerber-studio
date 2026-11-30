// The transport mock retains late handlers deliberately; dispatcher maths and thread lifecycle are checked separately.
import { resolveShapes, selectionItems } from '@gerber-studio/geometry';
import { describe, expect, it, vi } from 'vitest';
import {
  emptyArtworkHistory,
  recordArtworkEdit,
  replayArtworkEdit,
} from '../../apps/web/artwork/history';
import { newArtworkLayer } from '../../apps/web/artwork/layers';
import { replacementLayer, replayReplacements } from '../../apps/web/artwork/operations';
import {
  defaultAlignment,
  prepareReplacement,
  referenceInstance,
} from '../../apps/web/artwork/replacement';
import {
  type ReplacementTransport,
  replacementInWorker,
} from '../../apps/web/artwork/replacement-worker';
import { defaultGrid } from '../../apps/web/artwork/stencil-grid';
import { executeReplacementJob, type ReplacementJob } from '../../apps/web/workers/replacement';

const square = (width: number) =>
  resolveShapes([{ kind: 'rectangle', centre: { x: 0, y: 0 }, width, height: width }]);
describe('stencil Worker and named operation history', () => {
  it('dispatches actual jobs, ignores stale responses and restores immutable geometry', async () => {
    let terminated = 0;
    const worker: ReplacementTransport = {
      onmessage: null,
      onerror: null,
      terminate: () => {
        terminated++;
      },
      postMessage: ({ requestId, job }) =>
        queueMicrotask(() => {
          worker.onmessage?.({
            data: { requestId: -1, kind: 'error', message: 'Stale' },
          } as MessageEvent);
          worker.onmessage?.({
            data: {
              requestId,
              kind: 'result',
              result: structuredClone(executeReplacementJob(job)),
            },
          } as MessageEvent);
        }),
    };
    const result = await replacementInWorker(
      { kind: 'replay', base: square(2), operations: [] },
      new AbortController().signal,
      () => worker,
    );
    expect(result.areaMm2).toBe(4);
    expect(Object.isFrozen(result.contours)).toBe(true);
    expect(terminated).toBe(1);
  });
  it('terminates cancellation and cannot publish captured late responses', async () => {
    let terminated = 0;
    const worker: ReplacementTransport = {
      onmessage: null,
      onerror: null,
      terminate: () => {
        terminated++;
      },
      postMessage: () => {},
    };
    const abort = new AbortController(),
      job: ReplacementJob = { kind: 'replay', base: square(2), operations: [] };
    const pending = replacementInWorker(job, abort.signal, () => worker),
      late = worker.onmessage;
    abort.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    late?.({ data: { requestId: 1, kind: 'result', result: square(3) } } as MessageEvent);
    expect(terminated).toBe(1);
    await expect(
      replacementInWorker(job, abort.signal, () => {
        throw new Error('Do not start');
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('replays masks and toggles with atomic undo/redo including operation metadata', () => {
    const base = square(2),
      ids = selectionItems(base).map((i) => i.id),
      preview = prepareReplacement({
        base,
        pattern: square(1),
        referenceIds: ids,
        instances: [referenceInstance(ids)],
        alignment: defaultAlignment,
        boundary: null,
        minimumWebMm: 0,
      });
    const operation = {
      id: 'one',
      name: 'Window',
      enabled: true,
      inputGeometry: base,
      recipe: '{}',
      removalMask: preview.removalMask,
      inserted: preview.inserted,
    };
    const original = newArtworkLayer('source', 'Stencil', base),
      modified = replacementLayer(original, [operation], preview.geometry);
    const disabled = { ...operation, enabled: false };
    expect(replayReplacements(base, [disabled])).toBe(base);
    expect(replayReplacements(base, [operation]).areaMm2).toBe(1);
    const history = recordArtworkEdit(
      emptyArtworkHistory,
      'Window',
      [original],
      [modified],
      'source',
      'source',
    );
    const undo = replayArtworkEdit(history, [modified], 'undo');
    expect(undo?.layers[0]?.geometry).toBe(base);
    expect(undo?.layers[0]?.artworkReplacements).toEqual([]);
    const redo = undo && replayArtworkEdit(undo.history, undo.layers, 'redo');
    expect(redo?.layers[0]?.artworkReplacements?.[0]?.name).toBe('Window');
  });
});

it('keeps a progressive Worker alive until completion and ignores progress after abort', async () => {
  const base = square(2);
  const job: ReplacementJob = {
    kind: 'stencilModification',
    progressive: true,
    includeDrawingSample: true,
    current: base,
    input: base,
    baseline: base,
    operations: [],
    adjustId: null,
    recipe: {
      version: 1,
      mode: 'resolved',
      targets: selectionItems(base).map((i) => i.id),
      flashesOnly: false,
      edit: { ...defaultGrid, rows: 2, columns: 2, marginXmm: 0, marginYmm: 0, radiusMm: 0 },
    },
  };
  let requestId = 0;
  const worker: ReplacementTransport = {
    onmessage: null,
    onerror: null,
    terminate: vi.fn(),
    postMessage: (request) => {
      requestId = request.requestId;
    },
  };
  const controller = new AbortController(),
    onPreview = vi.fn();
  const pending = replacementInWorker(job, controller.signal, () => worker, onPreview);
  let visual: unknown;
  const final = executeReplacementJob(job, (value) => {
    visual = value;
  });
  const handler = worker.onmessage;
  handler?.({
    data: { requestId, kind: 'preview', result: structuredClone(visual) },
  } as MessageEvent);
  expect(onPreview).toHaveBeenCalledOnce();
  expect(Object.isFrozen(onPreview.mock.calls[0]?.[0].geometry)).toBe(true);
  const sample = onPreview.mock.calls[0]?.[0].drawingSample;
  expect(sample.areaMm2).toBeCloseTo(2.24, 8);
  expect(Object.isFrozen(sample)).toBe(true);
  expect(worker.terminate).not.toHaveBeenCalled();
  handler?.({
    data: { requestId, kind: 'result', result: structuredClone(final) },
  } as MessageEvent);
  await expect(pending).resolves.toMatchObject({ analysis: expect.any(Object) });
  expect(worker.terminate).toHaveBeenCalledOnce();
  handler?.({ data: { requestId, kind: 'preview', result: visual } } as MessageEvent);
  expect(onPreview).toHaveBeenCalledOnce();
  const cancelled = replacementInWorker(job, controller.signal, () => worker, onPreview);
  const late = worker.onmessage;
  controller.abort();
  await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
  late?.({ data: { requestId, kind: 'preview', result: visual } } as MessageEvent);
  expect(onPreview).toHaveBeenCalledOnce();
});
