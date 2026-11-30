// @vitest-environment jsdom
import { selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import type { BoardLayer } from '@gerber-studio/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { createElement } from 'react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { replacementInWorker } from '../../apps/web/artwork/replacement-worker';
import type { StencilVisualPreview } from '../../apps/web/artwork/stencil-modifications';
import { loadLibrary } from '../../apps/web/library/repository';
import { StencilModificationPanel } from '../../apps/web/viewer/StencilModificationPanel';
import { executeReplacementJob, type ReplacementJob } from '../../apps/web/workers/replacement';

vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn(
    async (
      job: ReplacementJob,
      _signal?: AbortSignal,
      _makeWorker?: unknown,
      onPreview?: (preview: StencilVisualPreview) => void,
    ) => executeReplacementJob(job, onPreview),
  ),
}));
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});
const geometry = interpretGerber(
  '%FSLAX26Y26*%\n%MOMM*%\n%ADD10R,4X2*%\nD10*\nX0Y0D03*\nX2000000Y0D03*\nM02*',
).geometry;
if (!geometry) throw new Error('Missing geometry');
const layer = { id: 'layer', geometry } as BoardLayer<typeof geometry>;
const openDrawing = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Edit drawing…' }));
  return within(screen.getByRole('dialog'));
};

it('updates the disabled replacement dimensions as the target and constraint change', async () => {
  render(
    createElement(StencilModificationPanel, {
      layer: { ...layer, id: 'replacement-coverage' },
      ids: [],
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0'], nonce: 'shape-coverage' },
      editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
      onOverlay: vi.fn(),
    }),
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Replace shape' }));
  const stats = screen.getByRole('status', { name: 'Actual replacement coverage' });
  await within(stats).findByText('Actual coverage 100.00%');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Live preview' }));
  const target = screen.getByRole('spinbutton', { name: 'Target coverage (%) — optional' });
  fireEvent.change(target, { target: { value: '50' } });
  await within(stats).findByText('Actual coverage 50.00%');
  const width = screen.getByRole<HTMLInputElement>('spinbutton', {
    name: 'Shape width / diameter (%)',
  });
  const height = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Shape height (%)' });
  expect(width.disabled && height.disabled).toBe(true);
  expect(width.valueAsNumber).toBeCloseTo(50 * Math.SQRT2, 3);
  expect(height.valueAsNumber).toBeCloseTo(50 * Math.SQRT2, 3);

  const constraint = screen.getByRole('combobox', { name: 'Coverage adjustment' });
  fireEvent.change(constraint, { target: { value: 'keepWidth' } });
  await waitFor(() => expect(height.valueAsNumber).toBe(50));
  expect(width.valueAsNumber).toBe(100);
  fireEvent.change(target, { target: { value: '25' } });
  await within(stats).findByText('Actual coverage 25.00%');
  expect(width.valueAsNumber).toBe(100);
  expect(height.valueAsNumber).toBe(25);
  expect(width.disabled && height.disabled).toBe(true);

  fireEvent.change(constraint, { target: { value: 'keepHeight' } });
  await waitFor(() => expect(width.valueAsNumber).toBe(25));
  expect(height.valueAsNumber).toBe(100);
  fireEvent.change(target, { target: { value: '' } });
  expect(width.disabled || height.disabled).toBe(false);
  expect([width.valueAsNumber, height.valueAsNumber]).toEqual([100, 100]);
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Live preview' }).checked).toBe(
    false,
  );
});

it('updates the placeholder drawing until a real opening is selected', async () => {
  const onOverlay = vi.fn();
  const onReplacement = vi.fn(async () => true);
  const props = {
    layer: { ...layer, id: 'placeholder-drawing' },
    editing: { disabled: false, onAction: vi.fn(), onReplacement },
    onOverlay,
  };
  const { rerender } = render(createElement(StencilModificationPanel, { ...props, ids: [] }));
  const editor = openDrawing();
  expect(editor.getByRole('alert').textContent).toBe(
    'No object selected. This is a placeholder aperture only.',
  );
  expect(editor.getByText('6 × 3 mm original')).toBeTruthy();
  await editor.findByText('81.00% of placeholder area');
  expect(
    editor.getByRole('img', { name: 'Original opening overlaid with the modified opening.' }),
  ).toBeTruthy();
  fireEvent.change(editor.getByLabelText('Modification retained width (%)'), {
    target: { value: '50' },
  });
  await editor.findByText('45.00% of placeholder area');
  expect(
    editor.getByRole<HTMLButtonElement>('button', { name: 'Apply stencil modification' }).disabled,
  ).toBe(true);
  expect(editor.queryByRole('button', { name: 'Save target shape' })).toBeNull();
  expect(onOverlay.mock.calls.every(([overlay]) => overlay === null)).toBe(true);
  expect(onReplacement).not.toHaveBeenCalled();

  const ids = selectionItems(geometry).map(({ id }) => id);
  expect(ids).toHaveLength(1);
  rerender(createElement(StencilModificationPanel, { ...props, ids }));
  expect(editor.queryByRole('alert')).toBeNull();
  await editor.findByText('Selected opening · 45.00% of original area');
  expect(
    editor.getByRole<HTMLButtonElement>('button', { name: 'Apply stencil modification' }).disabled,
  ).toBe(false);
});

