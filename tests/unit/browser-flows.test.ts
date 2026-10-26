// @vitest-environment jsdom

import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { ProcessingProgress } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import Home from '../../apps/web/app/page.js';
import type { BatchRequest, PdfRequest } from '../../apps/web/export/worker';
import { type ImportFile, importFiles } from '../../apps/web/import/board.js';
import * as config from '../../apps/web/import/config.js';
import { DiagnosticsDialog } from '../../apps/web/layers/DiagnosticsDialog.js';
import type { ProjectRequest } from '../../apps/web/project/worker';

const workerMode = vi.hoisted(() => ({
  delay: false,
  report: null as ((message: string, progress?: ProcessingProgress) => void) | null,
}));
const exportMode = vi.hoisted(() => ({
  delay: false,
  requests: [] as (BatchRequest | PdfRequest)[],
  bytes: null as Uint8Array | null,
}));
// Run real movement/comparison jobs behind the Worker seam for board/history publication checks.
vi.mock('../../apps/web/artwork/replacement-worker', async () => {
  const { executeReplacementJob } = await import('../../apps/web/workers/replacement');
  return {
    replacementInWorker: async (job: import('../../apps/web/workers/replacement').ReplacementJob) =>
      executeReplacementJob(job),
  };
});

const projectMode = vi.hoisted(() => ({ delay: false, bytes: null as Uint8Array | null }));
// Exercise actual project persistence behind the transport seam; separate Worker tests cover termination
// and late callbacks, while these DOM cases cover menu/download/drop routing and atomic publication.
vi.mock('../../apps/web/project/worker', async () => {
  const { encodeProject, decodeProject } = await import('../../apps/web/project/codec');
  const { abortError } = await import('../../apps/web/import/worker');
  return {
    projectInWorker: async (request: ProjectRequest, signal: AbortSignal) => {
      if (projectMode.delay)
        return new Promise((_, reject) =>
          signal.addEventListener('abort', () => reject(abortError()), { once: true }),
        );
      if (request.kind === 'open')
        return { kind: 'opened', snapshot: await decodeProject(request.bytes) };
      projectMode.bytes = await encodeProject(request.snapshot);
      return { kind: 'saved', bytes: projectMode.bytes };
    },
  };
});
// Use the real serializers behind the transport seam; native Worker/download execution is checked separately.
vi.mock('../../apps/web/export/worker', async () => {
  const { exportPdfLayers } = await import('@gerber-studio/exporter-pdf');
  const { exportBatch } = await import('../../apps/web/export/batch');
  const { abortError } = await import('../../apps/web/import/worker');
  const run = async (request: BatchRequest | PdfRequest, signal: AbortSignal) => {
    exportMode.requests.push(request);
    if (exportMode.delay)
      return new Promise<Uint8Array>((_, reject) =>
        signal.addEventListener('abort', () => reject(abortError()), { once: true }),
      );
    const bytes =
      'kind' in request
        ? await exportPdfLayers(request.layers, request.options)
        : await exportBatch(request.layers, request.options);
    exportMode.bytes = bytes;
    return bytes;
  };
  return {
    exportInWorker: (request: BatchRequest, signal: AbortSignal) => run(request, signal),
    exportPdfInWorker: (request: Omit<PdfRequest, 'kind'>, signal: AbortSignal) =>
      run({ kind: 'pdf', ...request }, signal),
  };
});
// These DOM flows use real interpreter results behind an in-process Worker stub; progress and cancel UI are exercised here, while Worker termination, stale-message handling and queue concurrency are covered in dedicated worker/import tests.
vi.mock('../../apps/web/import/worker', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../apps/web/import/worker.js')>();
  return {
    ...original,
    processInWorker: vi.fn(
      (
        source: string,
        signal: AbortSignal,
        onProgress: (message: string, progress?: ProcessingProgress) => void,
      ) => {
        workerMode.report = onProgress;
        onProgress('Combining geometry operations: 64/128', {
          stage: 'Combining geometry operations',
          completed: 64,
          total: 128,
        });
        if (workerMode.delay)
          return new Promise((_, reject) =>
            signal.addEventListener('abort', () => reject(original.abortError()), { once: true }),
          );
        return Promise.resolve({ ...interpretGerber(source), processingMs: 1 });
      },
    ),
  };
});
// jsdom lacks native dialog, canvas and layout behaviour. These shims expose deterministic open/focus/size state; native focus trapping, pixels and desktop acceptance need separate browser evidence.
beforeAll(() => {
  Object.defineProperty(globalThis.crypto, 'subtle', {
    configurable: true,
    value: webcrypto.subtle,
  });
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:pdf-test'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute('open', '');
      this.querySelector<HTMLButtonElement>('button')?.focus();
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.removeAttribute('open');
    },
  });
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
        // Marquee dash feedback uses the native canvas API; geometry remains covered by real queries.
        setLineDash() {},
        closePath() {},
        fill() {},
      }) as unknown as CanvasRenderingContext2D,
  );
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  workerMode.delay = false;
  workerMode.report = null;
  exportMode.delay = false;
  exportMode.requests = [];
  exportMode.bytes = null;
  projectMode.delay = false;
  projectMode.bytes = null;
  vi.mocked(URL.createObjectURL).mockClear();
});
const file = (name: string, fixture: string) => {
  const text = readFileSync(fixture, 'utf8');
  return { name, size: text.length, text: async () => text };
};
const mm = () => file('board.gbr', 'tests/fixtures/gerber/f005-layer-mm-rectangle.gbr');
const inch = () => file('board.gbr', 'tests/fixtures/gerber/f006-layer-inch-circle.gbr');
const picker = (files: readonly ImportFile[]) =>
  fireEvent.change(screen.getByLabelText('Choose Gerber, SVG or DXF files'), { target: { files } });

function openLayerMenu(index: number) {
  fireEvent.contextMenu(screen.getByRole('region', { name: `Layer ${index}` }), {
    clientX: 100,
    clientY: 100,
  });
}
function layerAction(index: number, label: string) {
  openLayerMenu(index);
  fireEvent.click(screen.getByRole('menuitem', { name: label }));
}
function confirmPdf(zip = false) {
  const dialog = screen.getByRole('dialog', {
    name: zip ? 'Export PDF ZIP' : 'Export PDF',
  });
  fireEvent.click(within(dialog).getByRole('button', { name: zip ? 'Export ZIP' : 'Export PDF' }));
}
function renameLayer(index: number, value: string) {
  layerAction(index, 'Rename…');
  const input = screen.getByLabelText(`Name of layer ${index}`);
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: 'Enter' });
}
// jsdom does not supply a native file-drop DataTransfer flow here; this helper injects a synthetic transfer into a MouseEvent to exercise the application drop handler, not OS dragging or browser drag semantics.
function dragAt(
  target: HTMLElement,
  type: 'dragover' | 'drop',
  dataTransfer: object,
  clientY: number,
) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY });
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
  fireEvent(target, event);
}

