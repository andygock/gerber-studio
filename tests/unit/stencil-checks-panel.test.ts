// @vitest-environment jsdom
import { resolveExposures } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { checkStencil } from '../../apps/web/artwork/stencil-checks';
import { readStencilProfiles } from '../../apps/web/artwork/stencil-profiles';
import { StencilChecksPanel } from '../../apps/web/viewer/StencilChecksPanel';

vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn((job) => Promise.resolve(checkStencil(job.geometry, job.profile))),
}));
afterEach(() => {
  cleanup();
  localStorage.clear();
});
const geometry = resolveExposures([
  {
    polarity: 'dark',
    shape: { kind: 'rectangle', centre: { x: 0, y: 0 }, width: 0.1, height: 0.1 },
  },
]);
const layer = { id: 'checks', geometry } as BoardLayer<typeof geometry>;

it('selects findings, invalidates changed limits and saves a bounded local profile', async () => {
  const onFinding = vi.fn();
  render(createElement(StencilChecksPanel, { layer, onFinding }));
  fireEvent.click(screen.getByText('Run stencil checks'));
  await waitFor(() => expect(screen.getByText('Opening area below limit')).toBeTruthy());
  fireEvent.click(screen.getByText('Opening area below limit'));
  expect(onFinding).toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Minimum opening area (mm²)'), {
    target: { value: '0.1' },
  });
  expect(screen.queryByText('Opening area below limit')).toBeNull();
  fireEvent.change(screen.getByLabelText('Stencil profile name'), {
    target: { value: 'My supplier' },
  });
  fireEvent.click(screen.getByText('Save stencil profile'));
  expect(readStencilProfiles()['My supplier']?.minimumAreaMm2).toBe(0.1);
  localStorage.setItem('gerber-studio.stencil-profiles.v1', '{"invalid":{"minimumWebMm":"bad"}}');
  expect(readStencilProfiles()).toEqual({});
});