it('draws the placeholder grid without an active layer', async () => {
  render(
    createElement(StencilModificationPanel, {
      layer: undefined,
      ids: [],
      editing: undefined,
      onOverlay: vi.fn(),
    }),
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Advanced window panes' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit window panes…' }));
  const editor = within(screen.getByRole('dialog'));
  expect(editor.getByRole('alert').textContent).toContain('placeholder aperture only');
  expect(editor.getByText('6 × 3 mm along grid axes')).toBeTruthy();
  await editor.findByText('85.50% of placeholder area');
  expect(
    editor.getByRole('img', { name: 'Original opening overlaid with the clipped openings.' }),
  ).toBeTruthy();
  fireEvent.change(editor.getByRole('spinbutton', { name: 'Grid columns' }), {
    target: { value: '2' },
  });
  await editor.findByText('90.25% of placeholder area');
});

it('saves both forms of a drawing preview without applying the stencil edit', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const onReplacement = vi.fn(async () => true);
  render(
    createElement(StencilModificationPanel, {
      layer: { ...layer, id: 'capture-layer' },
      ids: [],
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0'], nonce: 'capture' },
      editing: { disabled: false, onAction: vi.fn(), onReplacement },
      onOverlay: vi.fn(),
    }),
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Area reduction' }));
  const editor = openDrawing();
  fireEvent.change(editor.getByLabelText('Modification area reduction (%)'), {
    target: { value: '10' },
  });

  const shapeButton = await editor.findByRole('button', { name: 'Save target shape' });
  fireEvent.click(shapeButton);
  const shape = within(screen.getByRole('dialog', { name: 'Save target shape' }));
  fireEvent.change(shape.getByLabelText('Shape name'), { target: { value: 'Reduced opening' } });
  fireEvent.click(shape.getByRole('button', { name: 'Save to Library' }));
  await editor.findByText('Shape saved to Library.');
  const alone = await loadLibrary();
  expect(alone.entries[0]?.revisions[0]?.geometry.areaMm2).toBeCloseTo(7.2, 5);
  expect(alone.rules).toHaveLength(0);

  fireEvent.click(editor.getByRole('button', { name: 'Save target with source shapes' }));
  const paired = within(screen.getByRole('dialog', { name: 'Save target with source shapes' }));
  fireEvent.change(paired.getByLabelText('Rule tolerance (mm)'), { target: { value: '0.03' } });
  fireEvent.click(paired.getByRole('button', { name: 'Save to Library' }));
  await editor.findByText('Shape and source matching rule saved to Library.');
  const library = await loadLibrary();
  const entry = library.entries.find(({ id }) => id === library.rules[0]?.entryId);
  expect(library.generation).toBe(alone.generation + 1);
  expect(entry?.revisions[0]?.geometry.areaMm2).toBeCloseTo(7.2, 5);
  expect(library.rules[0]).toMatchObject({
    revisionId: entry?.current,
    source: { areaMm2: 8, components: 1 },
    toleranceMm: 0.03,
  });
  expect(onReplacement).not.toHaveBeenCalled();
});

it('offers all seven modification glyphs and preserves parameters when reselecting the active mode', () => {
  render(
    createElement(StencilModificationPanel, {
      layer,
      ids: [],
      editing: { disabled: false, onAction: vi.fn() },
      onOverlay: vi.fn(),
    }),
  );
  const modes = within(screen.getByRole('radiogroup', { name: 'Aperture modification' }));
  const buttons = modes.getAllByRole('radio');
  expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
    'Edge offset',
    'Retained dimensions',
    'Area reduction',
    'Advanced window panes',
    'Window panes with boundary inset',
    'Target dimensions',
    'Replace shape',
  ]);
  const retained = modes.getByRole('radio', { checked: true });
  expect(retained.tabIndex).toBe(0);
  const editor = openDrawing();
  const width = editor.getByLabelText<HTMLInputElement>('Modification retained width (%)');
  fireEvent.change(width, { target: { value: '83' } });
  fireEvent.click(editor.getByRole('button', { name: 'Close editor' }));
  fireEvent.click(retained);
  const reopened = openDrawing();
  expect(reopened.getByLabelText<HTMLInputElement>('Modification retained width (%)').value).toBe(
    '83',
  );
  fireEvent.click(reopened.getByRole('button', { name: 'Close editor' }));

  fireEvent.keyDown(retained, { key: 'ArrowLeft' });
  const offset = modes.getByRole('radio', { name: 'Edge offset', checked: true });
  expect(document.activeElement).toBe(offset);
  expect(retained.tabIndex).toBe(-1);
  fireEvent.keyDown(offset, { key: 'ArrowLeft' });
  const shape = modes.getByRole('radio', { name: 'Replace shape', checked: true });
  expect(document.activeElement).toBe(shape);
  expect(screen.getByLabelText('Aperture shape')).toBeTruthy();
});

it('defaults Replace shape live preview to on and remembers its own pause', async () => {
  const overlay = vi.fn();
  const panel = createElement(StencilModificationPanel, {
    layer,
    ids: selectionItems(geometry).map(({ id }) => id),
    editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
    onOverlay: overlay,
  });
  const checkbox = () => screen.getByRole<HTMLInputElement>('checkbox', { name: 'Live preview' });
  const switchMode = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
  const first = render(panel);
  switchMode('Retained dimensions');
  expect(checkbox().checked).toBe(true);
  fireEvent.click(checkbox());
  expect(checkbox().checked).toBe(false);
  first.unmount();

  const second = render(panel);
  expect(checkbox().checked).toBe(false);
  switchMode('Replace shape');
  expect(screen.getByRole('radio', { name: 'Replace shape', checked: true })).toBeTruthy();
  expect(checkbox().checked).toBe(true);
  await waitFor(() =>
    expect(overlay.mock.calls.at(-1)?.[0]?.preview.inserted.areaMm2).toBe(geometry.areaMm2),
  );

  fireEvent.click(checkbox());
  switchMode('Retained dimensions');
  expect(checkbox().checked).toBe(false);
  fireEvent.click(checkbox());
  switchMode('Replace shape');
  expect(checkbox().checked).toBe(false);
  second.unmount();

  render(panel);
  expect(checkbox().checked).toBe(false);
});

