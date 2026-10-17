// @vitest-environment jsdom

import { resolveExposures } from '@gerber-studio/geometry';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { defaultProfileSnapshot } from '../../apps/web/artwork/stencil-analysis';
import { emptyLibrary } from '../../apps/web/library/model';
import { loadLibrary, saveLibrary } from '../../apps/web/library/repository';
import { StencilRecipeLibrary } from '../../apps/web/viewer/StencilRecipeLibrary';

vi.mock('../../apps/web/library/repository', () => ({
  loadLibrary: vi.fn(),
  saveLibrary: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it('saves customer recipes and copies immutable revisions for explicit use', async () => {
  const empty = emptyLibrary(),
    geometry = resolveExposures([
      { polarity: 'dark', shape: { kind: 'circle', radius: 1, centre: { x: 0, y: 0 } } },
    ]);
  vi.mocked(loadLibrary).mockResolvedValue(empty);
  vi.mocked(saveLibrary).mockImplementation(async (_, next) => ({ ...next, generation: 1 }));
  const use = vi.fn();
  render(
    createElement(StencilRecipeLibrary, {
      template: {
        version: 1,
        edit: { kind: 'area', reductionPercent: 10 },
        frame: { axes: 'local', angleDegrees: 0 },
        profile: defaultProfileSnapshot,
        customer: '',
        family: '',
      },
      example: geometry,
      onUse: use,
    }),
  );
  await waitFor(() =>
    expect(screen.getByText('Save current stencil recipe').hasAttribute('disabled')).toBe(false),
  );
  fireEvent.change(screen.getByLabelText('Recipe customer'), { target: { value: 'Customer A' } });
  fireEvent.change(screen.getByLabelText('Recipe package family'), { target: { value: 'QFN' } });
  fireEvent.click(screen.getByText('Save current stencil recipe'));
  await waitFor(() => expect(screen.getByText('Use saved stencil recipe')).toBeTruthy());
  fireEvent.click(screen.getByRole('button', { name: 'Favourite Stencil recipe' }));
  expect(
    screen.getByRole('button', { name: 'Favourite Stencil recipe' }).getAttribute('aria-pressed'),
  ).toBe('true');
  fireEvent.click(screen.getByText('Use saved stencil recipe'));
  expect(use.mock.calls[0]?.[0].family).toBe('QFN');
  fireEvent.click(screen.getByText('Edit recipe details'));
  fireEvent.change(screen.getByLabelText('Saved recipe notes'), { target: { value: 'new notes' } });
  fireEvent.click(screen.getByText('Save stencil recipe revision'));
  await waitFor(() => expect(saveLibrary).toHaveBeenCalledTimes(2));
  expect(vi.mocked(saveLibrary).mock.calls[1]?.[1].entries[0]?.revisions).toHaveLength(2);
  expect(vi.mocked(saveLibrary).mock.calls[1]?.[1].entries[0]?.revisions[0]?.notes).toBe('');
});
