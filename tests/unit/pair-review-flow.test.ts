// @vitest-environment jsdom
import { findPatternMatches, selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import type { BoardLayer } from '@gerber-studio/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement, useEffect } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { PatternPanel } from '../../apps/web/viewer/PatternPanel';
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

const checkedPairs = () =>
  screen.queryAllByRole('checkbox', {
    name: /^(Include original pair|Select match \d+)$/,
    checked: true,
  });

function setup() {
  const geometry = interpretGerber(
    `%FSLAX66Y66*%\n%MOMM*%\n%ADD10R,1X1*%\nD10*\n${Array.from({ length: 6 }, (_, i) => `X${i * 4000000}Y0D03*`).join('\n')}\nM02*`,
  ).geometry;
  if (!geometry) throw new Error('Missing chain geometry');
  const items = selectionItems(geometry),
    session = { items, layerId: 'chain', error: null };
  const layer = { id: 'chain', geometry } as BoardLayer<typeof geometry>;
  const apply = vi.fn(async () => true),
    overlay = vi.fn();
  function Workflow({ owner = session }: { owner?: typeof session }) {
    const selection = usePatternSelection(owner);
    // biome-ignore lint/correctness/useExhaustiveDependencies: seed selection models two initial canvas picks.
    useEffect(() => {
      selection.select(['item-0', 'item-1'], 'replace');
    }, []);
    return createElement(
      'div',
      null,
      createElement(PatternPanel, {
        items: owner.items,
        name: 'Chain',
        error: null,
        selection,
        onFocus: selection.focus,
        clearSelectionAction: { label: 'Clear selection', run: selection.clear },
      }),
      createElement(StencilModificationPanel, {
        layer,
        ids: selection.ids,
        selection,
        editing: { disabled: false, onAction: vi.fn(), onReplacement: apply },
        onOverlay: overlay,
      }),
    );
  }
  const view = render(createElement(Workflow, {}));
  return { view, Workflow, session, apply, overlay };
}

it('resolves manual alternatives incrementally, restores availability and preserves choices in a proposal', async () => {
  setup();
  fireEvent.click(screen.getByRole('button', { name: 'Find matches' }));
  await screen.findByLabelText('Select match 1');
  expect((screen.getByLabelText('Include original pair') as HTMLInputElement).checked).toBe(true);
  expect(screen.getByRole('row', { name: 'Match 1' }).dataset.excluded).toBe('true');
  fireEvent.click(screen.getByLabelText('Select match 2'));
  fireEvent.click(screen.getByLabelText('Select match 4'));
  expect(checkedPairs()).toHaveLength(3);
  fireEvent.click(screen.getByLabelText('Select match 1'));
  expect((screen.getByLabelText('Include original pair') as HTMLInputElement).checked).toBe(false);
  expect((screen.getByLabelText('Select match 2') as HTMLInputElement).checked).toBe(false);
  expect((screen.getByLabelText('Select match 4') as HTMLInputElement).checked).toBe(true);
  expect(checkedPairs()).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Select non-overlapping matches' }));
  expect((screen.getByLabelText('Select match 1') as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByLabelText('Select match 1'));
  expect(screen.getByRole('row', { name: 'Match 2' }).dataset.excluded).toBe('false');
  // Keyboard activation uses the same replacement semantics as a checkbox.
  fireEvent.keyDown(screen.getByRole('row', { name: 'Match 2' }), { key: ' ' });
  expect((screen.getByLabelText('Select match 2') as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Clear pair choices' }));
  expect(checkedPairs()).toHaveLength(0);
  expect(screen.getAllByRole('row', { name: /^Match / })).toHaveLength(4);
});

it('applies only accepted pairs even when their pad union contains an unselected overlapping alternative', async () => {
  const { apply, overlay } = setup();
  fireEvent.click(screen.getByRole('button', { name: 'Find matches' }));
  await screen.findByLabelText('Select match 1');
  fireEvent.click(screen.getByRole('button', { name: 'Select non-overlapping matches' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Replace shape' }));
  fireEvent.click(screen.getByRole('combobox', { name: 'Aperture shape' }));
  fireEvent.click(screen.getByRole('option', { name: 'Home plate · truncated nose' }));
  // Six 1 mm² pads lose two triangles totalling 0.0625 mm² each.
  await waitFor(() =>
    expect(overlay.mock.calls.at(-1)?.[0]?.preview.inserted.areaMm2).toBeCloseTo(5.625, 6),
  );
  const warning = screen.queryByLabelText('Accept aperture warnings');
  if (warning) fireEvent.click(warning);
  fireEvent.click(screen.getByRole('button', { name: 'Apply aperture modification' }));
  await waitFor(() => expect(apply).toHaveBeenCalledOnce());
  const saved = JSON.parse(
    (apply.mock.calls[0] as unknown as [string, unknown, { recipe: string }])[2].recipe,
  ).stencil;
  expect(saved.pairing.pairs).toEqual([
    ['item-0', 'item-1'],
    ['item-2', 'item-3'],
    ['item-4', 'item-5'],
  ]);
  expect(saved.targets).toHaveLength(6);
});

it('prunes filtered choices without discarding results and clears all pair authority on owner changes', async () => {
  const { view, Workflow, session } = setup();
  fireEvent.click(screen.getByRole('button', { name: 'Find matches' }));
  await screen.findByLabelText('Select match 1');
  fireEvent.click(screen.getByRole('button', { name: 'Select non-overlapping matches' }));
  fireEvent.click(screen.getByRole('button', { name: 'Match filters' }));
  fireEvent.click(screen.getByLabelText('Limit to region (world mm)'));
  fireEvent.change(screen.getByLabelText('Maximum X (mm)'), { target: { value: '4.5' } });
  expect(checkedPairs()).toHaveLength(1);
  expect(screen.queryByLabelText('Select match 2')).toBeNull();
  fireEvent.click(screen.getByLabelText('Limit to region (world mm)'));
  expect(screen.getAllByRole('row', { name: /^Match / })).toHaveLength(4);
  expect((screen.getByLabelText('Select match 2') as HTMLInputElement).checked).toBe(false);
  view.rerender(createElement(Workflow, { owner: { ...session, layerId: 'new-layer' } }));
  expect(screen.queryByLabelText('Include original pair')).toBeNull();
  expect(screen.queryByRole('row', { name: /^Match / })).toBeNull();
});