it('uses selected source occurrences, applies one immutable recipe, and invalidates settings', async () => {
  const apply = vi.fn(
      async (
        ..._args: Parameters<
          NonNullable<import('../../apps/web/artwork/types').ArtworkEditing['onReplacement']>
        >
      ) => true,
    ),
    overlay = vi.fn();
  render(
    createElement(StencilModificationPanel, {
      layer,
      ids: [],
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0', '1'], nonce: 'selected' },
      editing: { disabled: false, onAction: vi.fn(), onReplacement: apply },
      onOverlay: overlay,
    }),
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Retained dimensions' }));
  const editor = openDrawing();
  const widthMm = editor.getByLabelText<HTMLInputElement>('Retained width (mm)');
  expect(widthMm.step).toBe('0.01');
  expect(widthMm.value).toBe('3.6');
  fireEvent.change(editor.getByLabelText('Modification retained width (%)'), {
    target: { value: '33.333333333' },
  });
  expect(widthMm.value).toBe('1.333');
  fireEvent.change(widthMm, { target: { value: '3' } });
  expect(editor.getByLabelText<HTMLInputElement>('Modification retained width (%)').value).toBe(
    '75',
  );
  fireEvent.change(editor.getByLabelText('Modification retained width (%)'), {
    target: { value: '50' },
  });
  expect(widthMm.value).toBe('2');
  fireEvent.change(editor.getByLabelText('Modification retained height (%)'), {
    target: { value: '100' },
  });
  const applyButton = editor.getByRole('button', { name: 'Apply stencil modification' });
  await waitFor(() => expect(applyButton.hasAttribute('disabled')).toBe(false));
  expect(overlay.mock.calls.at(-1)?.[0].preview.geometry.areaMm2).toBe(8);
  fireEvent.click(applyButton);
  await waitFor(() => expect(apply).toHaveBeenCalledOnce());
  expect(JSON.parse(apply.mock.calls[0]?.[2]?.recipe ?? '{}').stencil.targets).toEqual(['0', '1']);
  fireEvent.change(openDrawing().getByLabelText('Modification retained width (%)'), {
    target: { value: '60' },
  });
  expect(
    screen.queryByRole('button', { name: 'Apply aperture modification', hidden: true }),
  ).toBeNull();
});
it('locates a reported web on the full modified layer', async () => {
  const owner = interpretGerber(
    '%FSLAX26Y26*%%MOMM*%%ADD10R,1X1*%D10*X0Y0D03*X1045000Y0D03*M02*',
  ).geometry;
  if (!owner) throw new Error('Missing stencil geometry');
  const overlay = vi.fn();
  const fit = vi.fn();
  render(
    createElement(StencilModificationPanel, {
      layer: { ...layer, geometry: owner },
      ids: [selectionItems(owner)[0]?.id ?? ''],
      editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
      onOverlay: overlay,
      onFit: fit,
    }),
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Edge offset' }));
  const editor = openDrawing();
  fireEvent.change(editor.getByLabelText('Modification offset (world mm)'), {
    target: { value: '-0.01' },
  });
  fireEvent.click(editor.getByRole('button', { name: 'Close editor' }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Preview aperture modification', hidden: true }),
  );
  const [warning] = await screen.findAllByText(
    /warning: Narrow metal web between boundaries.* 0\.055 versus/,
  );
  const row = warning?.closest('p');
  const findings = row?.closest('section');
  if (!row || !findings) throw new Error('Missing web finding section');
  fireEvent.click(within(findings).getByText('Locate all'));
  const allPoints = overlay.mock.lastCall?.[0]?.findingPoints;
  expect(allPoints.length).toBeGreaterThan(1);
  expect(allPoints).toEqual(
    fit.mock.lastCall?.[1].map((finding: { point: unknown }) => finding.point),
  );
  fireEvent.click(within(row).getByText('Locate'));
  const [result, [finding]] = fit.mock.lastCall ?? [undefined, []];
  expect(finding?.point.x).toBeCloseTo(0.5175, 7);
  expect(finding?.value).toBeCloseTo(0.055, 7);
  expect(result?.components).toBe(2);
  expect(overlay.mock.lastCall?.[0]).toMatchObject({
    owner,
    view: 'result',
    preview: { geometry: result },
    findingPoints: [finding?.point],
  });
});
it('rejects late preview publication after cancellation', async () => {
  let finish: (value: unknown) => void = () => {};
  vi.mocked(replacementInWorker).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }) as never,
  );
  const overlay = vi.fn();
  render(
    createElement(StencilModificationPanel, {
      layer,
      ids: [],
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0', '1'], nonce: 'selected' },
      editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
      onOverlay: overlay,
    }),
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Preview aperture modification', hidden: true }),
  );
  fireEvent.click(screen.getByText('Cancel aperture preview'));
  finish({});
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Apply aperture modification', hidden: true }),
    ).toBeNull(),
  );
  expect(overlay.mock.calls.some(([value]) => value !== null)).toBe(false);
});

