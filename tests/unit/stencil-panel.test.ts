// @vitest-environment jsdom
import { resolveExposures, selectionItems } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { previewStencil } from '../../apps/web/artwork/stencil';
import { StencilPanel } from '../../apps/web/viewer/StencilPanel';

vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn((job) =>
    Promise.resolve(previewStencil(job.geometry, job.ids, job.edit)),
  ),
}));
afterEach(cleanup);
const geometry = resolveExposures([
  { polarity: 'dark', shape: { kind: 'rectangle', centre: { x: 0, y: 0 }, width: 4, height: 2 } },
]);
const layer = { id: 'stencil', geometry } as BoardLayer<typeof geometry>;
const ids = selectionItems(geometry).map((i) => i.id);

it('requires an acknowledged preview and invalidates it when settings or owner change', async () => {
  const apply = vi.fn(
      async (_id: string, _owner: typeof geometry, _result: typeof geometry, _name: string) => true,
    ),
    overlay = vi.fn();
  const props = {
    layer,
    ids,
    editing: { disabled: false, onAction: vi.fn(), onStencil: apply },
    onOverlay: overlay,
  };
  const view = render(createElement(StencilPanel, props));
  expect(screen.queryByText('Apply stencil edit')).toBeNull();
  fireEvent.change(screen.getByLabelText('Edge offset (mm)'), { target: { value: '-0.25' } });
  fireEvent.click(screen.getByText('Preview stencil edit'));
  await waitFor(() => expect(screen.getByText('Apply stencil edit')).toBeTruthy());
  fireEvent.click(screen.getByText('Apply stencil edit'));
  await waitFor(() => expect(apply).toHaveBeenCalled());
  expect(apply.mock.calls[0]?.[2].areaMm2).toBeCloseTo(5.25, 8);
  fireEvent.click(screen.getByText('Preview stencil edit'));
  await waitFor(() => expect(screen.getByText('Apply stencil edit')).toBeTruthy());
  fireEvent.change(screen.getByLabelText('Edge offset (mm)'), { target: { value: '-0.1' } });
  expect(screen.queryByText('Apply stencil edit')).toBeNull();
  await act(async () =>
    view.rerender(
      createElement(StencilPanel, {
        ...props,
        layer: { ...layer, geometry: resolveExposures([]) },
      }),
    ),
  );
  expect(screen.queryByText('Apply stencil edit')).toBeNull();
});

it('requires acknowledgement for disappeared openings', async () => {
  render(
    createElement(StencilPanel, {
      layer,
      ids,
      editing: { disabled: false, onAction: vi.fn(), onStencil: vi.fn(async () => true) },
      onOverlay: vi.fn(),
    }),
  );
  fireEvent.change(screen.getByLabelText('Edge offset (mm)'), { target: { value: '-2' } });
  fireEvent.click(screen.getByText('Preview stencil edit'));
  await waitFor(() => expect(screen.getByText('Apply stencil edit')).toBeTruthy());
  expect((screen.getByText('Apply stencil edit') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByLabelText('Accept preview warnings'));
  expect((screen.getByText('Apply stencil edit') as HTMLButtonElement).disabled).toBe(false);
});

it('submits window settings and shows actual coverage before applying', async () => {
  const apply = vi.fn(async () => true);
  render(
    createElement(StencilPanel, {
      layer,
      ids,
      editing: { disabled: false, onAction: vi.fn(), onStencil: apply },
      onOverlay: vi.fn(),
    }),
  );
  fireEvent.change(screen.getByLabelText('Stencil operation'), { target: { value: 'panes' } });
  fireEvent.click(screen.getByText('Preview stencil edit'));
  await waitFor(() => expect(screen.getByText(/Actual paste coverage/)).toBeTruthy());
  fireEvent.click(screen.getByLabelText('Accept preview warnings'));
  fireEvent.click(screen.getByText('Apply stencil edit'));
  await waitFor(() => expect(apply).toHaveBeenCalled());
  expect(apply.mock.calls[0]).toHaveLength(4);
  fireEvent.change(screen.getByLabelText('Bridge width (mm)'), { target: { value: '0.2' } });
  expect(screen.queryByText('Apply stencil edit')).toBeNull();
});
