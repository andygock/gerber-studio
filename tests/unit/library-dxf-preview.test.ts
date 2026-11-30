// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { readDxf } from '../../apps/web/artwork/dxf';
import { useLibraryDxfPreview } from '../../apps/web/library/useLibraryDxfPreview';
import { executeReplacementJob, type ReplacementJob } from '../../apps/web/workers/replacement';

const jobs = vi.hoisted(
  () =>
    [] as {
      job: ReplacementJob;
      signal: AbortSignal;
      resolve: (value: unknown) => void;
      reject: (error: Error) => void;
    }[],
);
vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn(
    (job, signal) => new Promise((resolve, reject) => jobs.push({ job, signal, resolve, reject })),
  ),
}));
afterEach(() => {
  cleanup();
  jobs.length = 0;
});
const pattern = readDxf(readFileSync('tests/fixtures/stencil/windows.dxf', 'utf8'));
const layers = pattern.layers;
const settings = {
  mode: 'nested' as const,
  types: [...new Set(pattern.entities.map((entry) => entry.type))],
};

// A deliberately uncooperative transport resolves after abort; no stale physical-unit result may publish.
it('hides old material immediately and rejects late DXF results after units change', async () => {
  const view = renderHook(
    ({ units }: { units: 'mm' | 'in' }) => useLibraryDxfPreview(pattern, units, layers, settings),
    { initialProps: { units: 'mm' as 'mm' | 'in' } },
  );
  await waitFor(() => expect(jobs).toHaveLength(1));
  view.rerender({ units: 'in' });
  expect(jobs[0]?.signal.aborted).toBe(true);
  expect(view.result.current.geometry).toBeNull();
  await act(async () => {
    const stale = jobs[0];
    if (stale) stale.resolve(executeReplacementJob(stale.job));
  });
  expect(view.result.current.geometry).toBeNull();
  await act(async () => {
    const current = jobs[1];
    if (current) current.resolve(executeReplacementJob(current.job));
  });
  expect(view.result.current.geometry?.areaMm2).toBeCloseTo(48 * 25.4 ** 2, 8);
  expect(view.result.current.busy).toBe(false);
});
it('requires explicit missing units and reports admission failures without old geometry', async () => {
  const view = renderHook(
    ({ units }: { units: '' | 'mm' }) => useLibraryDxfPreview(pattern, units, layers, settings),
    { initialProps: { units: '' as '' | 'mm' } },
  );
  expect(jobs).toHaveLength(0);
  expect(view.result.current.busy).toBe(false);
  view.rerender({ units: 'mm' });
  await act(async () => jobs[0]?.reject(new Error('Selected boundaries touch')));
  expect(view.result.current.error).toBe('Selected boundaries touch');
  expect(view.result.current.geometry).toBeNull();
  view.rerender({ units: '' });
  expect(view.result.current.error).toBeNull();
});