it('previews numerical rounded replacement with explicit local axes and persists those settings', async () => {
  const apply = vi.fn(
    async (
      ..._args: Parameters<
        NonNullable<import('../../apps/web/artwork/types').ArtworkEditing['onReplacement']>
      >
    ) => true,
  );
  render(
    createElement(StencilModificationPanel, {
      layer,
      ids: [],
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0', '1'], nonce: 'selected' },
      editing: { disabled: false, onAction: vi.fn(), onReplacement: apply },
      onOverlay: vi.fn(),
    }),
  );
  fireEvent.change(screen.getByLabelText('Aperture axes'), { target: { value: 'local' } });
  fireEvent.click(screen.getByRole('radio', { name: 'Replace shape' }));
  fireEvent.click(screen.getByRole('combobox', { name: 'Aperture shape' }));
  fireEvent.click(screen.getByRole('option', { name: 'Rounded rectangle' }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Preview aperture modification', hidden: true }),
  );
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Apply aperture modification', hidden: true }),
    ).toBeTruthy(),
  );
  const acknowledge = screen.queryByLabelText('Accept aperture warnings');
  if (acknowledge) fireEvent.click(acknowledge);
  fireEvent.click(
    screen.getByRole('button', { name: 'Apply aperture modification', hidden: true }),
  );
  await waitFor(() => expect(apply).toHaveBeenCalledOnce());
  const saved = JSON.parse(apply.mock.calls[0]?.[2]?.recipe ?? '{}').stencil;
  expect(saved.edit.shape).toBe('rounded');
  expect(saved.frame.axes).toBe('local');
});

it('automatically faces a selected pair inward and stores pair membership in the applied recipe', async () => {
  const apply = vi.fn(
    async (
      ..._args: Parameters<
        NonNullable<import('../../apps/web/artwork/types').ArtworkEditing['onReplacement']>
      >
    ) => true,
  );
  render(
    createElement(StencilModificationPanel, {
      layer,
      ids: [],
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0', '1'], nonce: 'selected' },
      editing: { disabled: false, onAction: vi.fn(), onReplacement: apply },
      onOverlay: vi.fn(),
    }),
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Replace shape' }));
  fireEvent.click(screen.getByRole('combobox', { name: 'Aperture shape' }));
  fireEvent.click(screen.getByRole('option', { name: 'Home plate · truncated nose' }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Preview aperture modification', hidden: true }),
  );
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Apply aperture modification', hidden: true }),
    ).toBeTruthy(),
  );
  const acknowledgement = screen.queryByLabelText('Accept aperture warnings');
  if (acknowledgement) fireEvent.click(acknowledgement);
  fireEvent.click(
    screen.getByRole('button', { name: 'Apply aperture modification', hidden: true }),
  );
  await waitFor(() => expect(apply).toHaveBeenCalledOnce());
  expect(JSON.parse(apply.mock.calls[0]?.[2]?.recipe ?? '{}').stencil.pairing).toEqual({
    pairs: [['0', '1']],
    facing: 'inward',
  });
});

