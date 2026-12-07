// @vitest-environment jsdom

import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { ProcessingProgress } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import Home from '../../apps/web/app/page.js';
import type { BatchRequest, MapExportRequest, PdfRequest } from '../../apps/web/export/worker';
import { type ImportFile, importFiles } from '../../apps/web/import/board.js';
import * as config from '../../apps/web/import/config.js';
import { hasExcellonHeader, interpretExcellon } from '../../apps/web/import/excellon';
import { DiagnosticsDialog } from '../../apps/web/layers/DiagnosticsDialog.js';
import { loadLibrary, saveLibrary } from '../../apps/web/library/repository';
import type { ProjectRequest } from '../../apps/web/project/worker';

const workerMode = vi.hoisted(() => ({
  delay: false,
  report: null as ((message: string, progress?: ProcessingProgress) => void) | null,
}));
const exportMode = vi.hoisted(() => ({
  delay: false,
  requests: [] as (BatchRequest | MapExportRequest | PdfRequest)[],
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
vi.mock('../../apps/web/pick-and-place/worker', async () => {
  const { parseCentroidInput } = await import('../../apps/web/pick-and-place/import');
  return { parseCentroidsInWorker: parseCentroidInput };
});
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
  const { exportCentroidMapPdf } = await import('../../apps/web/pick-and-place/map-print');
  const { exportCentroidMapSvg } = await import('../../apps/web/pick-and-place/map-svg');
  const run = async (
    request: BatchRequest | MapExportRequest | PdfRequest,
    signal: AbortSignal,
  ) => {
    exportMode.requests.push(request);
    if (exportMode.delay)
      return new Promise<Uint8Array>((_, reject) =>
        signal.addEventListener('abort', () => reject(abortError()), { once: true }),
      );
    let bytes: Uint8Array;
    if (!('kind' in request)) bytes = await exportBatch(request.layers, request.options);
    else if (request.kind === 'pdf') bytes = await exportPdfLayers(request.layers, request.options);
    else if (request.format === 'pdf')
      bytes = await exportCentroidMapPdf(
        request.layers,
        request.points,
        request.sourceName,
        request.side,
        request.pdf,
      );
    else
      bytes = new TextEncoder().encode(
        exportCentroidMapSvg(request.layers, request.points, request.sourceName, request.side),
      );
    exportMode.bytes = bytes;
    return bytes;
  };
  return {
    exportInWorker: (request: BatchRequest, signal: AbortSignal) => run(request, signal),
    exportPdfInWorker: (request: Omit<PdfRequest, 'kind'>, signal: AbortSignal) =>
      run({ kind: 'pdf', ...request }, signal),
    exportMapInWorker: (request: Omit<MapExportRequest, 'kind'>, signal: AbortSignal) =>
      run({ kind: 'centroidMap', ...request }, signal),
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
        const interpretation = hasExcellonHeader(source)
          ? interpretExcellon(source)
          : interpretGerber(source);
        return Promise.resolve({ ...interpretation, processingMs: 1 });
      },
    ),
  };
});
// jsdom lacks native dialog, canvas and layout behaviour. These shims expose deterministic open/focus/size state; native focus trapping, pixels and desktop acceptance need separate browser evidence.
beforeAll(() => {
  // The Worker stubs run real hashing, compression and geometry in this process.
  configure({ asyncUtilTimeout: 10_000 });
  vi.stubGlobal('PointerEvent', MouseEvent);
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
  HTMLCanvasElement.prototype.hasPointerCapture = () => false;
  HTMLCanvasElement.prototype.releasePointerCapture = () => {};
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
      constructor(private callback: ResizeObserverCallback) {}
      observe(target: Element) {
        this.callback(
          [{ target, contentRect: new DOMRectReadOnly(0, 0, 850, 550) } as ResizeObserverEntry],
          this,
        );
      }
      unobserve() {}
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
        save() {},
        restore() {},
        translate() {},
        rotate() {},
        scale() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        arc() {},
        rect() {},
        stroke() {},
        // Marquee dash feedback uses the native canvas API; geometry remains covered by real queries.
        setLineDash() {},
        fillText() {},
        closePath() {},
        fill() {},
      }) as unknown as CanvasRenderingContext2D,
  );
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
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
  fireEvent.change(screen.getByLabelText('Choose Gerber, NC drill, SVG or DXF files'), {
    target: { files },
  });

function downloadedGerber() {
  const downloads = vi.mocked(URL.createObjectURL);
  const before = downloads.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: 'Export menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Export visible Gerber' }));
  expect(downloads).toHaveBeenCalledTimes(before + 1);
  const blob = downloads.mock.lastCall?.[0];
  if (!(blob instanceof Blob)) throw new Error('Expected a Gerber download.');
  expect(blob.type).toBe('application/vnd.gerber');
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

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

