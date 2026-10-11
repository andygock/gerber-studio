// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import Home from '../../apps/web/app/page.js';
import type { ImportFile } from '../../apps/web/import/board.js';
import * as config from '../../apps/web/import/config.js';

const workerMode = vi.hoisted(() => ({ delay: false }));
vi.mock('../../apps/web/import/worker', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../apps/web/import/worker.js')>();
  return {
    ...original,
    processInWorker: vi.fn(
      (source: string, signal: AbortSignal, onProgress: (message: string) => void) => {
        onProgress('Parsing and resolving geometry');
        if (workerMode.delay)
          return new Promise((_, reject) =>
            signal.addEventListener('abort', () => reject(original.abortError()), { once: true }),
          );
        return Promise.resolve({ ...interpretGerber(source), processingMs: 1 });
      },
    ),
  };
});
beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private callback: () => void) {}
      observe() {
        this.callback();
      }
      disconnect() {}
    },
  );
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientWidth', { get: () => 850 });
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientHeight', { get: () => 550 });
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
  workerMode.delay = false;
});
const file = (name: string, fixture: string) => {
  const text = readFileSync(fixture, 'utf8');
  return { name, size: text.length, text: async () => text };
};
const mm = () => file('board.gbr', 'tests/fixtures/gerber/f005-layer-mm-rectangle.gbr');
const inch = () => file('board.gbr', 'tests/fixtures/gerber/f006-layer-inch-circle.gbr');
const picker = (files: readonly ImportFile[]) =>
  fireEvent.change(screen.getByLabelText('Choose Gerber files'), { target: { files } });