it('overlays clipped panes at the original scale and retains grid settings on close', async () => {
  render(
    createElement(StencilModificationPanel, {
      layer,
      ids: [],
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0', '1'], nonce: 'selected' },
      editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
      onOverlay: vi.fn(),
    }),
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Advanced window panes' }));
  const launcher = screen.getByRole('button', { name: 'Edit window panes…' });
  launcher.focus();
  fireEvent.click(launcher);
  const dialog = screen.getByRole('dialog', { name: 'Advanced window panes' });
  const editor = within(dialog);
  expect(document.activeElement).toBe(editor.getByRole('button', { name: 'Close editor' }));
  const viewportWidth = vi
    .spyOn(document.documentElement, 'clientWidth', 'get')
    .mockReturnValue(1200);
  fireEvent.keyDown(editor.getByRole('button', { name: /Centre editor/ }), { key: 'ArrowRight' });
  expect(dialog.style.getPropertyValue('--move-x')).toBe('8px');
  fireEvent.click(editor.getByRole('button', { name: /Centre editor/ }));
  expect(dialog.style.getPropertyValue('--move-x')).toBe('0px');
  viewportWidth.mockRestore();
  const layout = within(editor.getByRole('group', { name: 'Grid layout' }));
  const columns = layout.getByRole<HTMLInputElement>('spinbutton', { name: 'Grid columns' });
  const rows = layout.getByRole<HTMLInputElement>('spinbutton', { name: 'Grid rows' });
  fireEvent.click(layout.getByRole('button', { name: 'Decrease grid columns' }));
  expect(columns.value).toBe('2');
  fireEvent.change(rows, { target: { value: '1' } });
  expect(layout.getByRole('button', { name: 'Decrease grid rows' }).hasAttribute('disabled')).toBe(
    true,
  );
  fireEvent.click(layout.getByRole('button', { name: 'Increase grid rows' }));
  expect(rows.value).toBe('2');
  fireEvent.change(editor.getByLabelText('Horizontal edge margin (%)'), {
    target: { value: '0.1' },
  });
  fireEvent.change(editor.getByLabelText('Vertical edge margin (%)'), {
    target: { value: '0.1' },
  });
  const coverage = screen.getByRole('status', { name: 'Actual window coverage' });
  expect(coverage.closest('footer')).toBeTruthy();
  expect(coverage.textContent).toContain('—');
  await waitFor(() => expect(coverage.textContent).toContain('89.87%'));
  const drawing = editor.getByRole('img', { name: /overlaid with the clipped openings/ });
  const fit = drawing.querySelector(':scope > g[transform]');
  const contours = fit?.querySelector('g[transform]');
  expect(fit?.getAttribute('transform')).toContain('scale(91 -91)');
  const [before, after] = Array.from(contours?.querySelectorAll('path') ?? []);
  expect(before?.getAttribute('d')?.match(/M /g)).toHaveLength(1);
  expect(after?.getAttribute('d')?.match(/M /g)).toHaveLength(4);
  const workerCalls = vi.mocked(replacementInWorker).mock.calls.length;
  fireEvent.click(editor.getByRole('checkbox', { name: 'Clipped panes' }));
  expect(editor.getByRole('img', { name: 'Showing the original opening.' })).toBe(drawing);
  expect(contours?.querySelectorAll('path')).toHaveLength(2);
  fireEvent.click(editor.getByRole('checkbox', { name: 'Clipped panes' }));
  expect(editor.getByRole('img', { name: /overlaid with the clipped openings/ })).toBe(drawing);
  expect(vi.mocked(replacementInWorker).mock.calls).toHaveLength(workerCalls);
  const webMm = editor.getByLabelText<HTMLInputElement>('Horizontal web (mm)');
  const webPercent = editor.getByLabelText<HTMLInputElement>('Horizontal web (%)');
  expect(webMm.step).toBe('0.01');
  expect(webPercent.step).toBe('any');
  expect(webMm.value).toBe('0.2');
  fireEvent.change(webMm, { target: { value: '0.6' } });
  expect(webPercent.value).toBe('15');
  expect(editor.getByRole('img', { name: /overlaid with the previous clipped openings/ })).toBe(
    drawing,
  );
  expect(editor.getByRole('button', { name: 'Apply window panes' }).hasAttribute('disabled')).toBe(
    true,
  );
  expect(coverage.textContent).toContain('89.87%');
  await waitFor(() => expect(coverage.textContent).toContain('80.39%'));
  fireEvent.change(webPercent, { target: { value: '5' } });
  expect(webMm.value).toBe('0.2');
  await waitFor(() => expect(coverage.textContent).toContain('89.87%'));
  webMm.focus();
  fireEvent.change(webMm, { target: { value: '0.612345678' } });
  fireEvent.blur(webMm);
  expect(webMm.value).toBe('0.612');
  expect(webPercent.value).toBe('15.309');
  await waitFor(() =>
    expect(replacementInWorker).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'stencilModification',
        recipe: expect.objectContaining({
          edit: expect.objectContaining({ mixedUnits: { webXmm: 0.612345678 } }),
        }),
      }),
      expect.any(AbortSignal),
      undefined,
      expect.any(Function),
    ),
  );
  fireEvent.change(webPercent, { target: { value: '5' } });
  await waitFor(() => expect(coverage.textContent).toContain('89.87%'));
  fireEvent.click(editor.getByRole('checkbox', { name: 'Add mm and %' }));
  fireEvent.change(editor.getByLabelText('Horizontal web adjustment (mm)'), {
    target: { value: '0.4' },
  });
  expect(coverage.textContent).toContain('89.87%');
  await waitFor(() => expect(coverage.textContent).toContain('80.39%'));
  fireEvent.click(editor.getByRole('button', { name: 'Close editor' }));
  expect(document.activeElement).toBe(launcher);
  expect(screen.queryByRole('dialog', { name: 'Advanced window panes' })).toBeNull();
  fireEvent.click(launcher);
  expect(screen.getByLabelText<HTMLInputElement>('Horizontal web adjustment (mm)').value).toBe(
    '0.4',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Apply aperture modification', hidden: true }),
    ).toBeTruthy(),
  );
  expect(screen.getByText(/Actual windows/)).toBeTruthy();
  expect(screen.getByText(/Target 0: original opening coverage/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Stencil settings and review'), {
    target: { value: 'review' },
  });
  expect(screen.getByRole('status', { name: 'Actual window coverage' })).toBe(coverage);
});

it('shows the fitted advanced grid dimensions for both automatic web and uniform shrinking', async () => {
  render(
    createElement(StencilModificationPanel, {
      layer,
      ids: [],
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0'], nonce: 'grid-fit' },
      editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
      onOverlay: vi.fn(),
    }),
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Advanced window panes' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit window panes…' }));
  const editor = within(screen.getByRole('dialog', { name: 'Advanced window panes' }));
  fireEvent.click(editor.getByRole('button', { name: 'Decrease grid columns' }));
  const coverage = editor.getByLabelText('Grid target coverage (%)');
  fireEvent.change(coverage, { target: { value: '76' } });
  const choice = editor.getByLabelText('Coverage adjustment');
  expect(within(choice).getAllByRole('option')).toHaveLength(6);
  fireEvent.change(choice, { target: { value: 'webXmm' } });
  const horizontal = editor.getByLabelText<HTMLInputElement>('Horizontal web (mm)');
  const vertical = editor.getByLabelText<HTMLInputElement>('Vertical web (mm)');
  expect(horizontal.disabled).toBe(true);
  expect(vertical.disabled).toBe(false);
  expect(vertical.value).toBe('0.1');
  await waitFor(() => expect(horizontal.value).toBe('0.8'));

  const checkWebWitnesses = (span: number, paneBottom: number) => {
    const drawing = editor.getByRole('img', { name: /overlaid with the clipped openings/ });
    const [left, right] = drawing.querySelectorAll('[aria-label="Horizontal web dimension"] line');
    expect(left).toBeTruthy();
    expect(right).toBeTruthy();
    expect(Number(left?.getAttribute('x1'))).toBeCloseTo(516 - span / 2, 2);
    expect(Number(right?.getAttribute('x1'))).toBeCloseTo(516 + span / 2, 2);
    expect(Number(left?.getAttribute('y1'))).toBeCloseTo(paneBottom, 2);
  };
  // (4 − 0.8) × (2 − 0.1) gives 76% coverage, with zero edge margins.
  checkWebWitnesses(0.8 * 91, 272);

  fireEvent.change(coverage, { target: { value: '57.76' } });
  fireEvent.change(choice, { target: { value: 'uniform' } });
  expect(horizontal.disabled).toBe(false);
  expect(horizontal.value).toBe('0.2');
  // 7.22 mm² shrinks by 0.8². The web grows by 0.2 × 1.9 mm at fixed centres.
  await editor.findByText('Grid 0.58 mm');
  checkWebWitnesses(0.58 * 91, 272 - 0.095 * 91);

  fireEvent.change(coverage, { target: { value: '' } });
  expect(editor.queryByLabelText('Coverage adjustment')).toBeNull();
});

