// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import type { GeometryDocument } from '@gerber-studio/geometry';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { DxfSimplifyDialog } from '../../apps/web/artwork/DxfSimplifyDialog';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

const delayed = vi.hoisted(() => ({ hold: false, release: null as null | (() => void) }));
vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn(async (job) => {
    if (delayed.hold)
      return new Promise((resolve) => {
        delayed.release = () => resolve(executeReplacementJob(job));
      });
    return executeReplacementJob(job);
  }),
}));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
});
afterEach(() => {
  cleanup();
  delayed.hold = false;
  delayed.release = null;
});
async function load() {
  const text = readFileSync('tests/fixtures/dxf-simplification/grid.dxf', 'utf8');
  const file = new File([text], 'grid.dxf');
  Object.defineProperty(file, 'text', { value: async () => text });
  fireEvent.change(screen.getByLabelText('Open DXF'), { target: { files: [file] } });
  await screen.findByText('Preview simplified DXF');
}
it('previews independent linework and invalidates downloads on changed settings', async () => {
  render(createElement(DxfSimplifyDialog, { onClose: vi.fn(), onImport: vi.fn(() => true) }));
  await load();
  fireEvent.click(screen.getByText('Preview simplified DXF'));
  await screen.findByText(/8 entities · 6.000 × 8.000/);
  fireEvent.click(screen.getByLabelText('Unique cutting edges'));
  expect((screen.getByText('Download simplified DXF') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText('Preview simplified DXF'));
  await screen.findByText(/16 entities .*4 duplicate edges removed/);
});
it('imports selected circles as openings while strict touching-boundary admission still fails', async () => {
  const imported = vi.fn((_geometry: GeometryDocument, _name: string) => true);
  render(createElement(DxfSimplifyDialog, { onClose: vi.fn(), onImport: imported }));
  await load();
  fireEvent.click(screen.getByText('Add material as new layer'));
  await screen.findByText(/boundaries cross or touch/);
  expect(imported).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('LWPOLYLINE (4)'));
  fireEvent.change(screen.getByLabelText('DXF boundary interpretation'), {
    target: { value: 'openings' },
  });
  await act(async () => fireEvent.click(screen.getByText('Add material as new layer')));
  await waitFor(() => expect(imported).toHaveBeenCalled());
  const geometry = imported.mock.calls[0]?.[0] as unknown as {
    areaMm2: number;
    components: number;
  };
  expect(geometry.areaMm2).toBeCloseTo(Math.PI, 8);
  expect(geometry.components).toBe(4);
});

it('previews the explicit outside perimeter without consuming independent circles', async () => {
  render(createElement(DxfSimplifyDialog, { onClose: vi.fn(), onImport: vi.fn(() => true) }));
  await load();
  fireEvent.click(screen.getByLabelText('Outside perimeter of selected polylines'));
  fireEvent.click(screen.getByText('Preview simplified DXF'));
  await screen.findByText(/5 entities · 6.000 × 8.000/);
});

it('discards a late Worker preview after units change', async () => {
  render(createElement(DxfSimplifyDialog, { onClose: vi.fn(), onImport: vi.fn(() => true) }));
  await load();
  delayed.hold = true;
  fireEvent.click(screen.getByText('Preview simplified DXF'));
  await waitFor(() => expect(delayed.release).not.toBeNull());
  fireEvent.change(screen.getByLabelText('DXF drawing units'), { target: { value: 'in' } });
  await act(async () => delayed.release?.());
  expect(screen.queryByText(/8 entities ·/)).toBeNull();
  expect((screen.getByText('Download simplified DXF') as HTMLButtonElement).disabled).toBe(true);
});
