// @vitest-environment jsdom
// DOM workflows execute real jobs through a mock transport; dedicated Worker cancellation is covered separately.
import { readFileSync } from 'node:fs';
import { type GeometryDocument, resolveShapes, selectionItems } from '@gerber-studio/geometry';
import type { ArtworkReplacement } from '@gerber-studio/shared';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { newArtworkLayer } from '../../apps/web/artwork/layers';
import { replacementLayer, replayReplacements } from '../../apps/web/artwork/operations';
import { ReplacementPanel } from '../../apps/web/artwork/ReplacementPanel';
import type { PatternSelection } from '../../apps/web/viewer/usePatternSelection';
import { executeReplacementJob, type ReplacementJob } from '../../apps/web/workers/replacement';

const delayed = vi.hoisted(() => ({
  hold: false,
  resolve: null as null | (() => void),
  signal: null as AbortSignal | null,
}));
vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn((job: ReplacementJob, signal: AbortSignal) => {
    delayed.signal = signal;
    if (delayed.hold)
      return new Promise((resolve) => {
        delayed.resolve = () => resolve(executeReplacementJob(job));
      });
    return Promise.resolve(executeReplacementJob(job));
  }),
}));
beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      ({
        clearRect() {},
        setTransform() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        arc() {},
        rect() {},
        stroke() {},
        closePath() {},
        fill() {},
      }) as unknown as CanvasRenderingContext2D,
  );
});
afterEach(() => {
  cleanup();
  delayed.hold = false;
  delayed.resolve = null;
  delayed.signal = null;
});
const base = resolveShapes([{ kind: 'rectangle', centre: { x: 0, y: 0 }, width: 10, height: 10 }]);
const layer = newArtworkLayer('stencil', 'Stencil', base);
const selection = {
  ids: selectionItems(base).map((i) => i.id),
  sourceIds: [],
  result: null,
  matchIndices: [],
} as unknown as PatternSelection;
function setup() {
  const onOverlay = vi.fn(),
    onPick = vi.fn(),
    apply = vi.fn(async () => true),
    toggle = vi.fn();
  const editing = {
    disabled: false,
    onAction: vi.fn(),
    onReplacement: apply,
    onReplacementToggle: toggle,
  };
  const mounted = render(
    createElement(ReplacementPanel, { layer, selection, editing, onOverlay, onPick }),
  );
  return { ...mounted, onOverlay, onPick, apply, toggle, editing };
}
async function upload() {
  fireEvent.click(screen.getByText('Replace selected matches…'));
  const source = readFileSync('tests/fixtures/stencil/windows.dxf', 'utf8');
  const file = new File([source], 'windows.dxf', { type: 'application/dxf' });
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(source) });
  fireEvent.change(screen.getByLabelText('Upload replacement artwork'), {
    target: { files: [file] },
  });
  await waitFor(() => expect(screen.getByText('Confirm units and layers')).toBeTruthy());
  fireEvent.click(screen.getByText('Confirm units and layers'));
  await waitFor(() => expect(screen.getByLabelText('Replacement pattern preview')).toBeTruthy());
}
describe('pattern replacement user workflow', () => {
  it('retains selected DXF opening semantics when adjusting an applied operation', async () => {
    const ui = setup();
    fireEvent.click(screen.getByText('Replace selected matches…'));
    const source = readFileSync('tests/fixtures/dxf-simplification/grid.dxf', 'utf8');
    const file = new File([source], 'grid.dxf');
    Object.defineProperty(file, 'text', { value: async () => source });
    fireEvent.change(screen.getByLabelText('Upload replacement artwork'), {
      target: { files: [file] },
    });
    await screen.findByText('Confirm units and layers');
    fireEvent.click(screen.getByLabelText('LWPOLYLINE (4)'));
    fireEvent.change(screen.getByLabelText('DXF boundary interpretation'), {
      target: { value: 'openings' },
    });
    fireEvent.click(screen.getByText('Confirm units and layers'));
    await screen.findByLabelText('Replacement pattern preview');
    fireEvent.click(screen.getByRole('button', { name: 'Preview replacement', exact: true }));
    await screen.findByRole('button', { name: 'Apply replacement', exact: true });
    fireEvent.click(screen.getByRole('button', { name: 'Apply replacement', exact: true }));
    await waitFor(() => expect(ui.apply).toHaveBeenCalledTimes(1));
    const operation = (
      ui.apply.mock.calls[0] as unknown as [
        string,
        GeometryDocument,
        ArtworkReplacement<GeometryDocument>,
      ]
    )[2];
    expect(JSON.parse(operation.recipe).dxfSettings).toEqual({
      mode: 'openings',
      types: ['CIRCLE'],
    });
    expect(operation.inserted.areaMm2).toBeCloseTo(Math.PI, 8);
    ui.rerender(
      createElement(ReplacementPanel, {
        layer: replacementLayer(layer, [operation], replayReplacements(base, [operation])),
        selection,
        editing: ui.editing,
        onOverlay: ui.onOverlay,
        onPick: ui.onPick,
      }),
    );
    fireEvent.click(screen.getByText('Adjust'));
    await screen.findByLabelText('DXF boundary interpretation');
    expect((screen.getByLabelText('DXF boundary interpretation') as HTMLSelectElement).value).toBe(
      'openings',
    );
    expect((screen.getByLabelText('LWPOLYLINE (4)') as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByText('Confirm units and layers'));
    await screen.findByLabelText('Replacement pattern preview');
  });
  it.each(['svg', 'gbr'] as const)(
    'imports physical %s, applies it and restores its format during adjustment',
    async (format) => {
      const ui = setup();
      fireEvent.click(screen.getByText('Replace selected matches…'));
      const source =
        format === 'gbr'
          ? readFileSync('tests/fixtures/gerber/f004-clear-hole.gbr', 'utf8')
          : '<svg xmlns="http://www.w3.org/2000/svg" width="8mm" height="8mm" viewBox="0 0 8 8"><path fill-rule="evenodd" d="M0 0H8V8H0Z M2 2H6V6H2Z"/></svg>';
      const file = new File([source], format === 'gbr' ? 'ring.gtl' : 'ring.svg');
      Object.defineProperty(file, 'text', { value: () => Promise.resolve(source) });
      fireEvent.change(screen.getByLabelText('Upload replacement artwork'), {
        target: { files: [file] },
      });
      await screen.findByLabelText('Replacement pattern preview');
      expect(screen.queryByLabelText('DXF drawing units')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Preview replacement', exact: true }));
      await screen.findByRole('button', { name: 'Apply replacement', exact: true });
      fireEvent.click(screen.getByRole('button', { name: 'Apply replacement', exact: true }));
      await waitFor(() => expect(ui.apply).toHaveBeenCalledTimes(1));
      const operation = (
        ui.apply.mock.calls[0] as unknown as [
          string,
          GeometryDocument,
          ArtworkReplacement<GeometryDocument>,
        ]
      )[2];
      expect(JSON.parse(operation.recipe).format).toBe(format);
      expect(operation.inserted.areaMm2).toBe(48);
      expect(operation.inserted.holes).toBe(1);
      const modified = replacementLayer(layer, [operation], replayReplacements(base, [operation]));
      ui.rerender(
        createElement(ReplacementPanel, {
          layer: modified,
          selection,
          editing: ui.editing,
          onOverlay: ui.onOverlay,
          onPick: ui.onPick,
        }),
      );
      fireEvent.click(screen.getByText('Adjust'));
      await screen.findByLabelText('Replacement pattern preview');
      fireEvent.click(screen.getByRole('button', { name: 'Preview replacement', exact: true }));
      await screen.findByRole('button', { name: 'Apply adjustment', exact: true });
    },
  );
  it('requires acceptance of reported web warnings and resets acceptance after geometry changes', async () => {
    setup();
    await upload();
    fireEvent.change(screen.getByLabelText('Minimum web (mm)'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview replacement', exact: true }));
    const apply = await screen.findByRole('button', { name: 'Apply replacement', exact: true });
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('Accept reported geometry warnings'));
    expect((apply as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Replacement offset X (mm)'), {
      target: { value: '1' },
    });
    expect(screen.queryByRole('button', { name: 'Apply replacement', exact: true })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Preview replacement', exact: true }));
    await screen.findByRole('button', { name: 'Apply replacement', exact: true });
    expect(
      (screen.getByLabelText('Accept reported geometry warnings') as HTMLInputElement).checked,
    ).toBe(false);
  });
  it('restores an applied operation for adjustment and replays its changed geometry', async () => {
    const ui = setup();
    await upload();
    fireEvent.click(screen.getByRole('button', { name: 'Preview replacement', exact: true }));
    await screen.findByRole('button', { name: 'Apply replacement', exact: true });
    fireEvent.click(screen.getByRole('button', { name: 'Apply replacement', exact: true }));
    await waitFor(() => expect(ui.apply).toHaveBeenCalledTimes(1));
    const operation = (
      ui.apply.mock.calls[0] as unknown as [
        string,
        GeometryDocument,
        ArtworkReplacement<GeometryDocument>,
      ]
    )[2];
    const modified = replacementLayer(layer, [operation], replayReplacements(base, [operation]));
    ui.rerender(
      createElement(ReplacementPanel, {
        layer: modified,
        selection,
        editing: ui.editing,
        onOverlay: ui.onOverlay,
        onPick: ui.onPick,
      }),
    );
    fireEvent.click(screen.getByText('Adjust'));
    await screen.findByText('Confirm units and layers');
    fireEvent.click(screen.getByText('Confirm units and layers'));
    await screen.findByLabelText('Replacement pattern preview');
    fireEvent.change(screen.getByLabelText('Replacement offset X (mm)'), {
      target: { value: '2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Preview replacement', exact: true }));
    await screen.findByRole('button', { name: 'Apply adjustment', exact: true });
    const overlay = ui.onOverlay.mock.calls.at(-1)?.[0];
    expect(overlay.preview.geometry.boundsMm.min.x).toBe(-4);
    expect(overlay.preview.geometry.boundsMm.max.x).toBe(8);
    fireEvent.click(screen.getByRole('button', { name: 'Apply adjustment', exact: true }));
    await waitFor(() => expect(ui.apply).toHaveBeenCalledTimes(2));
    expect((ui.apply.mock.calls[1] as unknown as unknown[])[3]).toBe(operation.id);
  });
  it('requires explicit import confirmation, previews canonical changes and applies one named operation', async () => {
    const ui = setup();
    await upload();
    expect(
      (
        screen.getByRole('button', {
          name: 'Preview replacement',
          exact: true,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Preview replacement', exact: true }));
    await waitFor(() =>
      expect(screen.getByLabelText('Replacement summary').textContent).toContain(
        '100.000 → 48.000',
      ),
    );
    await waitFor(() =>
      expect(ui.onOverlay.mock.calls.at(-1)?.[0]?.preview.geometry.areaMm2).toBe(48),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Apply replacement', exact: true }));
    await waitFor(() => expect(ui.apply).toHaveBeenCalledTimes(1));
    const [id, owner, operation] = ui.apply.mock.calls[0] as unknown as [
      string,
      GeometryDocument,
      { name: string; recipe: string; inserted: GeometryDocument },
    ];
    expect(id).toBe('stencil');
    expect(owner).toBe(base);
    expect(operation.inserted.holes).toBe(3);
    expect(JSON.parse(operation.recipe).units).toBe('mm');
    expect(base.areaMm2).toBe(100);
  });
  it('invalidates preview after offsets, unit changes and layer geometry changes', async () => {
    const ui = setup();
    await upload();
    fireEvent.click(screen.getByRole('button', { name: 'Preview replacement', exact: true }));
    await screen.findByRole('button', { name: 'Apply replacement', exact: true });
    fireEvent.change(screen.getByLabelText('Replacement offset X (mm)'), {
      target: { value: '2' },
    });
    expect(screen.queryByRole('button', { name: 'Apply replacement', exact: true })).toBeNull();
    expect(ui.onOverlay.mock.calls.at(-1)?.[0]).toBeNull();
    fireEvent.change(screen.getByLabelText('DXF drawing units'), { target: { value: 'in' } });
    expect(screen.queryByLabelText('Replacement pattern preview')).toBeNull();
    expect(
      (
        screen.getByRole('button', {
          name: 'Preview replacement',
          exact: true,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    ui.rerender(
      createElement(ReplacementPanel, {
        layer: { ...layer, geometry: resolveShapes([]) },
        selection,
        editing: ui.editing,
        onOverlay: ui.onOverlay,
        onPick: ui.onPick,
      }),
    );
    expect(screen.queryByLabelText('Upload replacement artwork')).toBeNull();
  });
  it('connects snapped board anchors and rejects a two-point distance mismatch', async () => {
    const ui = setup();
    await upload();
    fireEvent.change(screen.getByLabelText('Replacement alignment'), {
      target: { value: 'twoPoint' },
    });
    fireEvent.click(screen.getByText('Pick target a'));
    const callback = [...ui.onPick.mock.calls]
      .reverse()
      .find((call) => typeof call[0] === 'function')?.[0];
    await act(async () => callback({ x: 5, y: 6 }));
    expect((screen.getByLabelText('Target A X (mm)') as HTMLInputElement).value).toBe('5');
    fireEvent.change(screen.getByLabelText('Target B X (mm)'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview replacement', exact: true }));
    await screen.findByText(/Anchor distances differ/);
    expect(screen.queryByRole('button', { name: 'Apply replacement', exact: true })).toBeNull();
  });
  it('cancels pending work and cannot restore a late preview', async () => {
    const ui = setup();
    await upload();
    delayed.hold = true;
    fireEvent.click(screen.getByRole('button', { name: 'Preview replacement', exact: true }));
    await screen.findByText('Cancel pattern preview');
    const late = delayed.resolve;
    fireEvent.click(screen.getByText('Cancel pattern preview'));
    expect(delayed.signal?.aborted).toBe(true);
    await act(async () => late?.());
    expect(screen.queryByRole('button', { name: 'Apply replacement', exact: true })).toBeNull();
    expect(ui.onOverlay.mock.calls.at(-1)?.[0]).toBeNull();
  });
});