it('updates the rotated drawing with dock live preview paused and applies from the editor', async () => {
  const apply = vi.fn(async () => true);
  render(
    createElement(StencilModificationPanel, {
      layer,
      ids: [],
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0'], nonce: 'grid-rotation' },
      editing: { disabled: false, onAction: vi.fn(), onReplacement: apply },
      onOverlay: vi.fn(),
    }),
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'Live preview' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Advanced window panes' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit window panes…' }));
  const editor = within(screen.getByRole('dialog', { name: 'Advanced window panes' }));
  fireEvent.change(editor.getByLabelText('Grid rotation (degrees)'), { target: { value: '90' } });
  await waitFor(() => expect(editor.getByText('2 × 4 mm along grid axes')).toBeTruthy());
  await waitFor(() =>
    expect(editor.getByRole('img', { name: /overlaid with the clipped openings/ })).toBeTruthy(),
  );
  const applyButton = editor.getByRole('button', { name: 'Apply window panes' });
  await waitFor(() => {
    expect(editor.queryByText(/Checking all targets/)).toBeNull();
    expect(editor.getByText(/% of original area/)).toBeTruthy();
  });
  const acknowledgement = editor.queryByRole('checkbox', { name: 'Accept aperture warnings' });
  if (acknowledgement) fireEvent.click(acknowledgement);
  expect(applyButton.hasAttribute('disabled')).toBe(false);
  fireEvent.click(applyButton);
  await waitFor(() => expect(apply).toHaveBeenCalledOnce());
  expect(vi.mocked(replacementInWorker).mock.calls.at(-1)?.[0]).toMatchObject({
    includeDrawingSample: true,
    recipe: { edit: { kind: 'grid', rotationDegrees: 90 } },
  });
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Advanced window panes' })).toBeNull(),
  );
});

// A 4 × 2 mm rectangle provides independent area and pane-count checks for each overlay.
it.each([
  ['Edge offset', 'Modification offset (world mm)', '-0.05', 7.41, 1],
  ['Area reduction', 'Modification area reduction (%)', '10', 7.2, 1],
  ['Window panes with boundary inset', 'Boundary inset (mm)', '0.1', 6.29, 4],
  ['Target dimensions', 'Target width (mm)', '5', 10, 1],
] as const)('draws the canonical %s result', async (mode, field, value, area, contours) => {
  const overlay = vi.fn();
  render(
    createElement(StencilModificationPanel, {
      layer,
      ids: [],
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0'], nonce: mode },
      editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
      onOverlay: overlay,
    }),
  );
  fireEvent.click(screen.getByRole('radio', { name: mode }));
  const editor = openDrawing();
  fireEvent.change(editor.getByLabelText(field), { target: { value } });
  const drawing = await editor.findByRole('img', { name: /Original opening overlaid/ });
  const paths = drawing.querySelectorAll(':scope > g[transform] > g > path');
  expect(paths[1]?.getAttribute('d')?.match(/M /g)).toHaveLength(contours);
  await waitFor(() =>
    expect(overlay.mock.calls.at(-1)?.[0]?.preview.targetRows?.[0].output.areaMm2).toBeCloseTo(
      area,
      5,
    ),
  );
});