it('saves a stencil preset and previews it through canvas favourites, the command picker and a direct key', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: new IDBFactory() });
  try {
    localStorage.setItem(
      'gerber-studio.preferences.v1',
      JSON.stringify({
        version: 1,
        preferences: {
          navigation: {
            bindings: {
              findStencilPreset: 'Alt+J',
              repeatStencilEdit: 'Alt+K',
              stencilPreset1: 'Alt+1',
            },
          },
        },
      }),
    );
    render(createElement(Home));
    await act(async () => {
      picker([mm()]);
    });
    await screen.findByRole('button', { name: /Select layer 1: board.gbr/ });
    const canvas = screen.getByLabelText(/Gerber canvas/);
    const rightClick = () => fireEvent.keyDown(canvas, { key: 'F10', shiftKey: true });
    const selectPad = () => layerAction(1, 'Select all objects');
    const preview = () =>
      screen.findByRole<HTMLButtonElement>('button', { name: 'Apply aperture modification' });
    const discard = () =>
      fireEvent.click(screen.getByRole('button', { name: 'Discard aperture preview' }));
    const command = (value: string) => {
      const input = screen.getByLabelText('Command:');
      fireEvent.change(input, { target: { value } });
      fireEvent.submit(input.closest('form') as HTMLFormElement);
    };

    selectPad();
    rightClick();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Modify stencil' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Area reduction' }));
    await preview();
    fireEvent.click(screen.getByRole('button', { name: 'Save as preset…' }));
    const save = screen.getByRole('dialog', { name: 'Save stencil preset' });
    fireEvent.change(within(save).getByLabelText('Name'), { target: { value: 'Paste reduction' } });
    fireEvent.click(within(save).getByRole('button', { name: 'Save preset' }));
    await screen.findByText('Preset saved: Paste reduction');
    const library = await loadLibrary();
    const saved = library.entries[0]?.revisions[0];
    expect(saved?.stencil?.edit.kind).toBe('area');
    expect(saved?.stencilBefore?.areaMm2).toBeCloseTo(24);
    expect(saved?.geometry.areaMm2).toBeCloseTo(21.6);
    discard(); // Pause live preview so each entry point must explicitly request a new preview.

    rightClick();
    const submenu = screen.getByRole('menuitem', { name: 'Stencil presets' });
    expect(submenu.getAttribute('aria-haspopup')).toBe('menu');
    fireEvent.keyDown(submenu, { key: 'ArrowRight' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Paste reduction' }));
    await preview();
    discard();

    command('STENCILPRESETS');
    const presetPicker = screen.getByRole('dialog', { name: 'Find stencil preset' });
    fireEvent.change(within(presetPicker).getByLabelText('Stencil preset 1 (Alt+1)'), {
      target: { value: library.entries[0]?.id },
    });
    fireEvent.change(within(presetPicker).getByLabelText('Search recipes'), {
      target: { value: 'paste' },
    });
    fireEvent.click(within(presetPicker).getByRole('button', { name: 'Preview first result' }));
    await preview();
    discard();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse Tool panels' }));
    fireEvent.keyDown(canvas, { key: '1', altKey: true });
    fireEvent.click(await preview());
    await screen.findByText('Aperture modification applied.');
    selectPad();
    fireEvent.keyDown(canvas, { key: 'j', altKey: true });
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Find stencil preset' })).getByRole('button', {
        name: 'Close',
      }),
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Retained dimensions' }));
    fireEvent.keyDown(canvas, { key: 'k', altKey: true });
    await preview();
    expect(screen.getByRole('radio', { name: 'Area reduction' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(screen.getByRole('button', { name: 'Discard aperture preview' })).toBeTruthy();

    if (!saved?.stencil) throw new Error('Expected a saved stencil preset');
    const { stencilBefore: _before, ...savedResult } = saved;
    const legacy = {
      ...savedResult,
      id: crypto.randomUUID(),
      name: 'Legacy dimensions',
      stencil: {
        ...saved.stencil,
        edit: {
          kind: 'dimensions' as const,
          widthPercent: 90,
          heightPercent: 80,
          mixedUnits: { width: 0.05 },
        },
      },
    };
    await act(async () => {
      await saveLibrary(library, {
        ...library,
        entries: [
          ...library.entries,
          {
            id: crypto.randomUUID(),
            current: legacy.id,
            revisions: [legacy],
          },
        ],
      });
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Library' }));
    const browser = within(await screen.findByRole('navigation', { name: 'Library shapes' }));
    fireEvent.click(await browser.findByRole('button', { name: /^Paste reduction/ }));
    const parameters = await screen.findByRole('region', { name: 'Saved stencil parameters' });
    expect(within(parameters).getByText('10%')).toBeTruthy();
    expect(
      screen.getByRole('img', { name: 'Stencil sample before and after preview' }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show before outline' }));
    expect(
      screen.queryByRole('img', { name: 'Stencil sample before and after preview' }),
    ).toBeNull();
    fireEvent.click(await browser.findByRole('button', { name: /^Legacy dimensions/ }));
    await screen.findByText('Demonstration on a 6 × 3 mm rectangle');
    expect(screen.getByText('90% + 0.05 mm')).toBeTruthy();
    expect(screen.getByText('After: 5.450 × 2.400 mm')).toBeTruthy();
  } finally {
    cleanup();
    if (previous) Object.defineProperty(globalThis, 'indexedDB', previous);
    else Reflect.deleteProperty(globalThis, 'indexedDB');
  }
});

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
  it('offers pick and place import and format help with only Gerber artwork loaded', async () => {
    render(createElement(Home));
    const tab = screen.getByRole('tab', {
      name: 'Pick and place',
      description: 'Load artwork or import a pick and place file.',
    });
    expect(tab.getAttribute('aria-disabled')).toBe('true');
    picker([mm()]);
    await waitFor(() => expect(tab.getAttribute('aria-disabled')).toBeNull());
    fireEvent.click(screen.getByRole('checkbox', { name: 'Visible board.gbr' }));
    fireEvent.click(tab);

    const empty = screen.getByRole('region', { name: 'Pick and place import' });
    const panel = within(empty);
    expect(panel.getByText('No pick and place file loaded.')).toBeTruthy();
    expect(panel.getByText(/Drop a placement file onto the canvas/).textContent).toContain(
      'File menu',
    );
    const help = panel.getByRole('button', { name: 'Supported formats and headers' });
    fireEvent.click(help);
    const dialog = screen.getByRole('dialog', { name: 'Pick and place file formats and headers' });
    const formats = within(dialog);
    expect(formats.getByText(/\.csv, \.tsv, \.xlsx/)).toBeTruthy();
    expect(formats.getByText(/RefDes/)).toBeTruthy();
    expect(formats.getByText(/Centroid X/)).toBeTruthy();
    expect(formats.getByText(/Orientation/)).toBeTruthy();
    expect(formats.getByText(/Mount Side/)).toBeTruthy();
    const csv = formats.getByText(/Designator,X,Y,Rotation,Side/).textContent ?? '';
    const close = formats.getByRole('button', { name: 'Close' });
    expect(document.activeElement).toBe(close);
    fireEvent(dialog, new Event('cancel', { bubbles: true, cancelable: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(help);
    fireEvent.click(help);
    fireEvent.click(close);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(help);

    const input = screen.getByLabelText('Choose pick and place files');
    const clickPicker = vi.spyOn(input, 'click');
    fireEvent.click(panel.getByRole('button', { name: 'Import pick and place…' }));
    expect(clickPicker).toHaveBeenCalledOnce();
    fireEvent.change(input, {
      target: { files: [{ name: 'placement.csv', size: csv.length, text: async () => csv }] },
    });
    await screen.findByRole('option', { name: 'placement.csv (1)' });
    expect(screen.queryByText('No pick and place file loaded.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove file' }));
    expect(screen.getByRole('tab', { name: 'Pick and place', selected: true })).toBeTruthy();
    expect(screen.getByText('No pick and place file loaded.')).toBeTruthy();
  });
  it('imports mixed centroid and artwork drops and round-trips the centroid overlay', async () => {
    render(createElement(Home));
    const csv = 'Ref,X,Y,Rotation\nR1,2,3,90';
    fireEvent.drop(screen.getByLabelText('Aligned Gerber preview'), {
      dataTransfer: {
        files: [mm(), { name: 'placement.csv', size: csv.length, text: async () => csv }],
      },
    });
    await screen.findByRole('heading', { name: 'Layers (1)' });
    expect(screen.getByLabelText('Import status').textContent).toContain('1 centroid');
    expect(screen.getByRole('tab', { name: 'Pick and place', selected: true })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Rotate about point' }));
    const field = screen.getByLabelText<HTMLInputElement>('Command:');
    fireEvent.change(field, { target: { value: '#0,0' } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
    const bytes = await savedBytes();
    menu('New project');
    fireEvent.drop(screen.getByLabelText('Aligned Gerber preview'), {
      dataTransfer: { files: [projectFile(bytes)] },
    });
    await waitFor(() =>
      expect(screen.getByLabelText('Import status').textContent).toContain('Project opened:'),
    );
    expect(screen.getByRole('tab', { name: 'Pick and place' })).toBeTruthy();
    const { decodeProject } = await import('../../apps/web/project/codec');
    const saved = await decodeProject(bytes);
    const centroid = saved.centroidSets?.[0]?.points[0];
    expect(centroid?.position.x).toBeCloseTo(-3);
    expect(centroid?.position.y).toBeCloseTo(2);
    expect(centroid?.angle).toBe(180);
  });
  it.each([
    ['in', 'R1,0.95,0.45,90,Top\nU1,1.05,0.55,180,Bottom'],
    ['mil', 'R1,950,450,90,Top\nU1,1050,550,180,Bottom'],
    ['µm', 'R1,24130,11430,90,Top\nU1,26670,13970,180,Bottom'],
  ])('autodetects %s placement units and saves millimetres', async (unit, rows) => {
    render(createElement(Home));
    const csv = `Ref,X,Y,Rotation,Side\n${rows}`;
    const placement = { name: 'unlabelled.csv', size: csv.length, text: async () => csv };
    const preview = screen.getByLabelText('Aligned Gerber preview');
    if (unit === 'in') {
      // Queue a dedicated placement input behind the artwork drop without waiting for a render.
      fireEvent.drop(preview, { dataTransfer: { files: [mm()] } });
      fireEvent.change(screen.getByLabelText('Choose pick and place files'), {
        target: { files: [placement] },
      });
    } else {
      fireEvent.drop(preview, { dataTransfer: { files: [placement, mm()] } });
    }
    const units = within(await screen.findByRole('group', { name: 'Source units' }));
    expect(units.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'mm',
      'in',
      'mil',
      'µm',
    ]);
    const chosen = units.getByRole('button', { name: unit });
    const metric = units.getByRole('button', { name: 'mm' });
    expect(chosen.getAttribute('aria-pressed')).toBe('true');
    expect(units.queryByRole('status')).toBeNull();
    fireEvent.click(metric);
    expect(metric.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(chosen);
    expect(chosen.getAttribute('aria-pressed')).toBe('true');
    expect(units.queryByRole('status')).toBeNull();

    const bytes = await savedBytes();
    const { decodeProject } = await import('../../apps/web/project/codec');
    const saved = await decodeProject(bytes);
    const points = saved.centroidSets?.[0]?.points;
    // Both inputs put the points 1.27 mm from F005's centre on each axis.
    expect(points?.[0]?.position.x).toBeCloseTo(24.13, 10);
    expect(points?.[0]?.position.y).toBeCloseTo(11.43, 10);
    expect(points?.[1]?.position.x).toBeCloseTo(26.67, 10);
    expect(points?.[1]?.position.y).toBeCloseTo(13.97, 10);
    expect(points?.[0]?.angle).toBe(90);
    expect(points?.[1]?.fields).toContainEqual({ label: 'Side', value: 'Bottom' });
  });
  it('keeps explicitly declared placement units even when Gerber bounds suggest a correction', async () => {
    render(createElement(Home));
    const csv = 'Ref,X (mm),Y (mm)\nR1,950,450\nU1,1050,550';
    fireEvent.drop(screen.getByLabelText('Aligned Gerber preview'), {
      dataTransfer: {
        files: [mm(), { name: 'metric.csv', size: csv.length, text: async () => csv }],
      },
    });
    const units = within(await screen.findByRole('group', { name: 'Source units' }));
    expect(units.getByRole('button', { name: 'mm' }).getAttribute('aria-pressed')).toBe('true');
    expect(units.getByRole('status').textContent).toContain('Mils (mil)');
  });
  it('defaults an unlabelled placement to millimetres without Gerber bounds', async () => {
    render(createElement(Home));
    const csv = 'Ref,X,Y\nR1,950,450\nU1,1050,550';
    const preview = screen.getByLabelText('Aligned Gerber preview');
    fireEvent.drop(preview, {
      dataTransfer: {
        files: [{ name: 'unlabelled.csv', size: csv.length, text: async () => csv }],
      },
    });
    const units = within(await screen.findByRole('group', { name: 'Source units' }));
    expect(units.getByRole('button', { name: 'mm' }).getAttribute('aria-pressed')).toBe('true');
    expect(units.queryByRole('status')).toBeNull();
    fireEvent.drop(preview, { dataTransfer: { files: [mm()] } });
    expect((await units.findByRole('status')).textContent).toContain('Mils (mil)');
    expect(units.getByRole('button', { name: 'mm' }).getAttribute('aria-pressed')).toBe('true');
  });
  it('shows detailed pick and place failures while loading the valid files in a mixed drop', async () => {
    render(createElement(Home));
    const placement = (name: string, source: string) => ({
      name,
      size: source.length,
      text: async () => source,
    });
    fireEvent.drop(screen.getByLabelText('Aligned Gerber preview'), {
      dataTransfer: {
        files: [
          mm(),
          placement('valid.csv', 'Ref,X,Y\nU1,2,3\nU2,invalid,3'),
          placement('invalid.csv', 'Ref,X,Y\nU1,bad,3'),
          placement('conflicting.csv', 'Ref,X (mil),Y (in)\nU1,2,3'),
        ],
      },
    });
    const dialog = await screen.findByRole('dialog', { name: 'Pick and place import failed' });
    const details = within(dialog).getByLabelText('Import error details');
    expect(details.textContent).toContain('invalid.csv (16 bytes)');
    expect(details.textContent).toContain('Line 2: X "bad" is invalid');
    expect(details.textContent).toContain('conflicting.csv');
    expect(details.textContent).toContain('Column 3 ("Y (in)") declares in, conflicting with mil.');
    expect(details.textContent).not.toMatch(/^valid\.csv /m);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy details' }));
    await within(dialog).findByText(/Clipboard unavailable/);
    expect(window.getSelection()?.toString()).toBe(details.textContent);
    fireEvent(dialog, new Event('cancel', { bubbles: true, cancelable: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'valid.csv (1)' })).toBeTruthy();
    expect(screen.getByLabelText('Import status').textContent).toContain('invalid centroid row');

    fireEvent.change(screen.getByLabelText('Choose pick and place files'), {
      target: { files: [placement('unrecognised.txt', 'Part;Horizontal;Package\nU1;2;QFN')] },
    });
    const nextDialog = await screen.findByRole('dialog', { name: 'Pick and place import failed' });
    expect(within(nextDialog).getByLabelText('Import error details').textContent).toContain(
      'Semicolon: Line 1 fields: "Part", "Horizontal", "Package". Missing recognised columns: Designator, X, Y.',
    );
    fireEvent.click(within(nextDialog).getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy();
  });
  it('paints zero-width frame guides only when explicitly enabled', async () => {
    const getContext = vi.mocked(HTMLCanvasElement.prototype.getContext);
    const original = getContext.getMockImplementation();
    const lineTo = vi.fn();
    getContext.mockImplementation(function (this: HTMLCanvasElement, ...args) {
      const context = original?.apply(this, args);
      return Object.assign(context ?? {}, { lineTo }) as unknown as CanvasRenderingContext2D;
    });
    try {
      render(createElement(Home));
      picker([file('frame.gbr', 'tests/fixtures/gerber/preview-zero-width-frame.gbr')]);
      const canvas = screen.getByLabelText(/^Gerber canvas:/);
      const toggleGuides = () => {
        fireEvent.click(screen.getByRole('button', { name: 'View menu' }));
        fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Stencil guides' }));
      };
      const expectFit = () =>
        waitFor(() => expect(Number(canvas.getAttribute('data-scale'))).toBe(25.1));
      await expectFit();
      expect(lineTo).not.toHaveBeenCalledWith(20, 20);
      const artwork = await downloadedGerber();
      toggleGuides();
      await waitFor(() => {
        expect(lineTo).toHaveBeenCalledWith(20, 20);
        expect(lineTo).toHaveBeenCalledWith(8, 10);
        expect(lineTo).toHaveBeenCalledWith(15, 10);
      });
      await expectFit();
      expect(await downloadedGerber()).toBe(artwork);
      lineTo.mockClear();
      toggleGuides();
      expect(lineTo).not.toHaveBeenCalledWith(20, 20);
      const bytes = await savedBytes();
      menu('New project');
      lineTo.mockClear();
      fireEvent.drop(screen.getByLabelText('Aligned Gerber preview'), {
        dataTransfer: { files: [projectFile(bytes)] },
      });
      await expectFit();
      expect(lineTo).not.toHaveBeenCalledWith(20, 20);
    } finally {
      if (original) getContext.mockImplementation(original);
    }
  });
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
  it('corrects a filename in place and reuses the default name on subsequent saves', async () => {
    render(createElement(Home));
    menu('Save project');
    const field = screen.getByLabelText('Save project filename');
    const submit = screen.getByRole('button', { name: 'Save project' });
    fireEvent.change(field, { target: { value: '...' } });
    fireEvent.click(submit);
    expect(screen.getByRole('alert').textContent).toContain('filename');
    expect(document.activeElement).toBe(field);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: 'Untitled.gerberstudio' } });
    fireEvent.click(submit);
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(1));
    menu('Save project');
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('dialog')).toBeNull();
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
  it('imports an Excellon drill file through the artwork picker', async () => {
    const name = 'BeagleBone Black_PCB_RevC_no_logo_210401-1-6.drl';
    render(createElement(Home));
    picker([file(name, `samples/${name}`)]);
    await screen.findByText('1 imported, 0 rejected, 0 duplicate names retained.');
    expect(screen.getByRole('button', { name: `Select layer 1: ${name}` })).toBeTruthy();
  });

  it('links to the GitHub source from the workspace footer', () => {
    render(createElement(Home));
    const source = screen.getByRole('link', { name: 'GitHub' });
    expect(source.closest('footer')).not.toBeNull();
    expect(source.getAttribute('href')).toBe('https://github.com/andygock/gerber-studio');
    expect(source.getAttribute('target')).toBe('_blank');
  });

  it('shows About from the File menu before artwork is loaded and restores menu focus on close', () => {
    render(createElement(Home));
    expect(screen.getByRole('heading', { level: 1, name: 'Gerber Studio (Alpha)' })).toBeTruthy();
    const fileMenu = screen.getByRole('button', { name: 'File menu' });
    fireEvent.click(fileMenu);
    fireEvent.click(screen.getByRole('menuitem', { name: 'About' }));

    const dialog = screen.getByRole('dialog', { name: 'About Gerber Studio' });
    expect(within(dialog).getByText(/preparing solder paste stencils/)).toBeTruthy();
    expect(within(dialog).getByRole('heading', { name: 'Alpha release' })).toBeTruthy();
    expect(within(dialog).getByText(/independently verify exports/)).toBeTruthy();
    const source = within(dialog).getByRole('link', { name: 'View source on GitHub' });
    expect(source.getAttribute('href')).toBe('https://github.com/andygock/gerber-studio');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'About Gerber Studio' })).toBeNull();
    expect(document.activeElement).toBe(fileMenu);
  });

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
    fireEvent.change(screen.getByLabelText('Export format'), { target: { value: 'pdf' } });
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
    expect(within(dialog).getByLabelText<HTMLInputElement>('PDF outline width (mm)').value).toBe(
      '0.025',
    );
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
  it('offers a thin editable width before exporting a map PDF', async () => {
    render(createElement(Home));
    const csv = 'Ref,X,Y\nR1,25.4,12.7';
    fireEvent.drop(screen.getByLabelText('Aligned Gerber preview'), {
      dataTransfer: {
        files: [mm(), { name: 'placement.csv', size: csv.length, text: async () => csv }],
      },
    });
    await screen.findByRole('option', { name: 'placement.csv (1)' });
    const browser = within(screen.getByRole('group', { name: 'Designator browser' }));
    fireEvent.click(screen.getByRole('button', { name: 'Map mode' }));
    fireEvent.change(browser.getByRole('textbox', { name: 'Filter designators' }), {
      target: { value: 'R1' },
    });
    const layout = screen.getByRole('combobox', { name: 'Leader layout' }) as HTMLSelectElement;
    expect(layout.value).toBe('straight');
    fireEvent.change(layout, { target: { value: 'obstacle-aware' } });
    const openMapPdf = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Export menu' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Export map PDF' }));
      return within(screen.getByRole('dialog', { name: 'Export map PDF' }));
    };
    let dialog = openMapPdf();
    expect(dialog.getByLabelText<HTMLInputElement>('PDF outline width (mm)').value).toBe('0.025');
    expect(dialog.getByLabelText<HTMLSelectElement>('Leader ends').value).toBe('arrows');
    expect(dialog.getByLabelText<HTMLInputElement>('Arrowhead size (%)').value).toBe('33');
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(exportMode.requests).toHaveLength(0);

    dialog = openMapPdf();
    const width = dialog.getByLabelText<HTMLInputElement>('PDF outline width (mm)');
    fireEvent.change(width, { target: { value: '' } });
    expect(width.value).toBe('');
    expect(width.checkValidity()).toBe(false);
    fireEvent.change(width, { target: { value: '0.18' } });
    const size = dialog.getByLabelText<HTMLInputElement>('Arrowhead size (%)');
    fireEvent.change(size, { target: { value: '60' } });
    fireEvent.change(dialog.getByLabelText('Leader ends'), { target: { value: 'bare' } });
    expect(size.disabled).toBe(true);
    fireEvent.click(dialog.getByRole('button', { name: 'Export PDF' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Import status').textContent).toContain('Map exported'),
    );
    expect(exportMode.requests).toHaveLength(1);
    expect(exportMode.requests[0]).toMatchObject({
      kind: 'centroidMap',
      format: 'pdf',
      layout: 'obstacle-aware',
      pdf: { strokeWidthMm: 0.18, arrowheads: { visible: false, sizePercent: 60 } },
    });
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);

    dialog = openMapPdf();
    expect(dialog.getByLabelText<HTMLSelectElement>('Leader ends').value).toBe('bare');
    fireEvent.change(dialog.getByLabelText('Leader ends'), { target: { value: 'arrows' } });
    expect(dialog.getByLabelText<HTMLInputElement>('Arrowhead size (%)').value).toBe('60');
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: 'Export menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export visible PDF' }));
    expect(screen.getByLabelText<HTMLInputElement>('PDF outline width (mm)').value).toBe('0.18');
  });
  it('sets and undoes a custom reference from the selected pad context menu', async () => {
    render(createElement(Home));
    picker([file('pad.gbr', 'tests/fixtures/gerber/f002-rect-flash.gbr')]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Inspect menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Select pattern' }));
    const canvas = screen.getByLabelText(/Gerber canvas/);
    const open = () => {
      fireEvent.click(screen.getByLabelText('Select item-0'));
      fireEvent.contextMenu(canvas, { clientX: 400, clientY: 200 });
      fireEvent.click(screen.getByRole('menuitem', { name: 'Set Gerber reference point…' }));
      return screen.getByRole('dialog', { name: 'Set Gerber reference point' });
    };
    const dialog = open();
    const initial = within(dialog).getByLabelText<HTMLInputElement>('X (mm)').value;
    fireEvent.change(within(dialog).getByLabelText('X (mm)'), { target: { value: '13.25' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save reference' }));
    expect(screen.getByLabelText('Import status').textContent).toContain(
      'Gerber reference point saved.',
    );

    const content = await downloadedGerber();
    expect(content).toMatch(/X13250000Y[-\d]+D03\*/);

    fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true });
    const reopened = open();
    expect(within(reopened).getByLabelText<HTMLInputElement>('X (mm)').value).toBe(initial);
    fireEvent.click(within(reopened).getByRole('button', { name: 'Cancel' }));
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
    expect(screen.getByLabelText('Selection count').textContent).toBe('1 object selected');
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
    expect(screen.getByLabelText('Selection count').textContent).toBe('0 objects selected');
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
    expect(screen.getByLabelText('Selection count').textContent).toBe('0 objects selected');
    const newLayer = screen.getByRole('button', { name: /Select layer 2: Layer 1/ });
    expect(screen.getByLabelText<HTMLInputElement>('Selected layer colour').value).toBe('#e5bc74');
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
    fireEvent.click(screen.getByRole('tab', { name: 'Matching' }));
    fireEvent.click(screen.getByRole('button', { name: /^Items \(/ }));
    fireEvent.click(screen.getByLabelText('Select item-0'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move artwork' }));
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
  it.each(['MOVE', 'Move by offset', 'MOVENEW', 'COPYNEW'] as const)(
    '%s places selected artwork from layers outside the Layers panel selection',
    async (command) => {
      render(createElement(Home));
      await act(async () => {
        picker([
          file('ring.gbr', 'tests/fixtures/gerber/f004-clear-hole.gbr'),
          file('rectangle.gbr', 'tests/fixtures/gerber/f005-layer-mm-rectangle.gbr'),
        ]);
      });
      const ring = screen.getByRole('button', { name: /Select layer 1: ring.gbr/ });
      const rectangle = screen.getByRole('button', { name: /Select layer 2: rectangle.gbr/ });
      fireEvent.click(ring);
      expect(rectangle.getAttribute('aria-pressed')).toBe('false');
      const field = screen.getByLabelText<HTMLInputElement>('Command:');
      const submit = async (value: string) => {
        fireEvent.change(field, { target: { value } });
        await act(async () => {
          fireEvent.submit(field.closest('form') as HTMLFormElement);
        });
      };
      await submit('Z E');
      await submit('SELECT');
      fireEvent.change(screen.getByLabelText('Select mode'), {
        target: { value: 'visible' },
      });
      const canvas = screen.getByLabelText(/Gerber canvas/);
      fireEvent.pointerDown(canvas, { clientX: 5, clientY: 5 });
      fireEvent.pointerMove(canvas, { clientX: 845, clientY: 545 });
      fireEvent.pointerUp(canvas, { clientX: 845, clientY: 545 });
      expect(screen.getByLabelText('Selection count').textContent).toBe('2 objects selected');

      if (command === 'Move by offset') {
        fireEvent.click(screen.getByRole('button', { name: 'Edit menu' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Move artwork' }));
        expect(screen.getByText('World mm, Y up', { exact: true })).toBeTruthy();
        fireEvent.change(screen.getByLabelText('Move X offset (mm)'), { target: { value: '3' } });
        fireEvent.change(screen.getByLabelText('Move Y offset (mm)'), { target: { value: '-2' } });
        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: command }));
        });
      } else {
        if (command === 'COPYNEW') {
          fireEvent.click(screen.getByRole('button', { name: 'Edit menu' }));
          fireEvent.click(
            screen.getByRole('menuitem', { name: 'Copy to new layer with reference' }),
          );
        } else {
          await submit(command);
        }
        expect(field.placeholder).toContain('base point');
        await submit('#0,0');
        expect(field.placeholder).toContain('destination');
        await submit('@3,-2');
      }

      const details = () => screen.getByLabelText('Layer inspector');
      const inspect = (button: HTMLElement, bounds: RegExp, area: string) => {
        fireEvent.click(button);
        expect(within(details()).getByText(bounds)).toBeTruthy();
        expect(within(details()).getByText(area)).toBeTruthy();
      };
      // Independent arithmetic for the F004 ring and F005 rectangle is recorded in DRAFTING.md.
      if (command === 'MOVE' || command === 'Move by offset') {
        expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy();
        inspect(ring, /4\.000, -1\.000.*12\.000, 7\.000/, '48.000000');
        expect(details().textContent).toContain('1 holes');
        inspect(rectangle, /25\.400, 8\.700.*31\.400, 12\.700/, '24.000000');
      } else {
        expect(screen.getByRole('heading', { name: 'Layers (3)' })).toBeTruthy();
        const destination = screen.getByRole('button', { name: /Select layer 3: Layer 1/ });
        inspect(destination, /4\.000, -1\.000.*31\.400, 12\.700/, '72.000000');
        expect(screen.getByLabelText<HTMLInputElement>('Selected layer colour').value).toBe(
          '#8ab6ed',
        );
        expect(details().textContent).toContain('2 components · 1 holes');
        if (command === 'MOVENEW') {
          for (const source of [ring, rectangle]) {
            fireEvent.click(source);
            expect(within(details()).queryByText('Bounds mm')).toBeNull();
          }
        } else {
          inspect(ring, /1\.000, 1\.000.*9\.000, 9\.000/, '48.000000');
          inspect(rectangle, /22\.400, 10\.700.*28\.400, 14\.700/, '24.000000');
        }
      }
      await submit('UNDO');
      expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy();
      inspect(ring, /1\.000, 1\.000.*9\.000, 9\.000/, '48.000000');
      inspect(rectangle, /22\.400, 10\.700.*28\.400, 14\.700/, '24.000000');
    },
  );
  it.each(['keep', 'replace', 'cancel', 'horizontal', 'vertical'] as const)(
    'mirrors a cross-layer selection with the %s option',
    async (action) => {
      render(createElement(Home));
      await act(async () => {
        picker([
          file('ring.gbr', 'tests/fixtures/gerber/f004-clear-hole.gbr'),
          file('rectangle.gbr', 'tests/fixtures/gerber/f005-layer-mm-rectangle.gbr'),
        ]);
      });
      const ring = screen.getByRole('button', { name: /Select layer 1: ring.gbr/ });
      const rectangle = screen.getByRole('button', { name: /Select layer 2: rectangle.gbr/ });
      fireEvent.click(ring);
      const field = screen.getByLabelText<HTMLInputElement>('Command:');
      const submit = async (value: string) => {
        fireEvent.change(field, { target: { value } });
        await act(async () => fireEvent.submit(field.closest('form') as HTMLFormElement));
      };
      await submit('Z E');
      await submit('SELECT');
      fireEvent.change(screen.getByLabelText('Select mode'), {
        target: { value: 'visible' },
      });
      const canvas = screen.getByLabelText(/Gerber canvas/);
      fireEvent.pointerDown(canvas, { clientX: 5, clientY: 5 });
      fireEvent.pointerMove(canvas, { clientX: 845, clientY: 545 });
      fireEvent.pointerUp(canvas, { clientX: 845, clientY: 545 });
      expect(screen.getByLabelText('Selection count').textContent).toBe('2 objects selected');
      expect(rectangle.getAttribute('aria-pressed')).toBe('false');

      if (action === 'horizontal') {
        fireEvent.click(screen.getByRole('button', { name: 'Edit menu' }));
        await act(async () =>
          fireEvent.click(screen.getByRole('menuitem', { name: 'Flip horizontally' })),
        );
      } else if (action === 'vertical') {
        await submit('FLIPV');
      } else {
        await submit(action === 'keep' ? 'MI' : 'MIRROR');
        expect(field.placeholder).toContain('first point');
        await submit('#0,20');
        expect(field.placeholder).toContain('second point');
        await submit('@0,0');
        expect(screen.getByText('Mirror line needs two distinct, finite points.')).toBeTruthy();
        expect(field.placeholder).toContain('second point');
        fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
        await submit('@1,1');
        fireEvent.keyUp(window, { key: 'Shift' });
        expect(field.placeholder).toContain('replace originals');
        expect(field).toBe(document.activeElement);
        if (action === 'keep') await submit('');
        else if (action === 'replace') {
          await act(async () =>
            fireEvent.click(screen.getByRole('button', { name: 'Replace originals' })),
          );
        } else {
          fireEvent.keyDown(field, { key: 'Escape' });
          expect(screen.getByLabelText('Selection count').textContent).toBe('2 objects selected');
        }
      }

      const inspect = (button: HTMLElement, bounds: RegExp, area: string, holes: number) => {
        fireEvent.click(button);
        const details = screen.getByLabelText('Layer inspector');
        expect(within(details).getByText(bounds)).toBeTruthy();
        expect(within(details).getByText(area)).toBeTruthy();
        expect(details.textContent).toContain(`${holes} holes`);
      };
      // The fixture arithmetic and independent DXF readback are recorded in DRAFTING.md.
      const original = () => {
        inspect(ring, /1\.000, 1\.000.*9\.000, 9\.000/, '48.000000', 1);
        inspect(rectangle, /22\.400, 10\.700.*28\.400, 14\.700/, '24.000000', 0);
      };
      expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy();
      switch (action) {
        case 'keep':
          inspect(ring, /-19\.000, 1\.000.*9\.000, 29\.000/, '96.000000', 2);
          inspect(rectangle, /-9\.300, 10\.700.*28\.400, 48\.400/, '48.000000', 0);
          break;
        case 'replace':
          inspect(ring, /-19\.000, 21\.000.*-11\.000, 29\.000/, '48.000000', 1);
          inspect(rectangle, /-9\.300, 42\.400.*-5\.300, 48\.400/, '24.000000', 0);
          break;
        case 'horizontal':
          inspect(ring, /20\.400, 1\.000.*28\.400, 9\.000/, '48.000000', 1);
          inspect(rectangle, /1\.000, 10\.700.*7\.000, 14\.700/, '24.000000', 0);
          break;
        case 'vertical':
          inspect(ring, /1\.000, 6\.700.*9\.000, 14\.700/, '48.000000', 1);
          inspect(rectangle, /22\.400, 1\.000.*28\.400, 5\.000/, '24.000000', 0);
          break;
        case 'cancel':
          original();
          return;
      }
      await submit('UNDO');
      original();
    },
  );
  it.each([
    ['horizontal', { x: 6, y: 8 }, 'y', 10, /1\.000, 11\.000.*9\.000, 19\.000/],
    ['vertical', { x: 2, y: 4 }, 'x', 0, /-9\.000, 1\.000.*-1\.000, 9\.000/],
  ] as const)(
    'temporarily constrains the mirror line to the %s axis',
    async (axis, point, fixed, coordinate, bounds) => {
      render(createElement(Home));
      await act(async () => {
        picker([file('ring.gbr', 'tests/fixtures/gerber/f004-clear-hole.gbr')]);
      });
      fireEvent.click(screen.getByRole('tab', { name: 'Matching' }));
      fireEvent.click(screen.getByRole('button', { name: /^Items \(/ }));
      fireEvent.click(screen.getByLabelText('Select item-0'));
      const field = screen.getByLabelText<HTMLInputElement>('Command:');
      const submit = (value: string) => {
        fireEvent.change(field, { target: { value } });
        fireEvent.submit(field.closest('form') as HTMLFormElement);
      };
      submit('Z E');
      submit('MIRROR');
      submit('#0,10');
      expect(field.placeholder).toContain('Shift');

      const canvas = screen.getByLabelText<HTMLCanvasElement>(/Gerber canvas/);
      const scale = Number(canvas.dataset.scale);
      const position = {
        clientX: canvas.clientWidth / 2 + (point.x - Number(canvas.dataset.centreX)) * scale,
        clientY: canvas.clientHeight / 2 - (point.y - Number(canvas.dataset.centreY)) * scale,
      };
      const previewCoordinate = () => Number(canvas.getAttribute(`data-snap-${fixed}`));
      fireEvent.pointerMove(canvas, position);
      expect(previewCoordinate()).toBeCloseTo(point[fixed], 1);
      fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
      expect(previewCoordinate()).toBe(coordinate);
      fireEvent.keyUp(window, { key: 'Shift' });
      expect(previewCoordinate()).toBeCloseTo(point[fixed], 1);

      fireEvent.keyDown(canvas, { key: 'F8' });
      expect(previewCoordinate()).toBe(coordinate);
      fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
      expect(previewCoordinate()).toBeCloseTo(point[fixed], 1);
      fireEvent.keyUp(window, { key: 'Shift' });
      fireEvent.keyDown(canvas, { key: 'F8' });

      if (axis === 'horizontal') {
        fireEvent.pointerDown(canvas, { ...position, shiftKey: true });
        fireEvent.pointerUp(canvas, { ...position, shiftKey: true });
      } else {
        fireEvent.keyDown(canvas, { key: 'Enter', shiftKey: true });
      }
      expect(field.placeholder).toContain('replace originals');
      await act(async () => submit('Y'));
      const details = screen.getByLabelText('Layer inspector');
      expect(within(details).getByText(bounds)).toBeTruthy();
      expect(details.textContent).toContain('1 holes');
    },
  );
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
    ).toEqual(['File', 'Export', 'Snaps', 'Edit', 'Draw', 'View', 'Inspect', 'Measure']);
    expect(screen.queryByRole('button', { name: 'Cancel import' })).toBeNull();
    const input = screen.getByLabelText('Choose Gerber, NC drill, SVG or DXF files');
    const open = vi.spyOn(input, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'File menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Import artwork or NC drill files…' }));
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
    const badge = screen.getByRole('button', { name: /^Layer 1: \d+ errors/ });
    expect(badge.getAttribute('aria-description')).toBe('Show layer diagnostics');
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
  it('switches imported assembly files between assembly and full fabrication checks', async () => {
    const files = [
      ['Copper,L1,Top', '%ADD10C,1*%D10*X1000000Y1000000D03*'],
      ['Copper,L4,Bot', '%ADD10C,1*%D10*X1000000Y1000000D03*'],
      [
        'Component,L1,Top',
        '%TA.AperFunction,ComponentMain*%%ADD10C,0.3*%D10*%TO.C,U1*%X1000000Y1000000D03*',
      ],
      [
        'Component,L4,Bot',
        '%TA.AperFunction,ComponentMain*%%ADD10C,0.3*%D10*%TO.C,U2*%X1000000Y1000000D03*',
      ],
      ['Plated,1,4,PTH', '%ADD10C,0.4*%D10*X1000000Y1000000D03*'],
      ['Profile,NP', '%ADD10C,0*%D10*G01*X0Y0D02*X2000000D01*Y2000000D01*X0D01*Y0D01*'],
    ].map(([role, body], index) => {
      const text = `%FSLAX66Y66*%%MOMM*%%TF.FileFunction,${role}*%%TF.FilePolarity,Positive*%%TF.SameCoordinates*%${body}M02*`;
      return { name: `assembly-${index}.gbr`, size: text.length, text: async () => text };
    });
    render(createElement(Home));
    picker(files);
    await screen.findByRole('heading', { name: 'Layers (6)' });
    layerAction(1, 'Layer diagnostics…');
    const dialog = within(screen.getByRole('dialog', { name: 'Layer diagnostics' }));
    fireEvent.click(dialog.getByText(/Gerber set checks/));
    const mode = dialog.getByRole('combobox', { name: 'Check supplied files as' });
    fireEvent.change(mode, { target: { value: 'assembly' } });
    expect(dialog.getByText(/6 files · 0 findings/)).toBeTruthy();
    fireEvent.change(mode, { target: { value: 'fabrication' } });
    expect(dialog.getByText('Duplicate or missing copper layer numbers.')).toBeTruthy();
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
    expect(screen.getByLabelText('Layer selection count').textContent).toBe('3 layers selected');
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
  it('selects all objects from the context layer and adds another layer without duplicates', async () => {
    render(createElement(Home));
    picker([mm(), file('top.gbr', 'tests/fixtures/selection/f045.gbr')]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy());
    const footer = screen.getByLabelText('Import status').closest('footer') as HTMLElement;
    const status = within(footer);
    const count = status.getByLabelText('Selection count');
    expect(
      within(screen.getByRole('group', { name: 'Viewer status bar' })).queryByLabelText(
        'Selection count',
      ),
    ).toBeNull();
    fireEvent.change(status.getByLabelText('Select mode'), { target: { value: 'selected' } });
    layerAction(1, 'Select all objects');
    expect(count.textContent).toBe('1 object selected');

    const top = screen.getByRole('button', { name: 'Select layer 2: top.gbr' });
    fireEvent.keyDown(top, { key: 'F10', shiftKey: true });
    expect(count.textContent).toBe('1 object selected');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add all objects to selection' }));
    // F045 has 24 separate flashes alongside the original rectangle.
    expect(count.textContent).toBe('25 objects selected');
    expect(status.getByLabelText('Active layer selection count').textContent).toBe(
      '1 on active layer',
    );
    expect(top.getAttribute('aria-pressed')).toBe('false');
    expect(document.activeElement).toBe(top);
    layerAction(2, 'Add all objects to selection');
    expect(count.textContent).toBe('25 objects selected');

    fireEvent.click(screen.getByLabelText('Visible top.gbr'));
    openLayerMenu(2);
    expect(
      screen.getByRole<HTMLButtonElement>('menuitem', { name: 'Add all objects to selection' })
        .disabled,
    ).toBe(true);
    expect(count.textContent).toBe('1 object selected');
    fireEvent.keyDown(screen.getByRole('menu', { name: 'Layer actions' }), { key: 'Escape' });
    fireEvent.keyDown(top, { key: 'd', ctrlKey: true });
    openLayerMenu(1);
    expect(screen.getByRole('menuitem', { name: 'Select all objects' })).toBeTruthy();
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
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete layers' }));
    expect(screen.getByRole('heading', { name: 'Layers (0)' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Delete all' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    picker([mm()]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy());
  });
  it.each(['keyboard', 'click'])(
    'bypasses delete-all confirmation with Shift via %s',
    async (via) => {
      render(createElement(Home));
      picker([mm(), { ...inch(), name: 'top.gbr' }]);
      await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy());
      const remove = screen.getByRole('button', { name: 'Delete all' });
      if (via === 'keyboard') {
        act(() => remove.focus());
        fireEvent.keyDown(remove, { key: 'Delete', shiftKey: true, repeat: true });
        expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy();
        fireEvent.keyDown(remove, { key: 'Delete', shiftKey: true });
      } else {
        fireEvent.click(remove, { shiftKey: true });
      }
      expect(screen.queryByRole('dialog', { name: 'Delete all layers?' })).toBeNull();
      expect(screen.getByRole('heading', { name: 'Layers (0)' })).toBeTruthy();
      fireEvent.keyDown(screen.getByLabelText(/Gerber canvas/), { key: 'z', ctrlKey: true });
      expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy();
    },
  );
  it('uses a compact topmost-first stack, shared controls and keyboard layer actions', async () => {
    render(createElement(Home));
    picker([mm(), { ...inch(), name: 'top.gbr' }]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (2)' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: /^Layer \d+: \d+ (errors|warnings)/ })).toBeNull();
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
    expect(screen.queryByText('Drop artwork, pick and place or project files')).toBeNull();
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
  it('shows accepted arc rounding only as a note in layer diagnostics', async () => {
    render(createElement(Home));
    picker([file('rounded.gbr', 'tests/fixtures/arc-compatibility/f047.gbr')]);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Layers (1)' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: /^Layer 1:.*warnings/ })).toBeNull();
    expect(screen.queryByText(/ARC_ROUNDING/)).toBeNull();

    layerAction(1, 'Layer diagnostics…');
    const dialog = within(screen.getByRole('dialog', { name: 'Layer diagnostics' }));
    expect(dialog.getByText('0 errors · 0 warnings · 1 note')).toBeTruthy();
    expect(dialog.queryByText('ARC_ROUNDING')).toBeNull();
    fireEvent.change(dialog.getByRole('combobox', { name: 'Diagnostic severity' }), {
      target: { value: 'info' },
    });
    expect(dialog.getByText('ARC_ROUNDING')).toBeTruthy();
    expect(dialog.getByText('Note')).toBeTruthy();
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
      const warningBadge = screen.getByRole('button', { name: /^Layer 1: \d+ warnings/ });
      expect(warningBadge.getAttribute('aria-description')).toBe('Show layer diagnostics');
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
    expect(screen.getByText('Drop artwork, pick and place or project files')).toBeTruthy();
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
    const csv = 'R1,2,3';
    fireEvent.change(screen.getByLabelText('Choose pick and place files'), {
      target: { files: [{ name: 'placement.csv', size: csv.length, text: async () => csv }] },
    });
    await screen.findByRole('tab', { name: 'Pick and place', selected: true });
    expect(screen.getByRole('heading', { name: 'Layers (32)' })).toBeTruthy();
  });
  it('guards refresh while a clean workspace is waiting for an import', async () => {
    render(createElement(Home));
    const canLeave = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    expect(canLeave()).toBe(true);
    workerMode.delay = true;
    picker([inch()]);
    await screen.findByRole('progressbar', { name: 'Import progress' });
    expect(canLeave()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel import' }));
    await waitFor(() => expect(canLeave()).toBe(true));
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
    const percentSlot = screen.getByText('Stage 50%');
    const progress = screen.getByRole('progressbar', { name: 'Import progress' });
    expect(progress.getAttribute('value')).toBe('50');
    expect(progress.getAttribute('max')).toBe('100');
    act(() =>
      workerMode.report?.('Reconstructing contours: 1/20', {
        stage: 'Reconstructing contours',
        completed: 1,
        total: 20,
      }),
    );
    expect(screen.getByText('Stage 5%')).toBe(percentSlot);
    expect(progress.getAttribute('value')).toBe('5');
    act(() => workerMode.report?.('Preparing preview'));
    expect(progress.hasAttribute('value')).toBe(false);
    expect(percentSlot.isConnected).toBe(true);
    expect(percentSlot.textContent).toBe('');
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

it('clears artwork with Ctrl+D from the canvas, Layers panel, command input and page body', async () => {
  render(createElement(Home));
  await act(async () => {
    picker([file('hole.gbr', 'tests/fixtures/gerber/f004-clear-hole.gbr')]);
  });
  fireEvent.click(screen.getByRole('tab', { name: 'Matching' }));
  fireEvent.click(screen.getByRole('button', { name: /^Items \(/ }));
  const command = screen.getByLabelText<HTMLInputElement>('Command:');
  fireEvent.change(command, { target: { value: 'unfinished draft' } });
  const shortcut = { key: 'd', ctrlKey: true };

  for (const target of [
    screen.getByLabelText(/Gerber canvas/),
    screen.getByRole('button', { name: /Select layer 1: hole.gbr/ }),
    command,
    document.body,
  ]) {
    const item = screen.getByLabelText('Select item-0');
    fireEvent.click(item);
    expect(screen.getByLabelText('Selection count').textContent).toBe('1 object selected');
    act(() => {
      if (target === document.body) (document.activeElement as HTMLElement)?.blur();
      else target.focus();
    });
    expect(document.activeElement).toBe(target);
    expect(fireEvent.keyDown(target, { ...shortcut, shiftKey: true })).toBe(true);
    expect(screen.getByLabelText('Selection count').textContent).toBe('1 object selected');
    expect(fireEvent.keyDown(target, shortcut)).toBe(false);
    expect(screen.getByLabelText('Selection count').textContent).toBe('0 objects selected');
    expect(document.activeElement).toBe(target);
    expect(fireEvent.keyDown(target, shortcut)).toBe(true);
  }
  expect(command.value).toBe('unfinished draft');
});

it('switches command focus both ways with double Tab and keeps the draft', () => {
  render(createElement(Home));
  const file = screen.getByLabelText('File menu');
  const view = screen.getByLabelText('View menu');
  const command = screen.getByLabelText<HTMLInputElement>('Command:');
  const enter = screen.getByRole('button', { name: 'Enter' });
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  try {
    fireEvent.change(command, { target: { value: 'ZOOM' } });
    expect(command.placeholder).toContain('Double Tab switches focus');
    act(() => file.focus());
    expect(fireEvent.keyDown(file, { key: 'Tab' })).toBe(true);
    // Simulate the browser's focus traversal between the two presses.
    act(() => view.focus());
    clock.mockReturnValue(100);
    expect(fireEvent.keyDown(view, { key: 'Tab' })).toBe(false);
    expect(document.activeElement).toBe(command);
    clock.mockReturnValue(1000);
    expect(fireEvent.keyDown(command, { key: 'Tab' })).toBe(true);
    act(() => enter.focus());
    clock.mockReturnValue(1100);
    expect(fireEvent.keyDown(enter, { key: 'Tab' })).toBe(false);
    expect(document.activeElement).toBe(file);
    expect(command.value).toBe('ZOOM');
    expect(fireEvent.keyDown(file, { key: 'F6', ctrlKey: true })).toBe(true);
    expect(document.activeElement).toBe(file);
    expect(screen.getByLabelText('Open project file').tabIndex).toBe(-1);
    fireEvent.click(view);
    expect(screen.getByRole('menuitem', { name: 'Focus command line' }).textContent).toContain(
      'Double Tab',
    );
  } finally {
    clock.mockRestore();
  }
});

it('keeps slow, repeated, reverse and unavailable-return double Tab presses sequential', () => {
  render(createElement(Home));
  const file = screen.getByRole<HTMLButtonElement>('button', { name: 'File menu' });
  const command = screen.getByLabelText('Command:');
  const enter = screen.getByRole('button', { name: 'Enter' });
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  try {
    act(() => file.focus());
    expect(fireEvent.keyDown(file, { key: 'Tab' })).toBe(true);
    clock.mockReturnValue(500);
    expect(fireEvent.keyDown(file, { key: 'Tab' })).toBe(true);
    expect(fireEvent.keyDown(file, { key: 'Tab', repeat: true })).toBe(true);
    expect(fireEvent.keyDown(file, { key: 'Tab' })).toBe(true);
    expect(fireEvent.keyDown(file, { key: 'Tab', shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(file, { key: 'Tab' })).toBe(true);
    expect(document.activeElement).toBe(file);
    expect(fireEvent.keyDown(file, { key: 'Tab' })).toBe(false);
    expect(document.activeElement).toBe(command);

    file.disabled = true;
    expect(fireEvent.keyDown(command, { key: 'Tab' })).toBe(true);
    act(() => enter.focus());
    expect(fireEvent.keyDown(enter, { key: 'Tab' })).toBe(true);
    expect(document.activeElement).toBe(enter);
  } finally {
    clock.mockRestore();
  }
});

it('lists live artwork undo and redo steps without consuming a pending command prompt', async () => {
  render(createElement(Home));
  const field = screen.getByLabelText<HTMLInputElement>('Command:');
  const options = Array.from(field.list?.options ?? [], (option) => option.value);
  const undoHistoryOption = 'Show artwork undo history (UNDOHISTORY)';
  expect(options.filter((value) => /\([A-Z][A-Z0-9 ]*\)$/.test(value))).toEqual([
    undoHistoryOption,
    'Find stencil preset (STENCILPRESETS)',
    'Repeat last stencil edit (STENCILREPEAT)',
    'Undo (U)',
    'Redo (REDO)',
    'Move with reference (M)',
    'Move to new layer with reference (MOVENEW)',
    'Copy with reference (CO)',
    'Copy to new layer with reference (COPYNEW)',
    'Copy to clipboard with base point (COPYBASE)',
    'Paste at point (PASTECLIP)',
    'Mirror artwork (MI)',
    'Flip horizontally (FLIPH)',
    'Flip vertically (FLIPV)',
    'Copy artwork (COPYCLIP)',
    'Cut artwork (CUT)',
    'Move to new layer (MN)',
    'Delete artwork (ERASE)',
    'Paste artwork (PASTE)',
    'Paste at original coordinates (PASTEORIG)',
    'Clear selection (DESELECT)',
    'Set UCS origin (UCS)',
    'World coordinate system (WCS)',
    'Zoom window (Z W)',
    'Zoom selected (Z O)',
    'Zoom previous (Z P)',
    'Zoom realtime (Z R)',
    'Compare layers (COMPARE)',
    'D-code definitions (DCODES)',
    'Fit all (Z E)',
    'Pan (P)',
    'Select pattern (SELECT)',
    'Inspect artwork (INSPECT)',
    'Point distance (DIST)',
  ]);
  expect(options).toContain('Move artwork');
  expect(options).toContain('New project');
  const submit = async (value: string) => {
    fireEvent.change(field, { target: { value } });
    await act(async () => {
      fireEvent.submit(field.closest('form') as HTMLFormElement);
    });
  };
  const historyResult = () => {
    const log = screen.getByRole('log', { name: 'Command output' });
    expect(log.closest('details')?.open).toBe(true);
    return log.lastElementChild?.textContent;
  };

  await submit('HELP');
  expect(screen.getByRole('tooltip').textContent).toContain('UNDOHISTORY');
  await submit('undohistory');
  expect(historyResult()).toContain('No artwork edits to undo or redo.');

  await submit('New layer');
  await submit('RECTANGLE');
  await submit('#0,0');
  await submit('#2,1');
  await waitFor(() => expect(screen.getByText('Items (1)')).toBeTruthy());
  await submit('UCS');
  await submit('Z');
  fireEvent.change(field, { target: { value: undoHistoryOption } });
  fireEvent.keyDown(field, { key: ' ' });
  expect(historyResult()).toMatch(/^Command: UNDOHISTORY\n/);
  expect(historyResult()).toContain(
    'Undo (next first)\n1. Draw artwork\n2. New layer\nRedo (next first)\nNone.',
  );
  expect(field.placeholder).toBe('UCS: specify rotation angle in degrees');
  await submit('45');

  await submit('UNDO');
  await submit('UNDO');
  await submit('UNDOHISTORY');
  expect(historyResult()).toContain(
    'Undo (next first)\nNone.\nRedo (next first)\n1. New layer\n2. Draw artwork',
  );
  await submit('REDO');
  await submit('UNDOHISTORY');
  expect(historyResult()).toContain(
    'Undo (next first)\n1. New layer\nRedo (next first)\n1. Draw artwork',
  );

  await submit('New layer');
  await submit('UNDOHISTORY');
  expect(historyResult()).toContain(
    'Undo (next first)\n1. New layer\n2. New layer\nRedo (next first)\nNone.',
  );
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
  expect((field as HTMLInputElement).placeholder).toContain('Type a command or HELP');
  await submit('UNDO');
  expect(screen.getByText('96.000000')).toBeTruthy();
  expect(screen.getByText('Items (2)')).toBeTruthy();
});

it('keeps the footer Snap toggle in sync with the canvas shortcut and saved preference', () => {
  const view = render(createElement(Home));
  const snap = screen.getByRole('button', { name: 'Snap', pressed: true });
  expect(snap.nextElementSibling).toBe(screen.getByRole('button', { name: 'Tips' }));
  expect(snap.textContent).toBe('Snap');
  expect(snap.getAttribute('aria-description')).toBe('Snap to geometry (F3 on canvas)');

  fireEvent.keyDown(screen.getByLabelText(/Gerber canvas/), { key: 'F3' });
  expect(screen.getByRole('button', { name: 'Snap', pressed: false }).textContent).toBe('Snap');
  fireEvent.click(snap);
  expect(snap.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(snap);

  view.unmount();
  render(createElement(Home));
  expect(screen.getByRole('button', { name: 'Snap', pressed: false })).toBeTruthy();
});

it('toggles tips globally, keeps the toggle self-explanatory and remembers the setting', () => {
  vi.useFakeTimers();
  try {
    const view = render(createElement(Home));
    const button = screen.getByRole('button', { name: 'Tips', pressed: true });
    const status = screen.getByRole('status', { name: 'Import status' });
    expect(status.parentElement).toBe(button.parentElement);
    fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('false');

    fireEvent.pointerOver(
      within(status).getByText(
        'Choose or drop artwork or pick and place files, or open a project.',
      ),
    );
    act(() => vi.advanceTimersByTime(700));
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.pointerOver(button);
    act(() => vi.advanceTimersByTime(700));
    expect(screen.getByRole('tooltip').textContent).toBe('Show tooltips');

    view.unmount();
    render(createElement(Home));
    const restored = screen.getByRole('button', { name: 'Tips', pressed: false });
    fireEvent.click(restored);
    expect(restored.getAttribute('aria-pressed')).toBe('true');
    expect(restored.getAttribute('aria-description')).toBe('Hide tooltips');
  } finally {
    vi.useRealTimers();
  }
});
