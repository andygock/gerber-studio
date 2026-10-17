// @vitest-environment jsdom
import { selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import type { BoardLayer } from '@gerber-studio/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { replacementInWorker } from '../../apps/web/artwork/replacement-worker';
import type { StencilVisualPreview } from '../../apps/web/artwork/stencil-modifications';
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
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const geometry = interpretGerber(
  '%FSLAX26Y26*%\n%MOMM*%\n%ADD10R,4X2*%\nD10*\nX0Y0D03*\nX2000000Y0D03*\nM02*',
).geometry;
if (!geometry) throw new Error('Missing geometry');
const layer = { id: 'layer', geometry } as BoardLayer<typeof geometry>;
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
  fireEvent.change(screen.getByLabelText('Aperture modification'), {
    target: { value: 'dimensions' },
  });
  fireEvent.change(screen.getByLabelText('Modification retained width (%)'), {
    target: { value: '50' },
  });
  fireEvent.change(screen.getByLabelText('Modification retained height (%)'), {
    target: { value: '100' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Preview aperture modification', hidden: true }),
  );
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Apply aperture modification', hidden: true }),
    ).toBeTruthy(),
  );
  expect(overlay.mock.calls.at(-1)?.[0].preview.geometry.areaMm2).toBe(8);
  fireEvent.click(
    screen.getByRole('button', { name: 'Apply aperture modification', hidden: true }),
  );
  await waitFor(() => expect(apply).toHaveBeenCalledOnce());
  expect(JSON.parse(apply.mock.calls[0]?.[2]?.recipe ?? '{}').stencil.targets).toEqual(['0', '1']);
  fireEvent.change(screen.getByLabelText('Modification retained width (%)'), {
    target: { value: '60' },
  });
  expect(
    screen.queryByRole('button', { name: 'Apply aperture modification', hidden: true }),
  ).toBeNull();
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
  fireEvent.change(screen.getByLabelText('Aperture modification'), { target: { value: 'shape' } });
  fireEvent.change(screen.getByLabelText('Aperture shape'), { target: { value: 'rounded' } });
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
  fireEvent.change(screen.getByLabelText('Aperture modification'), { target: { value: 'shape' } });
  fireEvent.change(screen.getByLabelText('Aperture shape'), { target: { value: 'home' } });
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

it('previews advanced grid fields and reports actual clipped coverage', async () => {
  render(
    createElement(StencilModificationPanel, {
      layer,
      ids: [],
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0', '1'], nonce: 'selected' },
      editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
      onOverlay: vi.fn(),
    }),
  );
  fireEvent.change(screen.getByLabelText('Aperture modification'), { target: { value: 'grid' } });
  fireEvent.change(screen.getByLabelText('Grid columns'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Horizontal edge margin (%)'), {
    target: { value: '0.1' },
  });
  fireEvent.change(screen.getByLabelText('Vertical edge margin (%)'), {
    target: { value: '0.1' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Preview aperture modification', hidden: true }),
  );
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Apply aperture modification', hidden: true }),
    ).toBeTruthy(),
  );
  expect(screen.getByText(/Actual windows/)).toBeTruthy();
  expect(screen.getByText(/Target 0: original opening coverage/)).toBeTruthy();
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
  fireEvent.change(screen.getByLabelText('Aperture modification'), { target: { value: 'offset' } });
  fireEvent.change(screen.getByLabelText('Modification offset (world mm)'), {
    target: { value: '-0.1' },
  });
  fireEvent.change(screen.getByLabelText('Modification offset (world mm)'), {
    target: { value: '-0.2' },
  });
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
  fireEvent.change(screen.getByLabelText('Recipe foil thickness (mm)'), {
    target: { value: '0.2' },
  });
  await waitFor(() =>
    expect(vi.mocked(replacementInWorker).mock.calls.at(-1)?.[0].kind).toBe('stencilFeedback'),
  );
});

it('retains a layer draft across remounts but gives an explicit canvas request priority', async () => {
  const ownLayer = { ...layer, id: 'draft-retention' };
  const props = {
    layer: ownLayer,
    ids: [],
    active: false,
    editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
    onOverlay: vi.fn(),
  };
  const first = render(createElement(StencilModificationPanel, props));
  fireEvent.change(screen.getByLabelText('Aperture modification'), { target: { value: 'area' } });
  fireEvent.change(screen.getByLabelText('Modification area reduction (%)'), {
    target: { value: '25' },
  });
  first.unmount();
  const restored = render(createElement(StencilModificationPanel, props));
  expect((screen.getByLabelText('Modification area reduction (%)') as HTMLInputElement).value).toBe(
    '25',
  );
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
  fireEvent.change(screen.getByLabelText('Aperture modification'), { target: { value: 'shape' } });
  fireEvent.change(screen.getByLabelText('Aperture shape'), { target: { value: 'home' } });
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
      active: false,
      targetRequest: { owner: geometry, mode: 'flashes', targets: ['0'], nonce: 'cache' },
      editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
      onOverlay: overlay,
    }),
  );
  fireEvent.change(screen.getByLabelText('Aperture modification'), {
    target: { value: 'dimensions' },
  });
  const width = screen.getByLabelText('Modification retained width (%)');
  const preview = async (percent: string) => {
    fireEvent.change(width, { target: { value: percent } });
    fireEvent.click(
      screen.getByRole('button', { name: 'Preview aperture modification', hidden: true }),
    );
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