it('measures the finished pane faces after target coverage shrinks the cells', async () => {
  render(
    createElement(StencilModificationPanel, {
      layer,
      ids: [],
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0'], nonce: 'pane-dimensions' },
      editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
      onOverlay: vi.fn(),
    }),
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Window panes with boundary inset' }));
  const editor = openDrawing();
  const drawing = editor.getByRole('img');
  const witnesses = (dimension: string, pos: 'x1' | 'y1', origin: 'x1' | 'y1') =>
    [...drawing.querySelectorAll(`[aria-label="${dimension} dimension"] g line`)]
      .slice(0, 2)
      .map((line) => [Number(line.getAttribute(pos)), Number(line.getAttribute(origin))]);
  const expectWitnesses = (actual: number[][], expected: number[][]) => {
    expect(actual).toHaveLength(2);
    for (const [index, [position, origin]] of actual.entries()) {
      expect(position).toBeCloseTo(expected[index]?.[0] ?? NaN, 2);
      expect(origin).toBeCloseTo(expected[index]?.[1] ?? NaN, 2);
    }
  };

  fireEvent.change(editor.getByLabelText('Boundary inset (mm)'), { target: { value: '0.1' } });
  fireEvent.change(editor.getByLabelText('Bridge width (% of shorter side)'), {
    target: { value: '10' },
  });
  // The 4 × 2 mm fixture fits at 91 px/mm. Its right edge is x=698, and its
  // 0.2 mm bridge spans 18.2 px about the centre before any coverage reduction.
  const horizontalBridge = [
    [516 - 9.1, 272 - 9.1],
    [516 + 9.1, 272 - 9.1],
  ];
  await waitFor(() => {
    expectWitnesses(witnesses('Boundary inset', 'x1', 'y1'), [
      [698 - 9.1, 99.1],
      [698, 90],
    ]);
    expectWitnesses(witnesses('Bridge width', 'x1', 'y1'), horizontalBridge);
  });

  fireEvent.change(editor.getByLabelText('Target coverage (%) — optional'), {
    target: { value: '50' },
  });
  // Four 1.8 × 0.8 mm cells reach 4 mm² at a linear scale of 5/6.
  await waitFor(() => {
    expectWitnesses(witnesses('Boundary inset', 'x1', 'y1'), [
      [675.25, 105.166667],
      [698, 90],
    ]);
    expectWitnesses(witnesses('Bridge width', 'x1', 'y1'), [
      [516 - 22.75, 256.833333],
      [516 + 22.75, 256.833333],
    ]);
    expect(within(drawing).getByText('Result 0.25 mm')).toBeTruthy();
    expect(within(drawing).getByText('Result 0.5 mm')).toBeTruthy();
  });
  expect(editor.getByLabelText<HTMLInputElement>('Boundary inset (mm)').value).toBe('0.1');
  expect(editor.getByLabelText<HTMLInputElement>('Bridge width (% of shorter side)').value).toBe(
    '10',
  );

  fireEvent.click(editor.getByRole('button', { name: 'Decrease grid columns' }));
  await waitFor(() =>
    expectWitnesses(witnesses('Bridge width', 'y1', 'x1'), [
      [181 - 15.975701, 656.240419],
      [181 + 15.975701, 656.240419],
    ]),
  );

  fireEvent.click(editor.getByRole('button', { name: 'Decrease grid rows' }));
  await waitFor(() => {
    expectWitnesses(witnesses('Boundary inset', 'x1', 'y1'), [
      [648.219935, 118.369505],
      [698, 90],
    ]);
    expect(witnesses('Bridge width', 'x1', 'y1')).toHaveLength(0);
  });
});

it('shows the calculated pane dimension and restores the manual values when coverage is cleared', async () => {
  render(
    createElement(StencilModificationPanel, {
      layer,
      ids: [],
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0'], nonce: 'coverage-lock' },
      editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
      onOverlay: vi.fn(),
    }),
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Window panes with boundary inset' }));
  const editor = openDrawing();
  const inset = editor.getByLabelText<HTMLInputElement>('Boundary inset (mm)');
  const bridge = editor.getByLabelText<HTMLInputElement>('Bridge width (mm)');
  const coverage = editor.getByLabelText('Target coverage (%) — optional');
  expect(editor.queryByLabelText('Coverage adjustment')).toBeNull();
  fireEvent.change(inset, { target: { value: '0.1' } });
  fireEvent.change(bridge, { target: { value: '0.2' } });
  fireEvent.change(coverage, { target: { value: '59.5' } });
  const adjustment = editor.getByLabelText('Coverage adjustment');
  fireEvent.change(adjustment, { target: { value: 'inset' } });
  expect(inset.disabled).toBe(false);
  expect(bridge.disabled).toBe(true);
  await waitFor(() => expect(bridge.value).toBe('0.4'));

  fireEvent.change(coverage, { target: { value: '48' } });
  fireEvent.change(adjustment, { target: { value: 'bridge' } });
  expect(bridge.disabled).toBe(false);
  expect(bridge.value).toBe('0.2');
  expect(inset.disabled).toBe(true);
  await waitFor(() => expect(inset.value).toBe('0.3'));

  fireEvent.change(coverage, { target: { value: '' } });
  expect(editor.queryByLabelText('Coverage adjustment')).toBeNull();
  expect(inset.disabled).toBe(false);
  expect(inset.value).toBe('0.1');
});

it('debounces live edits, retains preview for metadata, and reuses material for process changes', async () => {
  render(
    createElement(StencilModificationPanel, {
      layer,
      ids: [],
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0', '1'], nonce: 'selected' },
      editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
      onOverlay: vi.fn(),
    }),
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Edge offset' }));
  const editor = openDrawing();
  expect(editor.getByLabelText<HTMLInputElement>('Modification offset (world mm)').step).toBe(
    '0.01',
  );
  fireEvent.change(editor.getByLabelText('Modification offset (world mm)'), {
    target: { value: '-0.1' },
  });
  fireEvent.change(editor.getByLabelText('Modification offset (world mm)'), {
    target: { value: '-0.2' },
  });
  fireEvent.click(editor.getByRole('button', { name: 'Close editor' }));
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Apply aperture modification', hidden: true }),
    ).toBeTruthy(),
  );
  expect(
    vi.mocked(replacementInWorker).mock.calls.filter(([job]) => job.kind === 'stencilModification'),
  ).toHaveLength(1);
  const calls = vi.mocked(replacementInWorker).mock.calls.length;
  fireEvent.change(screen.getByLabelText('Stencil modification name'), {
    target: { value: 'Renamed' },
  });
  fireEvent.change(screen.getByLabelText('Stencil step-region notes'), {
    target: { value: 'Fabricator note' },
  });
  expect(
    screen.getByRole('button', { name: 'Apply aperture modification', hidden: true }),
  ).toBeTruthy();
  expect(vi.mocked(replacementInWorker).mock.calls).toHaveLength(calls);
  const foil = screen.getByLabelText<HTMLInputElement>('Recipe foil thickness (mm)');
  expect(foil.step).toBe('0.01');
  expect(screen.getByLabelText<HTMLInputElement>('Recipe minimum opening area (mm²)').step).toBe(
    'any',
  );
  fireEvent.change(foil, { target: { value: '0.2' } });
  await waitFor(() =>
    expect(vi.mocked(replacementInWorker).mock.calls.at(-1)?.[0].kind).toBe('stencilFeedback'),
  );
});

it('retains a layer draft across remounts but gives an explicit canvas request priority', async () => {
  const ownLayer = { ...layer, id: 'draft-retention' };
  const props = {
    layer: ownLayer,
    ids: [],
    editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
    onOverlay: vi.fn(),
  };
  const first = render(createElement(StencilModificationPanel, props));
  fireEvent.click(screen.getByRole('radio', { name: 'Area reduction' }));
  fireEvent.change(openDrawing().getByLabelText('Modification area reduction (%)'), {
    target: { value: '25' },
  });
  first.unmount();
  const restored = render(createElement(StencilModificationPanel, props));
  expect(
    (openDrawing().getByLabelText('Modification area reduction (%)') as HTMLInputElement).value,
  ).toBe('25');
  restored.unmount();
  render(
    createElement(StencilModificationPanel, {
      ...props,
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['1'], nonce: 'explicit' },
    }),
  );
  expect(screen.getByText(/1 selected/)).toBeTruthy();
  expect(screen.queryByText('Change targets')).toBeNull();
});