describe('project menus, drops and atomic session replacement', () => {
  const menu = (label: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'File menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: label }));
  };
  const projectFile = (bytes: Uint8Array, name = 'saved-board.gerberstudio'): ImportFile => ({
    name,
    size: bytes.length,
    text: async () => '',
    arrayBuffer: async () => Uint8Array.from(bytes).buffer,
  });
  const savedBytes = async () => {
    menu('Save project');
    const dialog = await screen.findByRole('dialog', { name: 'Save project as' });
    fireEvent.change(within(dialog).getByLabelText('Save project filename'), {
      target: { value: 'saved-board' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save project' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Import status').textContent).toContain('Project saved:'),
    );
    if (!projectMode.bytes) throw new Error('Missing saved project');
    return Uint8Array.from(projectMode.bytes);
  };
  it('saves a compressed project then reopens it by drop with names, visibility and empty undo', async () => {
    render(createElement(Home));
    picker([mm(), inch()]);
    await screen.findByRole('heading', { name: 'Layers (2)' });
    renameLayer(1, 'Hidden inch');
    fireEvent.click(screen.getByLabelText('Visible Hidden inch'));
    expect(screen.getByLabelText('Project filename').textContent).toContain('*');
    const bytes = await savedBytes();
    expect(screen.getByLabelText('Project filename').textContent).toBe('saved-board.gerberstudio');
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    menu('New project');
    expect(screen.getByRole('heading', { name: 'Layers (0)' })).toBeTruthy();
    fireEvent.drop(screen.getByLabelText('Aligned Gerber preview'), {
      dataTransfer: { files: [projectFile(bytes)] },
    });
    await screen.findByRole('heading', { name: 'Layers (2)' });
    expect((screen.getByLabelText('Visible Hidden inch') as HTMLInputElement).checked).toBe(false);
    expect(screen.getByLabelText('Project filename').textContent).toBe('saved-board.gerberstudio');
    fireEvent.click(screen.getByRole('button', { name: 'Edit menu' }));
    expect((screen.getByRole('menuitem', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByRole('menuitem', { name: 'Redo' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.keyDown(screen.getByLabelText(/Gerber canvas/), { key: 'Escape' });
  });
  it('uses the dedicated picker and retains the current board after invalid files or declined replacement', async () => {
    render(createElement(Home));
    picker([mm()]);
    await screen.findByRole('heading', { name: 'Layers (1)' });
    const bytes = await savedBytes();
    renameLayer(1, 'Unsaved rename');
    fireEvent.change(screen.getByLabelText('Open project file'), {
      target: { files: [projectFile(bytes)] },
    });
    const confirm = await screen.findByRole('dialog', { name: 'Unsaved project changes' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Import status').textContent).toContain(
        'current project retained',
      ),
    );
    expect(screen.getByLabelText('Select layer 1: Unsaved rename')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Open project file'), {
      target: { files: [projectFile(new Uint8Array([1, 2, 3]))] },
    });
    await waitFor(() =>
      expect(screen.getByLabelText('Import status').textContent).toContain('Project open failed:'),
    );
    expect(screen.queryByRole('dialog', { name: 'Unsaved project changes' })).toBeNull();
    expect(screen.getByLabelText('Select layer 1: Unsaved rename')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Open project file'), {
      target: { files: [projectFile(bytes)] },
    });
    const replacement = await screen.findByRole('dialog', { name: 'Unsaved project changes' });
    fireEvent.click(within(replacement).getByRole('button', { name: 'Discard changes' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Import status').textContent).toContain('Project opened:'),
    );
    expect(screen.getByLabelText('Select layer 1: board.gbr')).toBeTruthy();
    expect(screen.getByLabelText('Project filename').textContent).toBe('saved-board.gerberstudio');
  });
  it('supports project loading through the layers drop area and rejects mixed drops', async () => {
    render(createElement(Home));
    picker([mm()]);
    await screen.findByRole('heading', { name: 'Layers (1)' });
    const bytes = await savedBytes();
    menu('New project');
    fireEvent.drop(screen.getByRole('region', { name: 'Layers' }), {
      dataTransfer: { files: [projectFile(bytes), inch()] },
    });
    expect(screen.getByLabelText('Import status').textContent).toContain(
      'Open one project at a time',
    );
    expect(screen.getByRole('heading', { name: 'Layers (0)' })).toBeTruthy();
    fireEvent.drop(screen.getByRole('region', { name: 'Layers' }), {
      dataTransfer: { files: [projectFile(bytes)] },
    });
    await screen.findByRole('heading', { name: 'Layers (1)' });
    expect(screen.getByLabelText('Import status').textContent).toContain('Project opened:');
  });
  it('cancels live project loading without losing layers and prevents concurrent imports', async () => {
    render(createElement(Home));
    picker([mm()]);
    await screen.findByRole('heading', { name: 'Layers (1)' });
    const bytes = await savedBytes();
    projectMode.delay = true;
    fireEvent.change(screen.getByLabelText('Open project file'), {
      target: { files: [projectFile(bytes)] },
    });
    await screen.findByRole('button', { name: 'Cancel project operation' });
    picker([inch()]);
    expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel project operation' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Import status').textContent).toContain(
        'Project open cancelled',
      ),
    );
    expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy();
  });
  it('supports Save As and keyboard save while respecting filename cancellation', async () => {
    render(createElement(Home));
    expect(screen.getByLabelText('Project filename').textContent).toBe('Untitled.gerberstudio');
    menu('Save project as…');
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Save project as' })).getByRole('button', {
        name: 'Cancel',
      }),
    );
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByLabelText(/Gerber canvas/), {
      key: 's',
      ctrlKey: true,
      shiftKey: true,
    });
    const dialog = screen.getByRole('dialog', { name: 'Save project as' });
    fireEvent.change(within(dialog).getByLabelText('Save project filename'), {
      target: { value: 'keyboard-project' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save project' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Import status').textContent).toContain(
        'Project saved: keyboard-project.gerberstudio',
      ),
    );
    expect(screen.getByLabelText('Project filename').textContent).toBe(
      'keyboard-project.gerberstudio',
    );
    const choose = vi.spyOn(screen.getByLabelText('Open project file'), 'click');
    menu('Open project…');
    expect(choose).toHaveBeenCalledOnce();
    choose.mockRestore();
  });
  it('cancels filename/discard dialogs with Escape and blocks drops while deciding', async () => {
    render(createElement(Home));
    menu('Save project as…');
    picker([mm()]);
    expect(screen.getByRole('heading', { name: 'Layers (0)' })).toBeTruthy();
    const dialog = screen.getByRole('dialog', { name: 'Save project as' });
    fireEvent(dialog, new Event('cancel', { bubbles: true, cancelable: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    picker([mm()]);
    await screen.findByRole('heading', { name: 'Layers (1)' });
    menu('New project');
    const discard = screen.getByRole('dialog', { name: 'Unsaved project changes' });
    fireEvent(discard, new Event('cancel', { bubbles: true, cancelable: true }));
    expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy();
    menu('New project');
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Unsaved project changes' })).getByRole('button', {
        name: 'Discard changes',
      }),
    );
    await screen.findByRole('heading', { name: 'Layers (0)' });
    expect(screen.getByLabelText('Project filename').textContent).toBe('Untitled.gerberstudio');
  });
});

