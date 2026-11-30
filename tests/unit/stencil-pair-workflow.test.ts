// @vitest-environment jsdom
import { findPatternMatches, selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import type { BoardLayer } from '@gerber-studio/shared';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement, useEffect } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { defaultProfileSnapshot } from '../../apps/web/artwork/stencil-analysis';
import { radiusInvertedHomePlateThreeArcShape } from '../../apps/web/artwork/stencil-directional';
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
afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

it('only requires acknowledgement for warnings that concern the current edit', async () => {
  const geometry = interpretGerber(
    '%FSLAX66Y66*%\n%MOMM*%\n%ADD10R,2X2*%\n%ADD11C,2*%\nD10*\nX0Y0D03*\nD11*\nX10000000Y0D03*\nX11000000Y0D03*\nM02*',
  ).geometry;
  if (!geometry) throw new Error('Missing mixed stencil artwork');
  const items = selectionItems(geometry);
  const exact = items.find((item) => item.bounds.max.x < 2);
  const approximate = items.find((item) => item.bounds.min.x >= 9);
  if (!exact || !approximate) throw new Error('Missing stencil targets');
  const layer = { id: 'warning-scope', geometry } as BoardLayer<typeof geometry>;
  const apply = vi.fn(async () => true);
  const onOverlay = vi.fn();
  const panel = (id: string) => {
    const ids = [id];
    return createElement(StencilModificationPanel, {
      layer,
      ids,
      editing: { disabled: false, onAction: vi.fn(), onReplacement: apply },
      onOverlay,
      templateRequest: {
        selection: { owner: geometry, ids },
        template: {
          version: 1,
          edit: { kind: 'area', reductionPercent: 25 },
          frame: { axes: 'world', angleDegrees: 0 },
          profile: defaultProfileSnapshot,
          customer: '',
          family: '',
        },
      },
    });
  };
  const { rerender } = render(panel(exact.id));
  const applyButton = () =>
    screen.findByRole<HTMLButtonElement>('button', { name: 'Apply aperture modification' });
  expect((await applyButton()).disabled).toBe(false);
  expect(screen.queryByLabelText('Accept aperture warnings')).toBeNull();
  fireEvent.click(await applyButton());
  await waitFor(() => expect(apply).toHaveBeenCalledOnce());

  rerender(panel(approximate.id));
  const warning = await screen.findByLabelText('Accept aperture warnings');
  expect((await applyButton()).disabled).toBe(true);
  fireEvent.click(warning);
  expect((await applyButton()).disabled).toBe(false);
});