describe('DOM picker/drop and desktop controls', () => {
  it('hides G54 deprecation warnings by default while retaining source diagnostics', async () => {
    const source = readFileSync(
      'tests/fixtures/gerber/f005-layer-mm-rectangle.gbr',
      'utf8',
    ).replace('D10*', 'G54D10*');
    expect(interpretGerber(source).diagnostics.some((d) => d.code === 'LEGACY_SYNTAX')).toBe(true);
    render(createElement(Home));
    picker([{ name: 'legacy.gbr', size: source.length, text: async () => source }]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy());
    expect(screen.queryByText(/LEGACY_SYNTAX:/)).toBeNull();
  });
  it('renders repeated macro warnings without duplicate keys through layer updates', async () => {
    const originalVisibility = config.isDiagnosticVisible;
    const visibility = vi
      .spyOn(config, 'isDiagnosticVisible')
      .mockImplementation((d) => originalVisibility(d, false));
    const source = readFileSync('tests/fixtures/legacy/l001.gbr', 'utf8').replace(
      '%ADD10Mutable,2*%',
      '%ADD10Mutable,2*%%ADD11Mutable,3*%',
    );
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      render(createElement(Home));
      picker([{ name: 'reassigned.gbr', size: source.length, text: async () => source }]);
      await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy());
      const layer = screen.getByRole('region', { name: 'Layer 1' });
      expect(within(layer).getAllByText(/MACRO_VARIABLE_REASSIGNMENT:/)).toHaveLength(4);
      fireEvent.change(screen.getByLabelText('Name of layer 1'), { target: { value: 'Paste' } });
      fireEvent.click(within(layer).getByRole('checkbox'));
      expect(within(layer).getAllByText(/MACRO_VARIABLE_REASSIGNMENT:/)).toHaveLength(4);
      expect(errors).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
      visibility.mockRestore();
    }
  });
  it('shows preserved file and object attributes from the interpreted Worker result', async () => {
    render(createElement(Home));
    picker([file('attributes.gbr', 'tests/fixtures/m06/f037.gbr')]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy());
    const inspector = screen.getByRole('region', { name: 'Layer inspector' });
    expect(within(inspector).getByText('Copper, L1, Top')).toBeTruthy();
    expect(within(inspector).getByText('.N: N1 · .P: U1, 1')).toBeTruthy();
    expect(within(inspector).getByText('.N: N2 · .P: U1, 1')).toBeTruthy();
  });
  it('multiple picker, repeated drop, duplicate names and errors preserve physical alignment', async () => {
    render(createElement(Home));
    picker([mm(), inch()]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy());
    expect(screen.getByRole('status', { name: 'Import status' }).textContent).toContain(
      '2 imported, 0 rejected, 1 duplicate names retained',
    );
    expect(screen.getByRole('status', { name: 'Import status' }).textContent).toContain(
      '(22.400, 10.160)–(28.400, 15.240)',
    );
    const layer = screen.getByRole('region', { name: 'Layer 1' });
    fireEvent.click(within(layer).getByRole('checkbox'));
    expect((within(layer).getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
    const drop = screen.getByRole('region', { name: 'Aligned Gerber preview' }),
      dataTransfer = {
        files: [mm(), { name: 'bad.gbr', size: 4, text: async () => 'M02*' }],
        dropEffect: '',
      };
    fireEvent.dragOver(drop, { dataTransfer });
    expect(screen.getByText('Drop files to append layers')).toBeTruthy();
    expect(dataTransfer.dropEffect).toBe('copy');
    fireEvent.drop(drop, { dataTransfer });
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (4)' })).toBeTruthy());
    expect(screen.getByRole('status', { name: 'Import status' }).textContent).toContain(
      '1 imported, 1 rejected',
    );
    expect(
      (
        within(screen.getByRole('region', { name: 'Layer 1' })).getByRole(
          'checkbox',
        ) as HTMLInputElement
      ).checked,
    ).toBe(false);
    expect(
      within(screen.getByRole('region', { name: 'Layer 4' }))
        .getByRole('button', { name: 'SVG artwork' })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(screen.getByText(/MISSING_STATE:/)).toBeTruthy();
  });
  it('rename, opacity, reorder/remove and keyboard zoom leave physical measurements invariant', async () => {
    render(createElement(Home));
    picker([mm(), inch()]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Name of layer 1'), { target: { value: 'Copper' } });
    fireEvent.change(screen.getByLabelText('Colour of layer 1'), { target: { value: '#4488cc' } });
    expect((screen.getByLabelText('Colour of layer 1') as HTMLInputElement).value).toBe('#4488cc');
    fireEvent.change(screen.getByLabelText('Opacity of layer 1'), { target: { value: '0.5' } });
    expect(screen.getByText('50%')).toBeTruthy();
    const canvas = screen.getByLabelText(/^Gerber canvas:/),
      scale = Number(canvas.getAttribute('data-scale'));
    fireEvent.keyDown(canvas, { key: '+' });
    expect(Number(canvas.getAttribute('data-scale'))).toBeCloseTo(scale * 1.5, 8);
    fireEvent.contextMenu(canvas, { clientX: 400, clientY: 200 });
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Measure' }));
    const point = (x: string, y: string) => {
      fireEvent.change(screen.getByLabelText('Measure X (mm)'), { target: { value: x } });
      fireEvent.change(screen.getByLabelText('Measure Y (mm)'), { target: { value: y } });
      fireEvent.click(screen.getByRole('button', { name: 'Add point' }));
    };
    point('22.4', '10.16');
    point('25.4', '14.16');
    expect(screen.getByLabelText('Measured distance').textContent).toContain('5.000 mm');
    fireEvent.keyDown(canvas, { key: '-' });
    expect(screen.getByLabelText('Measured distance').textContent).toContain('5.000 mm');
    fireEvent.click(screen.getByLabelText('Move layer 1 down'));
    expect((screen.getByLabelText('Name of layer 2') as HTMLInputElement).value).toBe('Copper');
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Layer 2' })).getByRole('button', {
        name: 'Remove',
      }),
    );
    expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy();
    fireEvent.keyDown(canvas, { key: 'Escape' });
    expect(screen.getByLabelText('Measured distance').textContent).toBe('No measurement');
  });
  it('skips input roots beyond retained capacity and never reads when full', async () => {
    render(createElement(Home));
    let reads = 0;
    const files = Array.from({ length: 40 }, (_, i) => ({
      name: `${i}.gbr`,
      size: 0,
      text: async () => {
        reads++;
        return 'M02*';
      },
    }));
    picker(files);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (32)' })).toBeTruthy());
    expect(reads).toBe(32);
    expect(screen.getByRole('status', { name: 'Import status' }).textContent).toContain(
      '8 inputs/entries exceed the layer limit',
    );
    picker([
      {
        name: 'full.zip',
        size: 22,
        text: async () => '',
        arrayBuffer: async () => {
          reads++;
          return new ArrayBuffer(22);
        },
      },
    ]);
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'Import status' }).textContent).toContain(
        '32 layer limit reached',
      ),
    );
    expect(reads).toBe(32);
  });
  it('cancel kills the pending batch and retains existing ready layers', async () => {
    render(createElement(Home));
    picker([mm()]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy());
    workerMode.delay = true;
    picker([inch()]);
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'Import status' }).textContent).toContain(
        'Parsing and resolving geometry',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel import' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Cancel import' }).hasAttribute('disabled')).toBe(
        true,
      ),
    );
    expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Import status' }).textContent).toContain(
      'Import cancelled; existing layers retained',
    );
  });
});