describe('DXF review drop routing', () => {
  it('imports recognised DXF flashes and outline as one undoable Gerber transaction', async () => {
    render(createElement(Home));
    // Two radius-1 disks and an enclosing 12 × 8 rectangle, specified independently.
    const text =
      '0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n' +
      [0, 4].map((x) => `0\nCIRCLE\n8\n0\n10\n${x}\n20\n2\n40\n1\n`).join('') +
      '0\nLWPOLYLINE\n8\n0\n90\n4\n70\n1\n10\n-2\n20\n-2\n10\n10\n20\n-2\n10\n10\n20\n6\n10\n-2\n20\n6\n0\nENDSEC\n0\nEOF\n';
    picker([{ name: 'stencil.dxf', size: text.length, text: async () => text }]);
    await waitFor(() =>
      expect(screen.getByLabelText('Gerber recognition').textContent).toContain('Flashes: 2'),
    );
    expect(screen.getByRole('heading', { name: 'Layers (0)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Import as Gerber' }));
    await screen.findByRole('heading', { name: 'Layers (2)' });
    expect(screen.queryByRole('dialog', { name: 'Import / simplify DXF' })).toBeNull();
    expect(screen.getByLabelText('Import status').textContent).toContain('shared apertures');
    fireEvent.click(screen.getByRole('button', { name: 'Edit menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Undo/ }));
    expect(screen.getByRole('heading', { name: 'Layers (0)' })).toBeTruthy();
  });
  it.each(['canvas', 'layers', 'workspace'] as const)(
    'routes a DXF from the %s into review without a rejected Gerber layer',
    async (surface) => {
      render(createElement(Home));
      const target =
        surface === 'canvas'
          ? screen.getByLabelText('Aligned Gerber preview')
          : surface === 'layers'
            ? screen.getByRole('region', { name: 'Layers' })
            : screen.getByRole('main');
      fireEvent.drop(target, {
        dataTransfer: {
          files: [file('grid.dxf', 'tests/fixtures/dxf-simplification/grid.dxf')],
          types: ['Files'],
        },
      });
      const dialog = await screen.findByRole('dialog', { name: 'Import / simplify DXF' });
      await within(dialog).findByText(/8 entities · 6.000 × 8.000/);
      expect(screen.getByRole('heading', { name: 'Layers (0)' })).toBeTruthy();
      fireEvent.click(within(dialog).getByText('Add circles as openings'));
      await screen.findByRole('heading', { name: 'Layers (1)' });
      expect(screen.queryByRole('dialog', { name: 'Import / simplify DXF' })).toBeNull();
      expect(screen.getByRole('region', { name: 'Layer inspector' }).textContent).toContain(
        '3.141593',
      );
    },
  );
  it('rejects a mixed DXF/artwork drop before either input is published', async () => {
    render(createElement(Home));
    fireEvent.drop(screen.getByRole('main'), {
      dataTransfer: {
        files: [file('grid.dxf', 'tests/fixtures/dxf-simplification/grid.dxf'), mm()],
        types: ['Files'],
      },
    });
    await screen.findByText('Open one DXF at a time, separately from other files.');
    expect(screen.getByRole('heading', { name: 'Layers (0)' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Import / simplify DXF' })).toBeNull();
  });
});

describe('DOM picker/drop and desktop controls', () => {
  it('shares PDF settings with hidden per-layer exports and main visible PDF exports', async () => {
    render(createElement(Home));
    picker([file('ring.gbr', 'tests/fixtures/gerber/f004-clear-hole.gbr')]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Export menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export settings…' }));
    fireEvent.change(screen.getByLabelText('Export format'), { target: { value: 'pdf' } });
    expect((screen.getByLabelText('PDF scale') as HTMLSelectElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('PDF page size'), { target: { value: 'a4' } });
    fireEvent.change(screen.getByLabelText('PDF scale'), { target: { value: 'fit' } });
    fireEvent.change(screen.getByLabelText('PDF orientation'), { target: { value: 'landscape' } });
    expect(screen.queryByLabelText('PDF appearance')).toBeNull();
    fireEvent.change(screen.getByLabelText('PDF margin (mm)'), { target: { value: '2' } });
    fireEvent.click(screen.getByLabelText('Close export settings'));
    fireEvent.click(screen.getByLabelText('Visible ring.gbr'));
    layerAction(1, 'Export layer PDF');
    expect(screen.getByRole('dialog', { name: 'Export PDF' })).toBeTruthy();
    expect(exportMode.requests).toHaveLength(0);
    confirmPdf();
    await waitFor(() =>
      expect(screen.getByLabelText('Import status').textContent).toContain(
        'fitted scale is labelled',
      ),
    );
    const request = exportMode.requests[0] as PdfRequest;
    expect(request.kind).toBe('pdf');
    expect(request.layers[0]?.visible).toBe(true);
    expect(request.layers[0]?.source).toBe('');
    expect(request.options).toMatchObject({
      pageSize: 'a4',
      scale: 'fit',
      orientation: 'landscape',
      appearance: 'black',
      marginMm: 2,
    });
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText('Visible ring.gbr'));
    fireEvent.click(screen.getByRole('button', { name: 'Export menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export settings…' }));
    fireEvent.change(screen.getByLabelText('Export format'), { target: { value: 'pdf' } });
    fireEvent.change(screen.getByLabelText('PDF page size'), { target: { value: 'artwork' } });
    expect((screen.getByLabelText('PDF scale') as HTMLSelectElement).value).toBe('actual');
    fireEvent.change(screen.getByLabelText('PDF mode'), { target: { value: 'outlines' } });
    fireEvent.change(screen.getByLabelText('PDF outline width (mm)'), { target: { value: '0.2' } });
    fireEvent.click(screen.getByLabelText('Close export settings'));
    fireEvent.click(screen.getByRole('button', { name: 'Export menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export visible PDF' }));
    confirmPdf();
    await waitFor(() =>
      expect(screen.getByLabelText('Import status').textContent).toContain(
        'print at Actual size / 100%',
      ),
    );
    expect((exportMode.requests[1] as PdfRequest).options).toMatchObject({
      mode: 'outlines',
      pageSize: 'artwork',
      scale: 'actual',
      strokeWidthMm: 0.2,
    });
    expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
  });
  it('exports PDF ZIP settings and cancels single PDF work without downloading', async () => {
    render(createElement(Home));
    picker([mm(), inch()]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Export menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export settings…' }));
    fireEvent.change(screen.getByLabelText('Export scope'), { target: { value: 'zip' } });
    fireEvent.change(screen.getByLabelText('Export format'), { target: { value: 'pdf' } });
    fireEvent.change(screen.getByLabelText('PDF mode'), { target: { value: 'artwork' } });
    fireEvent.change(screen.getByLabelText('Batch arrangement'), { target: { value: 'grouped' } });
    fireEvent.click(screen.getByLabelText('Close export settings'));
    fireEvent.click(screen.getByRole('button', { name: 'Export menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export ZIP' }));
    confirmPdf(true);
    await waitFor(() =>
      expect(screen.getByLabelText('Import status').textContent).toContain('ZIP exported'),
    );
    expect((exportMode.requests[0] as BatchRequest).options).toMatchObject({
      format: 'pdf',
      arrangement: 'grouped',
      pdf: { mode: 'artwork', scale: 'actual' },
    });
    exportMode.delay = true;
    fireEvent.click(screen.getByRole('button', { name: 'Export menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export visible PDF' }));
    confirmPdf();
    expect(screen.getByLabelText('Export progress')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Export menu' }));
    expect(
      (screen.getByRole('menuitem', { name: 'Export visible PDF' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Export settings…' }), {
      key: 'Escape',
    });
    fireEvent.click(screen.getByRole('button', { name: /Cancel/ }));
    await waitFor(() =>
      expect(screen.getByLabelText('Import status').textContent).toContain('Export cancelled'),
    );
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });
  it('shows PDF validation failures without downloading and disables empty layer PDF export', async () => {
    render(createElement(Home));
    picker([mm()]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Export menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export settings…' }));
    fireEvent.change(screen.getByLabelText('PDF page size'), { target: { value: 'a4' } });
    fireEvent.change(screen.getByLabelText('PDF margin (mm)'), { target: { value: '110' } });
    fireEvent.click(screen.getByLabelText('Close export settings'));
    layerAction(1, 'Export layer PDF');
    confirmPdf();
    await waitFor(() =>
      expect(screen.getByLabelText('Import status').textContent).toContain('PDF page dimensions'),
    );
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'File menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'New layer' }));
    openLayerMenu(2);
    expect(
      (screen.getByRole('menuitem', { name: 'Export layer PDF' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
  it('defaults PDF export to black outlines and cancels the modal without starting work', async () => {
    render(createElement(Home));
    picker([file('ring.gbr', 'tests/fixtures/gerber/f004-clear-hole.gbr')]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Export menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export visible PDF' }));
    const dialog = screen.getByRole('dialog', { name: 'Export PDF' });
    expect(within(dialog).getByRole('option', { name: 'Outline only (no fill)' })).toBeTruthy();
    expect((screen.getByLabelText('PDF mode') as HTMLSelectElement).value).toBe('outlines');
    expect(screen.queryByLabelText('PDF appearance')).toBeNull();
    expect(exportMode.requests).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(exportMode.requests).toHaveLength(0);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    layerAction(1, 'Export layer PDF');
    fireEvent(
      screen.getByRole('dialog', { name: 'Export PDF' }),
      new Event('cancel', { cancelable: true }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    layerAction(1, 'Export layer PDF');
    fireEvent.change(screen.getByLabelText('PDF mode'), { target: { value: 'artwork' } });
    confirmPdf();
    await waitFor(() => expect(exportMode.requests).toHaveLength(1));
    expect((exportMode.requests[0] as PdfRequest).options).toMatchObject({
      mode: 'artwork',
      appearance: 'black',
    });
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(1));
  });
  it('copies and cuts selected artwork without stealing shortcuts from text fields', async () => {
    render(createElement(Home));
    picker([file('hole.gbr', 'tests/fixtures/gerber/f004-clear-hole.gbr')]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Inspect menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Select pattern' }));
    fireEvent.click(screen.getByLabelText('Select item-0'));
    const canvas = screen.getByLabelText(/Gerber canvas/);
    fireEvent.keyDown(canvas, { key: 'c', ctrlKey: true });
    fireEvent.copy(canvas);
    fireEvent.keyDown(screen.getByLabelText('Select item-0'), { key: 'c', metaKey: true });
    expect(screen.getByLabelText('Import status').textContent).toContain('Copied 1 artwork items.');
    fireEvent.keyDown(screen.getByLabelText('Matching tolerance (mm)'), {
      key: 'x',
      ctrlKey: true,
    });
    expect(screen.getByLabelText('Selected items').textContent).toBe('1 selected');
    fireEvent.contextMenu(canvas, { clientX: 400, clientY: 200 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cut artwork' }));
    expect(screen.getByLabelText('Import status').textContent).toContain('Cut 1 artwork items.');
    // Delete is separately undoable and must not replace the artwork clipboard.
    fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true });
    fireEvent.click(screen.getByLabelText('Select item-0'));
    fireEvent.keyDown(canvas, { key: 'Delete' });
    expect(screen.getByLabelText('Import status').textContent).toContain(
      'Deleted 1 artwork items.',
    );
    fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true });
    fireEvent.click(screen.getByLabelText('Select item-0'));
    fireEvent.contextMenu(canvas, { clientX: 100, clientY: 100 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete artwork' }));
    expect(screen.getByText('Items (0)')).toBeTruthy();
    fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true });
    fireEvent.click(screen.getByLabelText('Select item-0'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete artwork' }));
    expect(screen.getByText('Items (0)')).toBeTruthy();
    expect(screen.getByLabelText('Selected items').textContent).toBe('0 selected');
    expect(screen.getByText('Items (0)')).toBeTruthy();
    expect(screen.getByText(/Edited artwork/)).toBeTruthy();
    fireEvent.keyDown(screen.getByLabelText('Matching tolerance (mm)'), {
      key: 'z',
      ctrlKey: true,
    });
    expect(screen.getByText('Items (0)')).toBeTruthy();
    fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true });
    expect(screen.getByText('Items (1)')).toBeTruthy();
    fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(screen.getByText('Items (0)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'File menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'New layer' }));
    expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy();
    expect(screen.getByLabelText('Selected items').textContent).toBe('0 selected');
    const newLayer = screen.getByRole('button', { name: /Select layer 2: Layer 1/ });
    const completePaste = async () => {
      const field = screen.getByLabelText('Command:');
      expect((field as HTMLInputElement).placeholder).toContain('destination');
      fireEvent.change(field, { target: { value: '#0,0' } });
      await act(async () => {
        fireEvent.submit(field.closest('form') as HTMLFormElement);
      });
      expect(screen.getByText('Items (1)')).toBeTruthy();
    };
    fireEvent.keyDown(newLayer, { key: 'v', ctrlKey: true });
    expect(screen.getByText('Items (0)')).toBeTruthy();
    await completePaste();
    fireEvent.paste(newLayer);
    await completePaste();
    fireEvent.click(screen.getByLabelText('Select item-0'));
    fireEvent.cut(canvas);
    expect(screen.getByText('Items (0)')).toBeTruthy();
    fireEvent.paste(newLayer);
    await completePaste();
    layerAction(1, 'Paste artwork');
    await completePaste();
    expect(screen.getByLabelText('Import status').textContent).toContain(
      'Pasted artwork at reference destination.',
    );
    expect(screen.getByLabelText('Import status').textContent).toContain(
      'Bounds: (1.000, 1.000)–(9.000, 9.000) mm',
    );
  });
  it('moves selected objects in physical mm and restores them with undo', async () => {
    render(createElement(Home));
    picker([file('hole.gbr', 'tests/fixtures/gerber/f004-clear-hole.gbr')]);
    await screen.findByRole('button', { name: /Select layer 1: hole.gbr/ });
    fireEvent.change(screen.getByRole('combobox', { name: 'Tool panels' }), {
      target: { value: 'matching' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Items \(/ }));
    fireEvent.click(screen.getByLabelText('Select item-0'));
    fireEvent.change(screen.getByRole('combobox', { name: 'Tool panels' }), {
      target: { value: 'move' },
    });
    fireEvent.change(screen.getByLabelText('Move X offset (mm)'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Move Y offset (mm)'), { target: { value: '-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move by offset' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Import status').textContent).toContain(
        'Moved 1 objects by (3.000, -2.000) mm.',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Undo/ }));
    expect(screen.getByLabelText('Import status').textContent).toContain('Undid move artwork.');
  });
  it('copies and moves selected hole artwork to new layers in separate atomic actions', async () => {
    render(createElement(Home));
    picker([file('hole.gbr', 'tests/fixtures/gerber/f004-clear-hole.gbr')]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Inspect menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Select pattern' }));
    fireEvent.click(screen.getByLabelText('Select item-0'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy to new layer' }));
    expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy();
    expect(screen.getByLabelText('Import status').textContent).toContain(
      'Copied 1 artwork items to Layer 1.',
    );
    fireEvent.click(screen.getByLabelText('Select item-0'));
    fireEvent.contextMenu(screen.getByLabelText(/Gerber canvas/), { clientX: 400, clientY: 200 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to new layer' }));
    expect(screen.getByRole('heading', { name: 'Layers (3)' })).toBeTruthy();
    expect(screen.getByLabelText('Import status').textContent).toContain(
      'Moved 1 artwork items to Layer 2.',
    );
    fireEvent.keyDown(screen.getByLabelText(/Gerber canvas/), { key: 'z', ctrlKey: true });
    expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy();
    expect(screen.getByText('Items (1)')).toBeTruthy();
    fireEvent.keyDown(screen.getByLabelText(/Gerber canvas/), {
      key: 'z',
      ctrlKey: true,
      shiftKey: true,
    });
    expect(screen.getByRole('heading', { name: 'Layers (3)' })).toBeTruthy();

    expect(screen.getByText('Items (1)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Select layer 2: Layer 1/ }));
    expect(screen.getByText('Items (0)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Select layer 1: hole.gbr/ }));
    expect(screen.getByText('Items (1)')).toBeTruthy();
  });
  it('edits partial decimal inch spacing and saves valid subdivisions', () => {
    render(createElement(Home));
    fireEvent.click(screen.getByRole('button', { name: 'File menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Preferences…' }));
    fireEvent.change(screen.getByLabelText('Grid units'), { target: { value: 'in' } });
    const input = screen.getByLabelText('Grid spacing (in)') as HTMLInputElement;
    expect(input.value).toBe('0.1');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '0' } });
    expect(input.value).toBe('0');
    fireEvent.change(input, { target: { value: '0.01' } });
    expect(input.value).toBe('0.01');
    fireEvent.blur(input);
    const saved = JSON.parse(localStorage.getItem('gerber-studio.preferences.v1') ?? '{}');
    expect(saved.preferences.grid).toMatchObject({ units: 'in', majorEvery: 10 });
    expect(saved.preferences.grid.spacingMm).toBeCloseTo(0.254, 12);
  });
  it('persists preferences across reloads without marking or resetting projects', () => {
    const view = render(createElement(Home));
    fireEvent.click(screen.getByRole('button', { name: 'File menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Preferences…' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Crosshair' }));
    fireEvent.click(screen.getByLabelText('Close preferences'));
    expect(screen.getByLabelText('Project filename').textContent).toBe('Untitled.gerberstudio');
    view.unmount();
    render(createElement(Home));
    fireEvent.click(screen.getByRole('button', { name: 'File menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Preferences…' }));
    expect((screen.getByRole('checkbox', { name: 'Crosshair' }) as HTMLInputElement).checked).toBe(
      false,
    );
  });
  it('places all menus at the top and retains settings through modal dismissal', () => {
    render(createElement(Home));
    const menus = screen.getByRole('navigation', { name: 'Application menus' });
    expect(menus.closest('header')).toBeTruthy();
    expect(
      within(menus)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['File', 'Export', 'Snaps', 'Edit', 'View', 'Inspect', 'Measure']);
    expect(screen.queryByRole('button', { name: 'Cancel import' })).toBeNull();
    const input = screen.getByLabelText('Choose Gerber, SVG or DXF files');
    const open = vi.spyOn(input, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'File menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Import Gerber/SVG/DXF files…' }));
    expect(open).toHaveBeenCalledOnce();
    const exportMenu = screen.getByRole('button', { name: 'Export menu' });
    fireEvent.click(exportMenu);
    expect(
      (screen.getByRole('menuitem', { name: 'Export visible SVG' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export settings…' }));
    const dialog = screen.getByRole('dialog', { name: 'Export settings' });
    fireEvent.change(within(dialog).getByLabelText('SVG units'), { target: { value: 'in' } });
    fireEvent.change(screen.getByLabelText('Export scope'), { target: { value: 'zip' } });
    fireEvent.change(within(dialog).getByLabelText('Batch arrangement'), {
      target: { value: 'grouped' },
    });
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(exportMenu);
    fireEvent.click(exportMenu);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export settings…' }));
    expect((screen.getByLabelText('SVG units') as HTMLSelectElement).value).toBe('in');
    fireEvent.change(screen.getByLabelText('Export scope'), { target: { value: 'zip' } });
    expect((screen.getByLabelText('Batch arrangement') as HTMLSelectElement).value).toBe('grouped');
  });
  it('opens layer errors in a modal from the badge and context menu, with clipboard and fallback', async () => {
    render(createElement(Home));
    picker([{ name: 'bad.gbr', size: 4, text: async () => 'M02*' }]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy());
    const badge = screen.getByTitle('Show layer diagnostics');
    expect(badge.getAttribute('data-error')).toBe('true');
    expect(badge.querySelector('svg circle')).not.toBeNull();
    badge.focus();
    fireEvent.click(badge);
    let dialog = screen.getByRole('dialog', { name: 'Layer diagnostics' });
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(within(dialog).getByText('MISSING_STATE')).toBeTruthy();
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Copy to clipboard' }));
      await waitFor(() => expect(within(dialog).getByText('Copied to clipboard.')).toBeTruthy());
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('ERROR MISSING_STATE'));
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Source: bad.gbr'));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(badge);
      layerAction(1, 'Layer diagnostics…');
      dialog = screen.getByRole('dialog', { name: 'Layer diagnostics' });
      expect(
        (within(dialog).getByRole('combobox', { name: 'Diagnostic severity' }) as HTMLSelectElement)
          .value,
      ).toBe('error');
      writeText.mockRejectedValue(new Error('Denied'));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Copy to clipboard' }));
      const manual = await within(dialog).findByLabelText('Diagnostics to copy');
      expect((manual as HTMLTextAreaElement).value).toContain('ERROR MISSING_STATE');
      fireEvent(dialog, new Event('cancel', { cancelable: true }));
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });
  it('filters diagnostics by severity and copies only matching messages', async () => {
    const [base] = await importFiles([mm()], () => 'diagnostic-test');
    if (!base) throw new Error('Missing test layer');
    const layer = {
      ...base,
      diagnostics: [
        { severity: 'error' as const, code: 'TEST_ERROR', message: 'Error detail' },
        { severity: 'warning' as const, code: 'TEST_WARNING', message: 'Warning detail' },
        { severity: 'warning' as const, code: 'LEGACY_SYNTAX', message: 'Hidden warning' },
      ],
    };
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      const view = render(createElement(DiagnosticsDialog, { layer, onClose: vi.fn() }));
      const filter = screen.getByRole('combobox', { name: 'Diagnostic severity' });
      expect(screen.getByRole('option', { name: 'All (2)' })).toBeTruthy();
      expect((filter as HTMLSelectElement).value).toBe('error');
      expect(screen.getByText('Error detail')).toBeTruthy();
      expect(screen.queryByText('Warning detail')).toBeNull();
      expect(screen.queryByText('Hidden warning')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Copy to clipboard' }));
      await waitFor(() => expect(screen.getByText('Copied to clipboard.')).toBeTruthy());
      expect(writeText.mock.calls[0]?.[0]).toContain('ERROR TEST_ERROR');
      expect(writeText.mock.calls[0]?.[0]).not.toContain('TEST_WARNING');
      fireEvent.change(filter, { target: { value: 'warning' } });
      expect(screen.queryByText('Copied to clipboard.')).toBeNull();
      expect(screen.queryByText('Error detail')).toBeNull();
      expect(screen.getByText('Warning detail')).toBeTruthy();
      writeText.mockRejectedValue(new Error('Denied'));
      fireEvent.click(screen.getByRole('button', { name: 'Copy to clipboard' }));
      const manual = (await screen.findByLabelText('Diagnostics to copy')) as HTMLTextAreaElement;
      expect(manual.value).toContain('WARNING TEST_WARNING');
      expect(manual.value).not.toContain('TEST_ERROR');
      fireEvent.change(filter, { target: { value: 'all' } });
      expect(screen.queryByLabelText('Diagnostics to copy')).toBeNull();
      expect(screen.getByText('Error detail')).toBeTruthy();
      expect(screen.getByText('Warning detail')).toBeTruthy();
      view.rerender(
        createElement(DiagnosticsDialog, {
          layer: {
            ...layer,
            diagnostics: layer.diagnostics.filter((item) => item.severity === 'error'),
          },
          onClose: vi.fn(),
        }),
      );
      fireEvent.change(filter, { target: { value: 'warning' } });
      expect(screen.getByText('No diagnostics match this filter.')).toBeTruthy();
    } finally {
      if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });
  it('selects layer ranges and toggles layers, applies bulk visibility and deletes the selection', async () => {
    render(createElement(Home));
    picker([mm(), { ...inch(), name: 'middle.gbr' }, { ...mm(), name: 'top.gbr' }]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (3)' })).toBeTruthy());
    const rows = screen.getAllByRole('button', { name: /^Select layer/ });
    fireEvent.click(rows[0] as HTMLElement);
    fireEvent.click(rows[2] as HTMLElement, { shiftKey: true });
    expect(rows.map((row) => row.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true']);
    fireEvent.click(rows[1] as HTMLElement, { ctrlKey: true });
    expect(rows.map((row) => row.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'true']);
    openLayerMenu(3);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hide selected layers' }));
    expect((screen.getByLabelText('Visible middle.gbr') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Visible top.gbr') as HTMLInputElement).checked).toBe(false);
    fireEvent.change(screen.getByLabelText('Selected layer colour'), {
      target: { value: '#ff0000' },
    });
    fireEvent.keyDown(rows[0] as HTMLElement, { key: 'Delete' });
    expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Select layer 1: middle/ })).toBeTruthy();
  });
  it('isolates the context layer even within a multi-selection and shows a hidden target', async () => {
    render(createElement(Home));
    picker([mm(), { ...inch(), name: 'top.gbr' }]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    layerAction(2, 'Isolate layer');
    expect((screen.getByLabelText('Visible board.gbr') as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText('Visible top.gbr') as HTMLInputElement).checked).toBe(true);
    layerAction(1, 'Isolate layer');
    expect((screen.getByLabelText('Visible board.gbr') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Visible top.gbr') as HTMLInputElement).checked).toBe(false);
  });
  it('supports select-all and delete-all while protecting name editing from Delete', async () => {
    render(createElement(Home));
    picker([mm(), { ...inch(), name: 'top.gbr' }]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy());
    const row = screen.getByRole('button', { name: /Select layer 2: top/ });
    fireEvent.keyDown(row, { key: 'a', metaKey: true });
    expect(
      screen
        .getAllByRole('button', { name: /^Select layer/ })
        .every((button) => button.getAttribute('aria-pressed') === 'true'),
    ).toBe(true);
    fireEvent.keyDown(row, { key: 'F2' });
    fireEvent.keyDown(screen.getByLabelText('Name of layer 2'), { key: 'Delete' });
    expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy();
    fireEvent.keyDown(screen.getByLabelText('Name of layer 2'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete all' }));
    expect(screen.getByRole('heading', { name: 'Layers (0)' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Delete all' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    picker([mm()]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy());
  });
  it('uses a compact topmost-first stack, shared controls and keyboard layer actions', async () => {
    render(createElement(Home));
    picker([mm(), { ...inch(), name: 'top.gbr' }]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy());
    expect(screen.queryByTitle('Show layer diagnostics')).toBeNull();
    const stack = screen.getByRole('region', { name: 'Layer stack: topmost first' });
    const rows = within(stack).getAllByRole('button', { name: /^Select layer/ });
    expect(rows.map((row) => row.textContent)).toEqual(['top.gbr', 'board.gbr']);
    expect(screen.getAllByLabelText('Selected layer colour')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    fireEvent.keyDown(rows[1] as HTMLElement, { key: 'ArrowUp' });
    expect(rows[0]?.getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(rows[0] as HTMLElement, { key: 'F10', shiftKey: true });
    expect((screen.getByRole('menuitem', { name: 'Move up' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.keyDown(screen.getByRole('menu', { name: 'Layer actions' }), { key: 'Escape' });
    expect(document.activeElement).toBe(rows[0]);
    fireEvent.keyDown(rows[0] as HTMLElement, { key: 'ArrowDown', altKey: true });
    expect(
      within(stack)
        .getAllByRole('button', { name: /^Select layer/ })
        .map((row) => row.textContent),
    ).toEqual(['board.gbr', 'top.gbr']);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Select layer 1: top.gbr' }), {
      key: 'F2',
    });
    const input = screen.getByLabelText('Name of layer 1');
    fireEvent.change(input, { target: { value: 'Uncommitted' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Select layer 1: top.gbr' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Layer actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove layer' }));
    expect(
      screen
        .getByRole('button', { name: 'Select layer 1: board.gbr' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
  });
  it('reorders with internal drag/drop, distinguishes external files and clears cancelled feedback', async () => {
    render(createElement(Home));
    picker([mm(), { ...inch(), name: 'top.gbr' }]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy());
    const canvas = screen.getByLabelText(/^Gerber canvas:/);
    const camera = [
      canvas.getAttribute('data-scale'),
      canvas.getAttribute('data-centre-x'),
      canvas.getAttribute('data-centre-y'),
    ];
    const transfer = {
      types: ['application/x-gerber-studio-layer'],
      files: [],
      setData: vi.fn(),
      effectAllowed: '',
      dropEffect: '',
    };
    const source = screen.getByRole('button', { name: 'Select layer 1: board.gbr' });
    const target = screen.getByRole('region', { name: 'Layer 2' });
    fireEvent.dragStart(source, { dataTransfer: transfer });
    expect(transfer.effectAllowed).toBe('move');
    dragAt(target, 'dragover', transfer, -1);
    expect(target.dataset.drop).toBe('before');
    expect(transfer.dropEffect).toBe('move');
    dragAt(target, 'drop', transfer, -1);
    const stack = screen.getByRole('region', { name: 'Layer stack: topmost first' });
    expect(
      within(stack)
        .getAllByRole('button', { name: /^Select layer/ })
        .map((row) => row.textContent),
    ).toEqual(['board.gbr', 'top.gbr']);
    expect(stack.querySelector('[data-drop]')).toBeNull();
    expect([
      canvas.getAttribute('data-scale'),
      canvas.getAttribute('data-centre-x'),
      canvas.getAttribute('data-centre-y'),
    ]).toEqual(camera);
    expect(screen.getByRole('status', { name: 'Import status' }).textContent).toContain(
      '(22.400, 10.160)–(28.400, 15.240)',
    );
    const moved = screen.getByRole('button', { name: 'Select layer 2: board.gbr' });
    const bottom = screen.getByRole('region', { name: 'Layer 1' });
    fireEvent.dragStart(moved, { dataTransfer: transfer });
    dragAt(bottom, 'dragover', transfer, 10);
    expect(bottom.dataset.drop).toBe('after');
    fireEvent.dragEnd(moved, { dataTransfer: transfer });
    expect(stack.querySelector('[data-drop]')).toBeNull();
    dragAt(bottom, 'drop', transfer, 10);
    expect(within(stack).getAllByRole('button', { name: /^Select layer/ })[0]?.textContent).toBe(
      'board.gbr',
    );
    fireEvent.dragStart(moved, { dataTransfer: transfer });
    dragAt(stack, 'dragover', transfer, 100);
    dragAt(stack, 'drop', transfer, 100);
    expect(
      within(stack)
        .getAllByRole('button', { name: /^Select layer/ })
        .map((row) => row.textContent),
    ).toEqual(['top.gbr', 'board.gbr']);
    const preview = screen.getByRole('region', { name: 'Aligned Gerber preview' });
    fireEvent.dragOver(preview, { dataTransfer: transfer });
    expect(
      screen.queryByText('Drop DXF to simplify, Gerber/SVG to append layers, or a project to open'),
    ).toBeNull();
    fireEvent.drop(screen.getByRole('region', { name: 'Layers' }), {
      dataTransfer: { types: ['Files'], files: [mm()] },
    });
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (3)' })).toBeTruthy());
  });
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
      expect(screen.getByRole('region', { name: 'Layer properties' })).toBeTruthy();
      expect(screen.getAllByText(/MACRO_VARIABLE_REASSIGNMENT:/)).toHaveLength(4);
      expect(screen.getByRole('region', { name: 'Layers list' })).toBeTruthy();
      renameLayer(1, 'Paste');
      fireEvent.click(within(layer).getByRole('checkbox'));
      expect(screen.getAllByText(/MACRO_VARIABLE_REASSIGNMENT:/)).toHaveLength(4);
      const warningBadge = screen.getByTitle('Show layer diagnostics');
      expect(warningBadge.getAttribute('data-error')).toBe('false');
      expect(warningBadge.querySelector('svg')).not.toBeNull();
      expect(warningBadge.querySelector('svg circle')).toBeNull();
      fireEvent.click(warningBadge);
      const diagnosticDialog = screen.getByRole('dialog', { name: 'Layer diagnostics' });
      expect(within(diagnosticDialog).getByText('No errors reported.')).toBeTruthy();
      fireEvent.change(
        within(diagnosticDialog).getByRole('combobox', { name: 'Diagnostic severity' }),
        {
          target: { value: 'warning' },
        },
      );
      expect(
        within(screen.getByRole('dialog', { name: 'Layer diagnostics' })).getAllByText(
          'MACRO_VARIABLE_REASSIGNMENT',
        ),
      ).toHaveLength(4);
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
    expect(screen.getByRole('region', { name: 'Layer properties' })).toBeTruthy();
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
        types: ['Files'],
        files: [mm(), { name: 'bad.gbr', size: 4, text: async () => 'M02*' }],
        dropEffect: '',
      };
    fireEvent.dragOver(drop, { dataTransfer });
    expect(
      screen.getByText('Drop DXF to simplify, Gerber/SVG to append layers, or a project to open'),
    ).toBeTruthy();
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
    layerAction(4, 'Layer details');
    expect(screen.getByText(/MISSING_STATE:/)).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Layers list' })).toBeTruthy();
    openLayerMenu(4);
    expect(
      (screen.getByRole('menuitem', { name: 'Export layer SVG' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
  it('rename, opacity, reorder/remove and keyboard zoom leave physical measurements invariant', async () => {
    render(createElement(Home));
    picker([mm(), inch()]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy());
    renameLayer(1, 'Copper');
    fireEvent.change(screen.getByLabelText('Selected layer colour'), {
      target: { value: '#4488cc' },
    });
    expect((screen.getByLabelText('Selected layer colour') as HTMLInputElement).value).toBe(
      '#4488cc',
    );
    fireEvent.change(screen.getByLabelText('Opacity'), { target: { value: '0.5' } });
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
    layerAction(1, 'Move up');
    expect(screen.getByRole('button', { name: 'Select layer 2: Copper' })).toBeTruthy();
    layerAction(2, 'Remove layer');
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
        'Combining geometry operations: 64/128',
      ),
    );
    expect(screen.getByRole('status', { name: 'Import status' }).textContent).toContain('File 1/1');
    expect(screen.getByText('Stage 50%')).toBeTruthy();
    const progress = screen.getByRole('progressbar', { name: 'Import progress' });
    expect(progress.getAttribute('value')).toBe('50');
    expect(progress.getAttribute('max')).toBe('100');
    act(() =>
      workerMode.report?.('Reconstructing contours: 1/4', {
        stage: 'Reconstructing contours',
        completed: 1,
        total: 4,
      }),
    );
    expect(screen.getByText('Stage 25%')).toBeTruthy();
    expect(progress.getAttribute('value')).toBe('25');
    act(() => workerMode.report?.('Preparing preview'));
    expect(progress.hasAttribute('value')).toBe(false);
    expect(screen.queryByText('Stage 25%')).toBeNull();
    expect(screen.getByRole('status', { name: 'Import status' }).textContent).toContain(
      '0 s elapsed',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel import' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel import' })).toBeNull());
    expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Import status' }).textContent).toContain(
      'Import cancelled; existing layers retained',
    );
  });
});

// Exercise the actual layer-menu/session boundary, including history membership restoration.
it('duplicates and merges selected layers while retaining originals', async () => {
  render(createElement(Home));
  picker([mm(), { ...inch(), name: 'top.gbr' }]);
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy());
  fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
  fireEvent.click(screen.getByRole('button', { name: 'Layer actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate selected layers' }));
  expect(screen.getByRole('heading', { name: 'Layers (4)' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Layer actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Merge copies into new layer' }));
  expect(screen.getByRole('heading', { name: 'Layers (5)' })).toBeTruthy();
  expect(screen.getByRole('status', { name: 'Import status' }).textContent).toContain(
    'Originals retained',
  );
  fireEvent.keyDown(screen.getByLabelText(/Gerber canvas/), { key: 'z', ctrlKey: true });
  expect(screen.getByRole('heading', { name: 'Layers (4)' })).toBeTruthy();
});

it('repeated COPY retains original ring material and makes separate undo steps', async () => {
  render(createElement(Home));
  picker([file('ring.gbr', 'tests/fixtures/gerber/f004-clear-hole.gbr')]);
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy());
  await waitFor(() => expect(screen.getByText('Items (1)')).toBeTruthy());
  fireEvent.click(screen.getByText('Items (1)'));
  fireEvent.click(screen.getByLabelText('Select item-0'));
  const field = screen.getByLabelText('Command:');
  const submit = async (value: string) => {
    fireEvent.change(field, { target: { value } });
    await act(async () => {
      fireEvent.submit(field.closest('form') as HTMLFormElement);
    });
  };
  await submit('COPY');
  await submit('#0,0');
  await submit('#20,0');
  expect(screen.getByText('96.000000')).toBeTruthy();
  expect((field as HTMLInputElement).placeholder).toContain('Enter finishes');
  await submit('#40,0');
  expect(screen.getByText('144.000000')).toBeTruthy();
  expect(screen.getByText('Items (3)')).toBeTruthy();
  await submit('');
  expect((field as HTMLInputElement).placeholder).toBe('Type a command or HELP');
  await submit('UNDO');
  expect(screen.getByText('96.000000')).toBeTruthy();
  expect(screen.getByText('Items (2)')).toBeTruthy();
});
