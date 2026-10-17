// @vitest-environment jsdom
import { resolveExposures, selectionItems } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { StencilPanel } from '../../apps/web/viewer/StencilPanel';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn(async (job) => executeReplacementJob(job)),
}));
afterEach(cleanup);
it('exposes routine controls directly and applies through the immutable replacement transaction', async () => {
  const geometry = resolveExposures([
    { polarity: 'dark', shape: { kind: 'rectangle', width: 4, height: 2, centre: { x: 0, y: 0 } } },
  ]);
  const layer = { id: 'modern-workspace', geometry } as BoardLayer<typeof geometry>;
  const apply = vi.fn(async () => true);
  render(
    createElement(StencilPanel, {
      layer,
      ids: selectionItems(geometry).map((i) => i.id),
      active: false,
      editing: { disabled: false, onAction: vi.fn(), onReplacement: apply },
      onOverlay: vi.fn(),
    }),
  );
  for (const view of ['edit', 'targets', 'profile', 'copper', 'notes', 'orientation']) {
    expect(
      document.querySelector(`[data-stencil-view="${view}"]`)?.querySelector('details,summary'),
    ).toBeNull();
  }
  expect(screen.queryByLabelText('Stencil operation')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Targets' }));
  fireEvent.click(screen.getByRole('button', { name: 'Review selected openings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.click(screen.getByRole('button', { name: 'Preview aperture modification' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Apply aperture modification' })).toBeTruthy(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Apply aperture modification' }));
  await waitFor(() => expect(apply).toHaveBeenCalledOnce());
  expect(apply.mock.calls[0]).toEqual(expect.arrayContaining(['modern-workspace', geometry]));
});