// Selection changes must invalidate Apply immediately and debounce a preview of the new immutable scope.
it('follows canvas selection and previews slider changes without a target review step', async () => {
  const separate = interpretGerber(
    '%FSLAX26Y26*%\n%MOMM*%\n%ADD10R,4X2*%\nD10*\nX0Y0D03*\nX10000000Y0D03*\nM02*',
  ).geometry;
  if (!separate) throw new Error('Missing independent openings');
  const selected = selectionItems(separate).map((item) => item.id);
  const overlay = vi.fn();
  const props = {
    layer: { ...layer, geometry: separate, id: 'selection-sliders' },
    ids: selected,
    editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
    onOverlay: overlay,
  };
  const mounted = render(createElement(StencilModificationPanel, props));
  expect(screen.queryByRole('button', { name: 'Targets' })).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: 'Replace shape' }));
  fireEvent.click(screen.getByRole('combobox', { name: 'Aperture shape' }));
  fireEvent.click(screen.getByRole('option', { name: 'Home plate · truncated nose' }));
  fireEvent.change(screen.getByLabelText('Shoulder / notch depth (%) slider'), {
    target: { value: '50' },
  });
  await waitFor(() =>
    expect(overlay.mock.calls.at(-1)?.[0]?.preview.inserted.areaMm2).toBeCloseTo(14, 7),
  );
  expect((screen.getByLabelText('Shoulder / notch depth (%)') as HTMLInputElement).value).toBe(
    '50',
  );
  mounted.rerender(
    createElement(StencilModificationPanel, { ...props, ids: selected.slice(0, 1) }),
  );
  expect(screen.queryByRole('button', { name: 'Apply aperture modification' })).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Preview aperture modification' }).hasAttribute('disabled'),
  ).toBe(true);
  mounted.rerender(createElement(StencilModificationPanel, { ...props, ids: [] }));
  expect(
    screen.getByRole('button', { name: 'Preview aperture modification' }).hasAttribute('disabled'),
  ).toBe(true);
});

it('shows provisional geometry while Apply waits for final checks and clears cancelled results', async () => {
  let finish: (value: unknown) => void = () => {};
  let final: unknown;
  vi.mocked(replacementInWorker).mockImplementationOnce((job, _signal, _factory, onPreview) => {
    final = executeReplacementJob(job, onPreview);
    return new Promise((resolve) => {
      finish = resolve;
    }) as never;
  });
  const overlay = vi.fn();
  render(
    createElement(StencilModificationPanel, {
      layer,
      ids: [],
      active: false,
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0'], nonce: 'progressive' },
      editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
      onOverlay: overlay,
    }),
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Preview aperture modification', hidden: true }),
  );
  expect(overlay.mock.calls.at(-1)?.[0]?.preview.geometry).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: 'Apply aperture modification', hidden: true }),
  ).toBeNull();
  expect(screen.getByText('Preview visible. Calculating checks…')).toBeTruthy();
  expect(overlay.mock.calls.at(-1)?.[0].view).toBe('result');
  expect(Object.keys(overlay.mock.calls.at(-1)?.[0].preview)).toEqual(['geometry']);
  fireEvent.click(screen.getByText('Cancel aperture preview'));
  expect(overlay.mock.calls.at(-1)?.[0]).toBeNull();
  finish(final);
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Apply aperture modification', hidden: true }),
    ).toBeNull(),
  );
});

it('reuses a completed setting and sends unchanged baseline checks for new geometry', async () => {
  const overlay = vi.fn();
  render(
    createElement(StencilModificationPanel, {
      layer,
      ids: [],
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0'], nonce: 'cache' },
      editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
      onOverlay: overlay,
    }),
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Retained dimensions' }));
  const width = openDrawing().getByLabelText('Modification retained width (%)');
  const preview = async (percent: string) => {
    fireEvent.change(width, { target: { value: percent } });
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Apply aperture modification', hidden: true }),
      ).toBeTruthy(),
    );
  };
  await preview('50');
  const first = overlay.mock.calls.at(-1)?.[0].preview;
  await preview('75');
  const secondJob = vi.mocked(replacementInWorker).mock.calls.at(-1)?.[0];
  expect(secondJob?.kind === 'stencilModification' && secondJob.baselineChecks?.report).toBe(
    first.analysis.beforeChecks,
  );
  const calls = vi.mocked(replacementInWorker).mock.calls.length;
  await preview('50');
  expect(vi.mocked(replacementInWorker).mock.calls).toHaveLength(calls);
  expect(overlay.mock.calls.at(-1)?.[0].preview).toBe(first);
});
