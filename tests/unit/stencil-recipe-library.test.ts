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
  subscribeLibrary: () => () => {},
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
  vi.mocked(loadLibrary)
    .mockRejectedValueOnce(new Error('Storage unavailable'))
    .mockResolvedValue(empty);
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
  fireEvent.click(await screen.findByRole('button', { name: 'Retry loading recipes' }));
  await waitFor(() =>
    expect(screen.getByText('Save current stencil recipe').hasAttribute('disabled')).toBe(false),
  );
  expect(screen.queryByRole('button', { name: 'Retry loading recipes' })).toBeNull();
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

it.each(['keyboard', 'click'])(
  'bypasses recipe deletion confirmation with Shift via %s',
  async (via) => {
    const geometry = resolveExposures([
      { polarity: 'dark', shape: { kind: 'circle', radius: 1, centre: { x: 0, y: 0 } } },
    ]);
    const template = {
      version: 1,
      edit: { kind: 'area', reductionPercent: 10 },
      frame: { axes: 'local', angleDegrees: 0 },
      profile: defaultProfileSnapshot,
      customer: '',
      family: '',
    } as const;
    const revision = {
      id: 'revision',
      name: 'Stencil recipe',
      notes: '',
      tags: [],
      created: '2026-11-28T00:00:00Z',
      geometry,
      anchor: { x: 0, y: 0 },
      stencil: template,
    };
    vi.mocked(loadLibrary).mockResolvedValue({
      ...emptyLibrary(),
      entries: [{ id: 'recipe', current: revision.id, revisions: [revision] }],
    });
    vi.mocked(saveLibrary).mockImplementation(async (_, next) => ({ ...next, generation: 1 }));
    render(createElement(StencilRecipeLibrary, { template, example: geometry, onUse: vi.fn() }));
    const select = await screen.findByRole('option', { name: /Stencil recipe/ });
    fireEvent.change(screen.getByLabelText('Saved stencil recipe'), {
      target: { value: (select as HTMLOptionElement).value },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Manage selected recipe' }));
    const remove = screen.getByRole('button', { name: 'Delete stencil recipe' });
    fireEvent.click(remove);
    expect(screen.getByRole('button', { name: 'Confirm recipe deletion' })).toBeTruthy();
    expect(saveLibrary).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep recipe' }));
    if (via === 'keyboard') fireEvent.keyDown(remove, { key: 'Delete', shiftKey: true });
    else fireEvent.click(remove, { shiftKey: true });
    expect(screen.queryByRole('button', { name: 'Confirm recipe deletion' })).toBeNull();
    await waitFor(() =>
      expect(screen.queryByRole('option', { name: /Stencil recipe/ })).toBeNull(),
    );
    expect(vi.mocked(saveLibrary).mock.calls[0]?.[1].entries).toEqual([]);
  },
);
