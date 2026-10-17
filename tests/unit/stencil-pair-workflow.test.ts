// @vitest-environment jsdom
import { findPatternMatches, selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import type { BoardLayer } from '@gerber-studio/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement, useEffect } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { StencilModificationPanel } from '../../apps/web/viewer/StencilModificationPanel';
import { usePatternSelection } from '../../apps/web/viewer/usePatternSelection';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

vi.mock('../../apps/web/viewer/matching-worker', () => ({
  searchInWorker: vi.fn(async (items, ids, toleranceMm) =>
    findPatternMatches(items, ids, { toleranceMm }),
  ),
}));
vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn(async (job) => executeReplacementJob(job)),
}));
afterEach(cleanup);

it('selects a pair, finds rotated matches, selects all pairs once and previews/applies either facing', async () => {
  const geometry = interpretGerber(
    '%FSLAX66Y66*%\n%MOMM*%\n%ADD10R,4X2*%\nD10*\nX0Y0D03*\nX10000000Y0D03*\n%LR90*%\nX20000000Y20000000D03*\nX20000000Y30000000D03*\nM02*',
  ).geometry;
  if (!geometry) throw new Error('Missing pair artwork');
  const items = selectionItems(geometry),
    seed = items.filter((item) => item.bounds.max.y < 2).map((item) => item.id);
  const layer = { id: 'pair-workflow', geometry } as BoardLayer<typeof geometry>;
  const session = { layerId: layer.id, items, error: null },
    overlay = vi.fn(),
    apply = vi.fn(async () => true);
  function Workflow() {
    const selection = usePatternSelection(session);
    // biome-ignore lint/correctness/useExhaustiveDependencies: mount once models the initial two canvas clicks.
    useEffect(() => {
      selection.select(seed, 'replace');
    }, []);
    return createElement(
      'div',
      null,
      createElement(
        'button',
        { type: 'button', onClick: () => void selection.run() },
        'Find pair matches',
      ),
      createElement(StencilModificationPanel, {
        layer,
        ids: selection.ids,
        selection,
        editing: { disabled: false, onAction: vi.fn(), onReplacement: apply },
        onOverlay: overlay,
      }),
    );
  }
  render(createElement(Workflow));
  fireEvent.click(screen.getByRole('button', { name: 'Find pair matches' }));
  fireEvent.change(screen.getByLabelText('Aperture modification'), { target: { value: 'shape' } });
  fireEvent.change(screen.getByLabelText('Aperture shape'), { target: { value: 'home' } });
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Select all 2 pairs' })).toBeTruthy(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Select all 2 pairs' }));
  expect(screen.queryByRole('button', { name: /Select all .* pairs/ })).toBeNull();
  expect(screen.queryByRole('checkbox', { name: 'Directional end reviewed' })).toBeNull();
  expect(screen.queryByLabelText('Pair axis (world degrees)')).toBeNull();
  await waitFor(() =>
    expect(overlay.mock.calls.at(-1)?.[0]?.preview.inserted.areaMm2).toBeCloseTo(30, 6),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Outward' }));
  expect(screen.queryByRole('button', { name: 'Apply aperture modification' })).toBeNull();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Apply aperture modification' })).toBeTruthy(),
  );
  const warning = screen.queryByLabelText('Accept aperture warnings');
  if (warning) fireEvent.click(warning);
  fireEvent.click(screen.getByRole('button', { name: 'Apply aperture modification' }));
  await waitFor(() => expect(apply).toHaveBeenCalledOnce());
  const saved = JSON.parse(
    (apply.mock.calls[0] as unknown as [string, unknown, { recipe: string }])[2].recipe,
  ).stencil;
  expect(saved.pairing.facing).toBe('outward');
  expect(saved.pairing.pairs).toHaveLength(2);
  expect(saved.targets).toHaveLength(4);
});