it('keeps every pair pattern visible and enables only the options valid for the current selection', async () => {
  const geometry = interpretGerber(
    '%FSLAX66Y66*%\n%MOMM*%\n%ADD10R,2X2*%\n%ADD11C,2*%\nD10*\nX0Y0D03*\nX10000000Y0D03*\nD11*\nX20000000Y0D03*\nM02*',
  ).geometry;
  if (!geometry) throw new Error('Missing pair artwork');
  const items = selectionItems(geometry);
  const pads = items.filter(({ bounds }) => bounds.max.x < 15);
  const first = pads[0]?.id;
  const circle = items.find(({ bounds }) => bounds.max.x > 15)?.id;
  if (!first || !circle) throw new Error('Missing pad references');
  const layer = { id: 'radius-inverted-workflow', geometry } as BoardLayer<typeof geometry>;
  const apply = vi.fn(
    async (_layer: string, _owner: unknown, operation: { recipe: string }) => !!operation,
  );
  const overlay = vi.fn();
  const onAppliedTemplate =
    vi.fn<NonNullable<Parameters<typeof StencilModificationPanel>[0]['onAppliedTemplate']>>();
  const panel = (
    ids: readonly string[],
    templateRequest?: Parameters<typeof StencilModificationPanel>[0]['templateRequest'],
  ) =>
    createElement(StencilModificationPanel, {
      layer,
      ids,
      editing: { disabled: false, onAction: vi.fn(), onReplacement: apply },
      onOverlay: overlay,
      onAppliedTemplate,
      templateRequest,
    });
  const { rerender } = render(panel([]));
  fireEvent.click(screen.getByRole('radio', { name: 'Replace shape' }));
  const select = screen.getByRole('combobox', { name: 'Aperture shape' });
  const option = (name: string) => screen.getByRole('option', { name });
  const directional = [
    'Home plate · truncated nose',
    'Crown · full triangular notch',
    'V homebase · notch with shoulders',
    'U · rectangular notch',
  ];
  const fourArcs = 'Radius Inverted Home Plate - 4 arcs';
  const threeArcs = 'Radius Inverted Home Plate - 3 arcs';
  const rectangular = [fourArcs, threeArcs];
  const expectDisabled = (names: readonly string[], disabled: boolean) => {
    for (const name of names)
      expect(option(name).getAttribute('aria-disabled')).toBe(`${disabled}`);
  };
  fireEvent.click(select);
  const options = within(screen.getByRole('listbox', { name: 'Shapes' })).getAllByRole('option');
  const outlines = options.map((entry) =>
    entry.querySelector('svg[aria-hidden="true"] path')?.getAttribute('d'),
  );
  expect(options).toHaveLength(11);
  expect(outlines.every(Boolean)).toBe(true);
  expect(new Set(outlines).size).toBe(options.length);

  expectDisabled([...directional, ...rectangular], true);
  expectDisabled(['Rectangle'], false);
  fireEvent.keyDown(select, { key: 'End' });
  expect(select.getAttribute('aria-activedescendant')).toBe(option(threeArcs).id);
  const pairReason = 'Select two pads or complete matched pairs.';
  expect(option(threeArcs).getAttribute('aria-description')).toBe(pairReason);
  expect(within(option(threeArcs)).getByText(pairReason)).toBeTruthy();
  fireEvent.keyDown(select, { key: 'Enter' });
  expect(select.getAttribute('aria-expanded')).toBe('true');
  fireEvent.keyDown(select, { key: 'Escape' });
  expect(screen.queryByRole('listbox', { name: 'Shapes' })).toBeNull();
  expect(select.textContent).toBe('Rectangle');

  fireEvent.keyDown(select, { key: 'ArrowDown' });
  fireEvent.keyDown(select, { key: 'ArrowDown' });
  expect(select.getAttribute('aria-activedescendant')).toBe(option('Circle').id);
  fireEvent.keyDown(select, { key: 'Enter' });
  expect(select.textContent).toBe('Circle');
  expect(select.querySelector('path')?.getAttribute('d')).toBe(outlines[1]);

  fireEvent.keyDown(select, { key: 'r' });
  fireEvent.keyDown(select, { key: 'o' });
  expect(select.getAttribute('aria-activedescendant')).toBe(option('Rounded rectangle').id);
  fireEvent.blur(select);
  expect(select.textContent).toBe('Circle');
  expect(screen.queryByRole('listbox', { name: 'Shapes' })).toBeNull();

  fireEvent.click(select);
  rerender(panel([first]));
  expectDisabled([...directional, ...rectangular], true);
  fireEvent.click(option('Home plate · truncated nose'));
  expect(select.textContent).toBe('Circle');

  rerender(panel([first, circle]));
  expectDisabled(directional, false);
  expectDisabled(rectangular, true);
  const rectangleReason =
    'Radius Inverted Home Plate requires solid rectangular or near-rectangular pads with four straight sides.';
  const unavailableOption = option(fourArcs);
  expect(unavailableOption.getAttribute('aria-description')).toBe(rectangleReason);
  expect(option(threeArcs).getAttribute('aria-description')).toBe(rectangleReason);
  expect(option('Home plate · truncated nose').hasAttribute('aria-description')).toBe(false);
  vi.useFakeTimers();
  const bounds = new DOMRect(200, 200, 200, 28);
  const rect = vi.spyOn(unavailableOption, 'getBoundingClientRect').mockReturnValue(bounds);
  const rects = vi.spyOn(unavailableOption, 'getClientRects').mockReturnValue({
    length: 1,
  } as DOMRectList);
  try {
    fireEvent.pointerOver(unavailableOption, { clientX: 210, clientY: 210 });
    act(() => vi.advanceTimersByTime(700));
    expect(screen.getByRole('tooltip').textContent).toBe(rectangleReason);
    fireEvent.pointerOut(unavailableOption);
    act(() => vi.advanceTimersByTime(260));
    expect(screen.queryByRole('tooltip')).toBeNull();
  } finally {
    rect.mockRestore();
    rects.mockRestore();
    vi.useRealTimers();
  }

  rerender(panel(pads.map(({ id }) => id)));
  expectDisabled([...directional, ...rectangular], false);
  fireEvent.click(option(fourArcs));
  const reduceFirst = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Reduction first' });
  expect(reduceFirst.checked).toBe(false);
  expect(screen.getByRole('button', { name: 'Inward' }).getAttribute('aria-pressed')).toBe('true');
  const parameter = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
  expect(parameter('Shoulder 1 (%)').value).toBe('20');
  expect(parameter('Notch width (%)').value).toBe('60');
  expect(parameter('Shoulder 2 (%)').value).toBe('20');
  expect(parameter('Notch inset (%)').value).toBe('33');
  fireEvent.change(parameter('Notch width (%)'), { target: { value: '55' } });
  expect(screen.getByText('Enter positive face proportions that total 100%.')).toBeTruthy();
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Preview aperture modification' })
      .disabled,
  ).toBe(true);
  fireEvent.change(parameter('Shoulder 1 (%)'), { target: { value: '25' } });
  fireEvent.change(parameter('Shoulder 2 (%)'), { target: { value: '15' } });
  fireEvent.change(parameter('Notch width (%)'), { target: { value: '60' } });
  fireEvent.change(parameter('Notch inset (%)'), { target: { value: '28' } });
  await waitFor(() =>
    expect(overlay.mock.calls.at(-1)?.[0]?.preview.inserted.areaMm2).toBeCloseTo(
      2 * 3.3147188288372598,
      6,
    ),
  );
  fireEvent.click(reduceFirst);
  fireEvent.change(parameter('Area reduction (%)'), { target: { value: '100' } });
  expect(screen.getByText('Reduction first must be from 0% to below 100%.')).toBeTruthy();
  fireEvent.change(parameter('Area reduction (%)'), { target: { value: '36' } });
  fireEvent.click(screen.getByRole('button', { name: 'Outward' }));
  fireEvent.click(select);
  fireEvent.click(option(threeArcs));
  expect(parameter('Area reduction (%)').value).toBe('36');
  expect(parameter('Shoulder 1 (%)').value).toBe('25');
  expect(screen.getByRole('button', { name: 'Outward' }).getAttribute('aria-pressed')).toBe('true');
  await waitFor(() =>
    expect(overlay.mock.calls.at(-1)?.[0]?.preview.inserted.areaMm2).toBeCloseTo(
      2 * 0.64 * 3.425575385659232,
      6,
    ),
  );
  const warning = screen.queryByLabelText('Accept aperture warnings');
  if (warning) fireEvent.click(warning);
  fireEvent.click(screen.getByRole('button', { name: 'Apply aperture modification' }));
  await waitFor(() => expect(onAppliedTemplate).toHaveBeenCalledOnce());
  expect(apply).toHaveBeenCalledOnce();
  expect(JSON.parse(apply.mock.calls[0]?.[2].recipe ?? '{}').stencil).toMatchObject({
    edit: {
      shape: radiusInvertedHomePlateThreeArcShape,
      reductionFirstPercent: 36,
      radiusInverted: {
        firstShoulderPercent: 25,
        notchWidthPercent: 60,
        secondShoulderPercent: 15,
        insetPercent: 28,
      },
    },
    pairing: { facing: 'outward' },
  });
  const capture = onAppliedTemplate.mock.calls[0]?.[0];
  expect(capture?.template).toMatchObject({ facing: 'outward' });
  expect(capture?.template).not.toHaveProperty('targets');
  expect(capture?.template).not.toHaveProperty('pairing');
  if (!capture) throw new Error('Missing last applied stencil edit');
  rerender(panel([first], { ...capture, selection: { owner: geometry, ids: [first] } }));
  expect(screen.queryByRole('button', { name: 'Apply aperture modification' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Outward' }).getAttribute('aria-pressed')).toBe('true');

  const newIds = pads.map(({ id }) => id);
  rerender(panel(newIds, { ...capture, selection: { owner: geometry, ids: newIds } }));
  await screen.findByRole('button', { name: 'Apply aperture modification' });
  expect(apply).toHaveBeenCalledOnce();
});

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
  fireEvent.click(screen.getByRole('radio', { name: 'Replace shape' }));
  fireEvent.click(screen.getByRole('combobox', { name: 'Aperture shape' }));
  fireEvent.click(screen.getByRole('option', { name: 'Home plate · truncated nose' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Select all 2 pairs' })).toBeTruthy(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Select all 2 pairs' }));
  expect(screen.queryByRole('button', { name: /Select all .* pairs/ })).toBeNull();
  fireEvent.click(screen.getByRole('combobox', { name: 'Aperture shape' }));
  expect(
    screen
      .getByRole('option', { name: 'Radius Inverted Home Plate - 3 arcs' })
      .getAttribute('aria-disabled'),
  ).toBe('false');
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Aperture shape' }), { key: 'Escape' });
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
