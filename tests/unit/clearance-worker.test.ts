// @vitest-environment jsdom
import type { GeometryDocument } from '@gerber-studio/geometry';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { clearanceInWorker } from '../../apps/web/viewer/clearance-worker.js';
import type { InspectPick } from '../../apps/web/viewer/inspection.js';
import { useClearance } from '../../apps/web/viewer/useClearance.js';

const geometry: GeometryDocument = {
  shapes: [],
  contours: [],
  boundsMm: null,
  areaMm2: 0,
  components: 0,
  holes: 0,
  toleranceMm: 0.005,
  approximated: false,
};
const result = {
  a: { x: 0, y: 0 },
  b: { x: 2, y: 0 },
  distance: 2,
  relation: 'gap',
  uncertaintyMm: 0.000002,
};
const workers: FakeWorker[] = [];
class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror = null;
  terminate = vi.fn();
  postMessage = vi.fn();
  constructor() {
    workers.push(this);
  }
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  workers.length = 0;
});
it('terminates clearance work on cancellation and on success', async () => {
  vi.stubGlobal('Worker', FakeWorker);
  const controller = new AbortController();
  const promise = clearanceInWorker(geometry, geometry, controller.signal);
  const rejected = expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  controller.abort();
  await rejected;
  expect(workers[0]?.terminate).toHaveBeenCalledOnce();
  const successful = clearanceInWorker(geometry, geometry, new AbortController().signal);
  workers[1]?.onmessage?.({ data: { result } });
  await expect(successful).resolves.toEqual(result);
  expect(workers[1]?.terminate).toHaveBeenCalledOnce();
});
it('discards a late result after targets are cleared', async () => {
  vi.stubGlobal('Worker', FakeWorker);
  const pick = { geometry } as InspectPick;
  const targets = [
    { point: { x: 0, y: 0 }, label: 'A', pick },
    { point: { x: 2, y: 0 }, label: 'B', pick },
  ];
  const hook = renderHook(({ targets }) => useClearance(true, targets), {
    initialProps: { targets },
  });
  await waitFor(() => expect(hook.result.current.busy).toBe(true));
  const late = workers[0]?.onmessage;
  hook.rerender({ targets: [] });
  await act(async () => {
    late?.({ data: { result } });
  });
  expect(hook.result.current.result).toBeNull();
  expect(hook.result.current.busy).toBe(false);
  expect(workers[0]?.terminate).toHaveBeenCalled();
});
