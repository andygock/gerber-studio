// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import type { GeometryDocument } from '@gerber-studio/geometry';
import { findPatternMatches, type MatchingResult } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { parseGerber } from '@gerber-studio/gerber-parser';
import type { BoardDocument, BoardLayer } from '@gerber-studio/shared';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { StencilVisualPreview } from '../../apps/web/artwork/stencil-modifications';
import type { CentroidSet } from '../../apps/web/pick-and-place/model';
import { defaultPreferences } from '../../apps/web/preferences/settings';
import { measureClearance } from '../../apps/web/viewer/clearance.js';
import { DrawingPanel } from '../../apps/web/viewer/DrawingPanel';
import { dcodeHighlightColour } from '../../apps/web/viewer/dcode-highlight';
import { defaultNavigation, type NavigationProfileId } from '../../apps/web/viewer/navigation';
import { Viewer } from '../../apps/web/viewer/Viewer.js';
import { executeReplacementJob, type ReplacementJob } from '../../apps/web/workers/replacement';

const delayed = vi.hoisted(() => ({
  active: false,
  resolve: null as null | ((result: MatchingResult & { processingMs: number }) => void),
}));
const drawing = vi.hoisted(() => ({
  fills: [] as string[],
  strokes: [] as string[],
  transform: [] as number[],
  labels: [] as { text: string; transform: number[] }[],
  padCircles: [] as { x: number; y: number; radius: number }[],
  locatorCentres: [] as number[][],
  artworkPaints: 0,
  mapPaths: [] as { vertices: number[][]; colour: string }[],
  mapLabels: [] as { text: string; x: number; y: number; colour: string }[],
}));
const viewport = vi.hoisted(() => ({
  width: 850,
  height: 550,
  notify: null as null | (() => void),
}));
vi.mock('../../apps/web/viewer/clearance-worker', () => ({
  clearanceInWorker: vi.fn((a, b) => Promise.resolve(measureClearance(a, b))),
}));
vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: async (
    job: ReplacementJob,
    _signal?: AbortSignal,
    _makeWorker?: unknown,
    onPreview?: (preview: StencilVisualPreview) => void,
  ) => executeReplacementJob(job, onPreview),
}));
// This mock keeps viewer-flow tests deterministic while still running the real matching algorithm; transport cancellation and stale-message behaviour are covered by matching-worker.test.ts.
vi.mock('../../apps/web/viewer/matching-worker', () => ({
  searchInWorker: vi.fn((items, ids, tolerance) =>
    delayed.active
      ? new Promise((resolve) => {
          delayed.resolve = resolve;
        })
      : Promise.resolve({
          ...findPatternMatches(items, ids, { toleranceMm: tolerance }),
          processingMs: 1,
        }),
  ),
}));
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.stubGlobal('PointerEvent', MouseEvent);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private callback: () => void) {
        viewport.notify = callback;
      }
      observe() {
        this.callback();
      }
      disconnect() {}
    },
  );
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => viewport.width,
  });
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => viewport.height,
  });
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
  HTMLCanvasElement.prototype.hasPointerCapture = () => false;
  HTMLCanvasElement.prototype.releasePointerCapture = () => {};
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    const mapOverlay = !!this.closest('[aria-hidden="true"]');
    let vertices: number[][] = [];
    let circleCentre: number[] | null = null;
    const context = {
      fillStyle: '',
      globalAlpha: 1,
      savedAlpha: 1,
      clearRect() {
        if (mapOverlay) {
          drawing.mapPaths = [];
          drawing.mapLabels = [];
        } else {
          drawing.artworkPaints++;
          drawing.locatorCentres = [];
        }
      },
      setTransform(...values: number[]) {
        drawing.transform = values;
      },
      fillText(text: string, x: number, y: number) {
        drawing.labels.push({ text, transform: drawing.transform });
        if (mapOverlay) drawing.mapLabels.push({ text, x, y, colour: this.fillStyle });
      },
      measureText(text: string) {
        return { width: text.length * 6 };
      },
      save() {
        this.savedAlpha = this.globalAlpha;
      },
      restore() {
        this.globalAlpha = this.savedAlpha;
      },
      beginPath() {
        vertices = [];
        circleCentre = null;
      },
      moveTo(x: number, y: number) {
        if (mapOverlay) vertices.push([x, y]);
      },
      lineTo(x: number, y: number) {
        if (mapOverlay) vertices.push([x, y]);
      },
      arc(this: CanvasRenderingContext2D, x: number, y: number, radius: number) {
        circleCentre = [x, y];
        if (this.strokeStyle === '#68efff') drawing.padCircles.push({ x, y, radius });
      },
      rect() {},
      stroke(this: CanvasRenderingContext2D) {
        drawing.strokes.push(String(this.strokeStyle));
        if (mapOverlay && this.lineWidth <= 2)
          drawing.mapPaths.push({ vertices, colour: String(this.strokeStyle) });
      },
      closePath() {},
      fill(this: CanvasRenderingContext2D) {
        drawing.fills.push(String(this.fillStyle));
        if (mapOverlay) drawing.mapPaths.push({ vertices, colour: String(this.fillStyle) });
        if (circleCentre && this.fillStyle === 'rgba(16, 24, 32, 0.35)')
          drawing.locatorCentres.push(circleCentre);
      },
      setLineDash() {},
    };
    return context as unknown as CanvasRenderingContext2D;
  });
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  delayed.active = false;
  delayed.resolve = null;
  drawing.fills = [];
  drawing.strokes = [];
  drawing.labels = [];
  drawing.padCircles = [];
  drawing.locatorCentres = [];
  drawing.artworkPaints = 0;
  drawing.mapPaths = [];
  drawing.mapLabels = [];
  viewport.width = 850;
  viewport.height = 550;
  viewport.notify = null;
});

it('restores the stencil tool, subpanel and valid settings after a same-tab reload', () => {
  const document = board();
  const props = {
    board: document,
    activeLayerId: 'paste',
    onInspect: vi.fn(),
    editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
  };
  const field = <T extends HTMLInputElement | HTMLSelectElement>(name: string) =>
    screen.getByLabelText<T>(name);
  const initial = render(createElement(Viewer, props));
  fireEvent.click(screen.getByRole('tab', { name: 'Stencil' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Area reduction' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit drawing…' }));
  fireEvent.change(field('Modification area reduction (%)'), { target: { value: '23' } });
  fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));
  fireEvent.change(field('Stencil settings and review'), { target: { value: 'profile' } });
  fireEvent.change(field('Select mode'), { target: { value: 'selected' } });
  initial.unmount();

  // A refresh starts with an empty project. Fall back until the requested tool is actionable.
  const view = render(
    createElement(Viewer, {
      ...props,
      board: { ...document, layers: [], boundsMm: null },
      activeLayerId: null,
    }),
  );
  expect(screen.getByRole('tab', { selected: true }).getAttribute('aria-label')).toBe('Library');
  view.rerender(createElement(Viewer, { ...props, board: board() }));
  expect(screen.getByRole('tab', { selected: true }).getAttribute('aria-label')).toBe('Stencil');
  expect(field('Stencil settings and review').value).toBe('profile');
  expect(screen.getByLabelText('Area reduction').getAttribute('aria-checked')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit drawing…' }));
  expect(field('Modification area reduction (%)').value).toBe('23');
  expect(field('Select mode').value).toBe('selected');
  expect(canvas().dataset.selectedCount).toBe('0');
  view.unmount();

  // A separate tab session has fresh tool state even with the same origin-wide storage.
  sessionStorage.clear();
  render(createElement(Viewer, { ...props, board: board() }));
  expect(screen.getByRole('tab', { selected: true }).getAttribute('aria-label')).toBe('Matching');
  expect(screen.getByLabelText('Retained dimensions').getAttribute('aria-checked')).toBe('true');
  expect(field('Select mode').value).toBe('visible');
});

it('draws LINE and finishes POLYLINE through existing coordinate entry, with Escape and stale-owner guards', () => {
  const onDrawings = vi.fn().mockResolvedValue(true);
  const props = {
    board: board(),
    activeLayerId: 'paste',
    onInspect: () => {},
    editing: { disabled: false, onAction: vi.fn(), onDrawings },
  };
  const view = render(createElement(Viewer, props));
  const field = screen.getByLabelText('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  fireEvent.click(screen.getByRole('button', { name: 'Line' }));
  submit('#0,0');
  submit('@4,0');
  expect(onDrawings.mock.calls[0]?.[2][0].primitive).toEqual({
    kind: 'line',
    points: [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
    ],
    width: 1,
    closed: false,
  });
  submit('PLINE');
  submit('#0,0');
  submit('#4,0');
  submit('');
  expect(onDrawings).toHaveBeenCalledTimes(2);
  submit('LINE');
  submit('#0,0');
  fireEvent.keyDown(field, { key: 'Escape' });
  submit('#2,0');
  expect(onDrawings).toHaveBeenCalledTimes(2);
  submit('LINE');
  submit('#0,0');
  view.rerender(createElement(Viewer, { ...props, activeLayerId: 'changed' }));
  submit('#4,0');
  expect(onDrawings).toHaveBeenCalledTimes(2);
});
it('restarts a toolbar drawing from idle Space and preserves active prompts and drafts', () => {
  const onDrawings = vi.fn().mockResolvedValue(true);
  const undo = vi.fn();
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: () => {},
      editing: {
        disabled: false,
        onAction: vi.fn(),
        onDrawings,
        historyActions: [{ label: 'Undo', run: undo }],
      },
    }),
  );
  const field = screen.getByLabelText<HTMLInputElement>('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  fireEvent.click(screen.getByRole('button', { name: 'Line' }));
  submit('#0,0');
  fireEvent.keyDown(canvas(), { key: ' ' });
  expect(field.placeholder).toContain('LINE: next point');
  submit('#4,3');
  expect(onDrawings).toHaveBeenCalledOnce();

  submit('UNDO');
  submit('MOVE'); // No placement handler is present, so this tool cannot start.
  fireEvent.change(field, { target: { value: 'draft' } });
  fireEvent.keyDown(canvas(), { key: ' ' });
  expect(field.value).toBe('draft');
  fireEvent.change(field, { target: { value: '' } });

  fireEvent.keyDown(canvas(), { key: ' ', repeat: true });
  fireEvent.keyDown(canvas(), { key: ' ', shiftKey: true });
  expect(field.placeholder).toContain('Type a command');
  fireEvent.keyDown(canvas(), { key: ' ' });
  expect(field.placeholder).toBe('LINE: first point');
  expect(undo).toHaveBeenCalledOnce();
  expect(onDrawings).toHaveBeenCalledOnce();
  submit('#2,1');
  submit('@1,0');
  expect(onDrawings.mock.calls[1]?.[2][0].primitive.points).toEqual([
    { x: 2, y: 1 },
    { x: 3, y: 1 },
  ]);
  fireEvent.keyDown(field, { key: ' ' });
  expect(field.placeholder).toBe('LINE: first point');
});

it.each([
  ['LINE', { x: 6, y: 0 }],
  ['PLINE', { x: 4, y: 4 }],
  ['POLYGON', { x: 6, y: 0 }],
] as const)('uses temporary Ortho for the %s canvas direction', (tool, expected) => {
  const onDrawings = vi.fn().mockResolvedValue(true);
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: () => {},
      preferences: { ...defaultPreferences, snapping: false },
      editing: { disabled: false, onAction: vi.fn(), onDrawings },
    }),
  );
  const field = screen.getByLabelText<HTMLInputElement>('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  if (tool === 'PLINE') submit('UCS Z 45');
  submit(tool);
  if (tool === 'POLYGON') submit('5');
  submit('#0,0');
  expect(field.placeholder).toContain('Shift toggles Ortho');

  fireEvent.pointerMove(canvas(), point(6, 2));
  expect(Number(canvas().dataset.snapY)).toBeCloseTo(2);
  fireEvent.keyDown(field, { key: 'Shift', shiftKey: true });
  expect(Number(canvas().dataset.snapX)).toBeCloseTo(expected.x);
  expect(Number(canvas().dataset.snapY)).toBeCloseTo(expected.y);
  click(6, 2, { shiftKey: true });
  fireEvent.keyUp(window, { key: 'Shift' });
  if (tool === 'PLINE') submit('');

  const primitive = onDrawings.mock.calls[0]?.[2][0].primitive;
  if (tool === 'POLYGON') {
    expect(primitive).toMatchObject({ kind: 'polygon', angle: 0, sides: 5 });
    expect(primitive.radius).toBeCloseTo(6);
  } else {
    expect(primitive.points[1].x).toBeCloseTo(expected.x);
    expect(primitive.points[1].y).toBeCloseTo(expected.y);
  }
});

it.each(['MOVE', 'COPY', 'DIST'] as const)(
  'uses the same temporary Ortho for %s point picks',
  async (tool) => {
    const onPlace = vi.fn().mockResolvedValue(undefined);
    render(
      createElement(Viewer, {
        board: board(),
        activeLayerId: 'paste',
        onInspect: () => {},
        preferences: { ...defaultPreferences, snapping: false },
        editing: { disabled: false, onAction: vi.fn(), onPlace },
      }),
    );
    if (tool !== 'DIST') fireEvent.click(screen.getByLabelText('Select item-0'));
    const field = screen.getByLabelText<HTMLInputElement>('Command:');
    const submit = (value: string) => {
      fireEvent.change(field, { target: { value } });
      fireEvent.submit(field.closest('form') as HTMLFormElement);
    };
    submit(tool);
    submit('#0,0');
    fireEvent.pointerMove(canvas(), point(6, 2));
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    expect(Number(canvas().dataset.snapX)).toBeCloseTo(6);
    expect(Number(canvas().dataset.snapY)).toBe(0);
    await act(async () => click(6, 2, { shiftKey: true }));
    fireEvent.keyUp(window, { key: 'Shift' });
    if (tool === 'DIST') {
      expect(screen.getByLabelText('Measured distance').textContent).toContain('6.000 mm');
    } else {
      expect(onPlace.mock.calls[0]?.[0]).toBe(tool.toLowerCase());
      expect(onPlace.mock.calls[0]?.[2].x).toBeCloseTo(6);
      expect(onPlace.mock.calls[0]?.[2].y).toBe(0);
    }
  },
);

it('accepts numeric rectangle/circle dimensions and keeps typed points exact with Ortho enabled', () => {
  const onDrawings = vi.fn().mockResolvedValue(true);
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: () => {},
      editing: { disabled: false, onAction: vi.fn(), onDrawings },
    }),
  );
  const field = screen.getByLabelText('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  submit('ORTHO ON');
  submit('LINE');
  submit('#0,0');
  submit('#4,3');
  expect(onDrawings.mock.calls[0]?.[2][0].primitive.points[1]).toEqual({ x: 4, y: 3 });
  submit('REC');
  submit('#0,0');
  submit('D');
  submit('8,6');
  expect(onDrawings.mock.calls[1]?.[2][0].primitive).toMatchObject({
    kind: 'rectangle',
    width: 8,
    height: 6,
  });
  submit('CIRCLE');
  submit('#0,0');
  submit('D');
  submit('4');
  expect(onDrawings.mock.calls[2]?.[2][0].primitive).toMatchObject({ kind: 'circle', radius: 2 });
  submit('POLYGON');
  submit('4');
  submit('#0,0');
  submit('2');
  expect(onDrawings.mock.calls[3]?.[2][0].primitive).toMatchObject({
    kind: 'polygon',
    radius: 2,
    sides: 4,
  });
  expect(field.closest('section')?.textContent).toContain('POLYGON accepted.');
  fireEvent.keyDown(field, { key: 'F8' });
  expect(screen.getByRole('button', { name: 'Ortho' }).getAttribute('aria-pressed')).toBe('false');
});

it('edits saved shape dimensions through Properties with immutable owner callbacks', async () => {
  // Selecting a definition mounts sibling overlays; each must own a distinct React identity.
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const input = board(),
    layer = input.layers[0];
  if (!layer) throw new Error('Missing layer.');
  const definition = {
    id: 'editable',
    enabled: true,
    polarity: 'dark' as const,
    primitive: { kind: 'circle' as const, centre: { x: 20, y: 0 }, radius: 1 },
  };
  const onDrawings = vi.fn().mockResolvedValue(true);
  render(
    createElement(Viewer, {
      board: {
        ...input,
        layers: [{ ...layer, drawingBase: layer.geometry, drawings: [definition] }],
      },
      activeLayerId: 'paste',
      onInspect: () => {},
      editing: { disabled: false, onAction: vi.fn(), onDrawings },
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Draw menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit drawn shapes' }));
  fireEvent.change(screen.getByLabelText('Shape Radius (mm)'), { target: { value: '2' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Apply dimensions' })));
  expect(onDrawings.mock.calls[0]?.[0]).toBe('paste');
  expect(onDrawings.mock.calls[0]?.[1]).toBe(layer.geometry);
  expect(onDrawings.mock.calls[0]?.[2][0].primitive.radius).toBe(2);
  const messages = errors.mock.calls;
  errors.mockRestore();
  expect(messages.filter((call) => String(call[0]).includes('same key'))).toEqual([]);
});

it('restores incomplete vertex drafts after switching shapes and blocks stale application', () => {
  const layer = board().layers[0];
  if (!layer?.geometry) throw new Error('Missing layer');
  const drawings = ['a', 'b'].map((id) => ({
    id,
    enabled: true,
    polarity: 'dark' as const,
    primitive: {
      kind: 'polyline' as const,
      width: 1,
      closed: false,
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
    },
  }));
  const props = {
    layer: { ...layer, drawings },
    editing: { disabled: false, onAction: vi.fn(), onDrawings: vi.fn() },
  };
  const view = render(createElement(DrawingPanel, { ...props, selectedId: 'a' }));
  const vertexField = () => screen.getByLabelText<HTMLTextAreaElement>('Shape vertices');
  fireEvent.change(vertexField(), { target: { value: '0,0\n1,' } });
  view.rerender(createElement(DrawingPanel, { ...props, selectedId: 'b' }));
  expect(vertexField().value).toBe('0,0\n1,1');
  view.rerender(createElement(DrawingPanel, { ...props, selectedId: 'a' }));
  expect(vertexField().value).toBe('0,0\n1,');
  view.rerender(
    createElement(DrawingPanel, {
      ...props,
      layer: { ...props.layer, geometry: { ...layer.geometry } },
      selectedId: 'a',
    }),
  );
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Apply dimensions' }).disabled).toBe(
    true,
  );
  fireEvent.click(screen.getByText('Discard draft and reload dimensions'));
  expect(vertexField().value).toBe('0,0\n1,1');
});

it('cycles overlapping editable operands without relying on merged material IDs', () => {
  const input = board(),
    layer = input.layers[0];
  if (!layer) throw new Error('Missing layer.');
  render(
    createElement(Viewer, {
      board: {
        ...input,
        layers: [
          {
            ...layer,
            drawings: [1, 2].map((radius) => ({
              id: `circle-${radius}`,
              enabled: true,
              polarity: 'dark' as const,
              primitive: { kind: 'circle' as const, centre: { x: 0, y: 0 }, radius },
            })),
          },
        ],
      },
      activeLayerId: 'paste',
      onInspect: vi.fn(),
      editing: { disabled: false, onAction: vi.fn(), onDrawings: vi.fn() },
    }),
  );
  const canvas = document.querySelector('canvas');
  if (!canvas) throw new Error('Missing canvas.');
  fireEvent.keyDown(canvas, { key: 'Tab' });
  expect((screen.getByLabelText('Editable drawing') as HTMLSelectElement).value).toBe('circle-1');
  expect(screen.getByLabelText('Selection count').textContent).toBe('1 drawing selected');
  fireEvent.keyDown(canvas, { key: 'Tab' });
  expect((screen.getByLabelText('Editable drawing') as HTMLSelectElement).value).toBe('circle-2');
  fireEvent.keyDown(canvas, { key: 'Tab', shiftKey: true });
  expect((screen.getByLabelText('Editable drawing') as HTMLSelectElement).value).toBe('circle-1');
});

it('enables selection tools only while material is selected', () => {
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: vi.fn(),
      editing: { disabled: false, onAction: vi.fn(), onArray: vi.fn(), onPlace: vi.fn() },
    }),
  );
  const array = screen.getByRole<HTMLButtonElement>('button', { name: 'Rect array' });
  const inspect = screen.getByRole('tab', { name: 'Inspect' });
  expect(array.disabled).toBe(true);
  expect(inspect.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(screen.getByLabelText('Select item-0'));
  expect(array.disabled).toBe(false);
  expect(inspect.getAttribute('aria-disabled')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
  expect(array.disabled).toBe(true);
  expect(inspect.getAttribute('aria-disabled')).toBe('true');
});

it('opens rectangular array settings from the Draw menu and routes selected material through its owner', async () => {
  const onArray = vi.fn().mockResolvedValue(true);
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: () => {},
      editing: { disabled: false, onAction: vi.fn(), onDrawings: vi.fn(), onArray },
    }),
  );
  fireEvent.click(screen.getByLabelText('Select item-0'));
  fireEvent.click(screen.getByRole('button', { name: 'Draw menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Rectangular array' }));
  fireEvent.change(screen.getByLabelText('Array Rows'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Array Columns'), { target: { value: '3' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Apply array' })));
  expect(onArray.mock.calls[0]?.[0]).toBe('paste');
  expect(onArray.mock.calls[0]?.[2]).toEqual(['item-0']);
  expect(onArray.mock.calls[0]?.[3]).toMatchObject({ kind: 'rectangular', rows: 2, columns: 3 });
});

it('shows stencil checks, measurements and the current drawing in Properties through their menus', () => {
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: vi.fn(),
      editing: { disabled: false, onAction: vi.fn(), onDrawings: vi.fn() },
    }),
  );
  expect(screen.queryByRole('tab', { name: /^(Array|Draw|Move|Checks|Measure)$/ })).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Properties' }));
  expect(screen.getByText('Start a tool to see its properties.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Collapse Tool panels' }));
  fireEvent.click(screen.getByRole('button', { name: 'Inspect menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Stencil checks…' }));
  const properties = screen.getByRole('tabpanel', { name: 'Properties' });
  expect(within(properties).getByRole('button', { name: 'Run stencil checks' })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Measure menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Point distance' }));
  expect(
    within(properties).getByRole('complementary', { name: 'Measurement controls' }),
  ).toBeTruthy();
  expect(within(properties).queryByRole('button', { name: 'Run stencil checks' })).toBeNull();
  expect(
    within(properties).getByRole<HTMLButtonElement>('button', { name: 'Add point' }).disabled,
  ).toBe(false);

  fireEvent.click(screen.getByRole('button', { name: 'Draw menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Rectangle' }));
  const drawing = within(properties).getByRole('group', { name: 'Current drawing' });
  expect(within(drawing).getByRole('spinbutton', { name: 'Width (mm)' })).toBeTruthy();
  expect(
    within(properties).queryByRole('complementary', { name: 'Measurement controls' }),
  ).toBeNull();
});

it('opens polar arrays from the toolbar and accepts centre/count/sweep/rotation settings', async () => {
  const onArray = vi.fn().mockResolvedValue(true);
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: () => {},
      editing: { disabled: false, onAction: vi.fn(), onDrawings: vi.fn(), onArray },
    }),
  );
  fireEvent.click(screen.getByLabelText('Select item-0'));
  fireEvent.click(screen.getByRole('button', { name: 'Polar array' }));
  fireEvent.change(screen.getByLabelText('Array Centre X (world mm)'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Array Sweep (degrees)'), { target: { value: '-180' } });
  fireEvent.click(screen.getByLabelText('Array Rotate items'));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Apply array' })));
  expect(onArray.mock.calls[0]?.[3]).toMatchObject({
    kind: 'polar',
    count: 4,
    centre: { x: 5, y: 0 },
    sweep: -180,
    rotateItems: false,
  });
});

it('restores array parameters after reselection and starts with a fresh centre', () => {
  const props = {
    activeLayerId: 'paste',
    onInspect: vi.fn(),
    editing: { disabled: false, onAction: vi.fn(), onArray: vi.fn() },
  };
  const initial = render(createElement(Viewer, { ...props, board: board() }));
  fireEvent.click(screen.getByLabelText('Select item-0'));
  fireEvent.click(screen.getByRole('button', { name: 'Polar array' }));
  fireEvent.change(screen.getByLabelText('Array Centre X (world mm)'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Array Count'), { target: { value: '8' } });
  initial.unmount();

  render(createElement(Viewer, { ...props, board: board() }));
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Rect array' }).disabled).toBe(true);
  contextAction('Fit all');
  click(1, 5);
  expect(screen.getByRole('tab', { name: 'Properties', selected: true })).toBeTruthy();
  expect(screen.getByLabelText<HTMLSelectElement>('Array type').value).toBe('polar');
  expect(screen.getByLabelText<HTMLInputElement>('Array Count').valueAsNumber).toBe(8);
  expect(screen.getByLabelText<HTMLInputElement>('Array Centre X (world mm)').valueAsNumber).toBe(
    0,
  );
});

it('finishes a canvas-owned polyline with Enter and cancels drawing before picking a UCS origin', () => {
  const onDrawings = vi.fn().mockResolvedValue(true);
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: () => {},
      editing: { disabled: false, onAction: vi.fn(), onDrawings },
    }),
  );
  const field = screen.getByLabelText('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  submit('PLINE');
  submit('#0,0');
  submit('#4,0');
  fireEvent.keyDown(canvas(), { key: 'Enter' });
  expect(onDrawings).toHaveBeenCalledTimes(1);
  submit('LINE');
  submit('#0,0');
  fireEvent.click(screen.getByRole('button', { name: 'View menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Set UCS origin' }));
  submit('#10,20');
  expect(onDrawings).toHaveBeenCalledTimes(1);
  expect((field as HTMLInputElement).placeholder).toContain('Space repeats LINE');
  submit('LINE');
  fireEvent.keyDown(field, { key: 'Escape' });
  fireEvent.change(field, { target: { value: 'CIRCLE' } });
  fireEvent.keyDown(field, { key: ' ' });
  expect((field as HTMLInputElement).placeholder).toContain('CIRCLE');
});

function board(): BoardDocument<GeometryDocument> {
  const geometry = interpretGerber(
    readFileSync('tests/fixtures/selection/f045.gbr', 'utf8'),
  ).geometry;
  if (!geometry) throw new Error();
  const layer: BoardLayer<GeometryDocument> = {
    id: 'paste',
    sourceName: 'paste.gbr',
    displayName: 'Paste',
    source: '',
    sourceUnits: 'mm',
    attributes: {},
    diagnostics: [],
    state: 'ready',
    parseResult: null,
    geometry,
    boundsMm: geometry.boundsMm,
    visible: true,
    colour: '#8ab6ed',
    opacity: 1,
  };
  return { id: 'board', worldUnits: 'mm', layers: [layer], boundsMm: geometry.boundsMm };
}
function contextAction(label: string) {
  fireEvent.contextMenu(canvas(), { clientX: 400, clientY: 200 });
  fireEvent.click(
    screen.getByRole(
      ['Fit all', 'Zoom in', 'Zoom out'].includes(label) ? 'menuitem' : 'menuitemcheckbox',
      { name: label },
    ),
  );
}
function canvas(): HTMLCanvasElement {
  return screen.getByLabelText(/Gerber canvas/) as HTMLCanvasElement;
}
function point(x: number, y: number) {
  const element = canvas(),
    scale = Number(element.dataset.scale),
    cx = Number(element.dataset.centreX),
    cy = Number(element.dataset.centreY);
  return { clientX: 425 + (x - cx) * scale, clientY: 275 - (y - cy) * scale };
}
function click(x: number, y: number, modifiers = {}) {
  const at = point(x, y);
  fireEvent.pointerDown(canvas(), { ...at, ...modifiers });
  fireEvent.pointerUp(canvas(), { ...at, ...modifiers });
}
function marquee(reverse = false, modifiers = {}) {
  contextAction('Fit all');
  const a = point(reverse ? 2 : -4, reverse ? 10 : 4),
    b = point(reverse ? -4 : 2, reverse ? 4 : 10);
  fireEvent.pointerDown(canvas(), { ...a, ...modifiers });
  fireEvent.pointerMove(canvas(), b);
  fireEvent.pointerUp(canvas(), b);
}
it('passes radius pairs to stencil and warns before using shared pads', () => {
  // F045 contains the same annulus and rectangle pair at a quarter turn.
  const owner: CentroidSet = {
    id: 'centroid-file',
    name: 'pairs.csv',
    visible: true,
    points: [
      { designator: 'R1', position: { x: -1, y: 5 }, angle: 0, fields: [] },
      { designator: 'R2', position: { x: 11, y: 7 }, angle: 90, fields: [] },
      { designator: 'R3', position: { x: -3.4, y: 5 }, angle: 0, fields: [] },
    ],
  };
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect() {},
      centroidSets: [owner],
      editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
    }),
  );
  const browser = () => within(screen.getByRole('group', { name: 'Designator browser' }));
  const filter = () => browser().getByRole('textbox', { name: 'Filter designators' });
  const selectPads = () =>
    fireEvent.click(browser().getByRole('button', { name: 'Select overlapping pads' }));
  fireEvent.change(browser().getByRole('spinbutton', { name: 'Radius (mm)' }), {
    target: { value: '2.1' },
  });
  fireEvent.change(filter(), { target: { value: 'R1 R2' } });
  selectPads();
  expect(screen.getByLabelText('Pad selection groups').textContent).toBe(
    '2 groups · 2 pairs · 1 unique shape',
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Stencil' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Replace shape' }));
  fireEvent.click(screen.getByRole('combobox', { name: 'Aperture shape' }));
  fireEvent.click(screen.getByRole('option', { name: 'Home plate · truncated nose' }));
  expect(screen.getByText('2 pairs · automatic axes')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Rules' }));
  fireEvent.change(screen.getByLabelText('Selected pad group'), { target: { value: '0' } });
  expect(
    screen.getByLabelText<HTMLInputElement>('Assignment target IDs').value.split(','),
  ).toHaveLength(2);

  fireEvent.click(screen.getByRole('tab', { name: 'Pick and place' }));
  fireEvent.change(filter(), { target: { value: 'R1 R2 R3' } });
  selectPads();
  expect(browser().getByRole('alert').textContent).toContain('share 1 artwork object');
  expect(canvas().dataset.selectedCount).toBe('4');
  fireEvent.click(screen.getByRole('tab', { name: 'Stencil' }));
  expect(screen.getByRole('alert').textContent).toContain('Overlapping radius selections');
});
it('labels centroids, uses ordinary Point options to move the file and selects pads by designator', async () => {
  const owner: CentroidSet = {
    id: 'centroid-file',
    name: 'board.csv',
    visible: true,
    points: [
      {
        designator: 'R1',
        position: { x: 20, y: 9 },
        angle: 90,
        fields: [
          { label: 'Value', value: '10k' },
          { label: 'Side', value: 'Top' },
        ],
      },
      {
        designator: 'R2',
        position: { x: 16, y: 9 },
        angle: 0,
        fields: [{ label: 'Layer', value: 'B.Cu' }],
      },
    ],
  };
  const onCentroidChange = vi.fn<NonNullable<Parameters<typeof Viewer>[0]['onCentroidChange']>>();
  const props = { board: board(), activeLayerId: 'paste', onInspect() {}, onCentroidChange };
  const view = render(createElement(Viewer, { ...props, centroidSets: [owner] }));
  expect(screen.getAllByRole('tab').at(-1)?.getAttribute('aria-label')).toBe('Pick and place');
  const designatorsOnly = screen.getByRole('button', { name: 'Designators only', pressed: false });
  const arrows = screen.getByRole('button', {
    name: 'Show rotation arrows',
    description: 'Show rotation arrows',
    pressed: false,
  });
  expect(arrows.hasAttribute('title')).toBe(false);
  fireEvent.click(designatorsOnly);
  expect(designatorsOnly.getAttribute('aria-pressed')).toBe('true');
  expect((arrows as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(designatorsOnly);
  expect(drawing.labels.map(({ text }) => text)).toEqual(expect.arrayContaining(['R1', 'R2']));
  fireEvent.pointerMove(canvas(), point(20, 9));
  expect(screen.queryByRole('tooltip')).toBeNull();
  expect((await screen.findByRole('tooltip')).textContent).toContain('Value · 10k');
  fireEvent.click(arrows);
  expect(arrows.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Move by centroid' }));
  click(20, 9);
  fireEvent.contextMenu(canvas(), point(1.1, 5));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Geometric Center' }));
  click(1.1, 5);
  const moved = onCentroidChange.mock.lastCall?.[1];
  expect(onCentroidChange.mock.lastCall?.[0]).toBe(owner);
  if (!moved) throw new Error('Expected the aligned centroid file');
  expect(moved.points.map(({ position }) => position.x)).toEqual([1, -3]);
  for (const { position } of moved.points) expect(position.y).toBeCloseTo(5, 10);
  view.rerender(createElement(Viewer, { ...props, centroidSets: [moved] }));
  expect(drawing.padCircles).toHaveLength(0);
  const browser = within(screen.getByRole('group', { name: 'Designator browser' }));
  const showRadius = browser.getByRole<HTMLInputElement>('checkbox', { name: 'Show radius' });
  const radius = browser.getByRole<HTMLInputElement>('spinbutton', { name: 'Radius (mm)' });
  const selectPads = browser.getByRole<HTMLButtonElement>('button', {
    name: 'Select overlapping pads',
  });
  const clearObjects = browser.getByRole<HTMLButtonElement>('button', {
    name: 'Clear object selection',
    description: 'Clear object selection (Ctrl+D)',
  });
  expect(showRadius.checked).toBe(true);
  expect(radius.value).toBe('0.5');
  expect(selectPads.disabled).toBe(true);
  expect(clearObjects.disabled).toBe(true);
  fireEvent.click(browser.getByRole('button', { name: 'R1' }));
  expect(drawing.padCircles).toHaveLength(1);
  expect(drawing.padCircles[0]?.radius).toBeCloseTo(0.5 * Number(canvas().dataset.scale));
  const filter = browser.getByRole<HTMLTextAreaElement>('textbox', { name: 'Filter designators' });
  expect(filter.rows).toBe(2);
  fireEvent.change(filter, { target: { value: 'r1\nR2' } });
  drawing.padCircles = [];
  fireEvent.change(radius, { target: { value: '0.3' } });
  expect(drawing.padCircles).toHaveLength(2);
  expect(drawing.padCircles[0]?.radius).toBeCloseTo(0.3 * Number(canvas().dataset.scale));
  expect(canvas().dataset.selectedCount).toBe('0');
  drawing.padCircles = [];
  const mapMode = screen.getByRole('button', { name: 'Map mode' });
  fireEvent.click(mapMode);
  expect(drawing.padCircles).toHaveLength(2);
  expect(drawing.padCircles[0]?.radius).toBeCloseTo(0.3 * Number(canvas().dataset.scale));
  expect(drawing.padCircles[0]?.x).toBeCloseTo(point(1, 5).clientX);
  fireEvent.click(selectPads);
  expect(canvas().dataset.selectedCount).toBe('2');
  expect(screen.getByLabelText('Pad selection groups').textContent).toBe(
    '0 groups · 0 pairs · 0 unique shapes',
  );
  expect(clearObjects.disabled).toBe(false);
  fireEvent.click(clearObjects);
  expect(canvas().dataset.selectedCount).toBe('0');
  expect(screen.getByLabelText('Designator selection count').textContent).toBe(
    '2 designators selected',
  );
  expect(screen.queryByLabelText('Pad selection groups')).toBeNull();
  expect(clearObjects.disabled).toBe(true);
  fireEvent.click(mapMode);
  drawing.padCircles = [];
  drawing.labels = [];
  const sides = within(screen.getByRole('radiogroup', { name: 'Centroid side' }));
  expect(sides.getByRole('radio', { name: 'Both sides', checked: true })).toBeTruthy();
  const bottom = sides.getByRole('radio', {
    name: 'Bottom',
    description: 'Bottom',
    checked: false,
  });
  expect(bottom.hasAttribute('title')).toBe(false);
  fireEvent.click(bottom);
  expect(sides.getByRole('radio', { name: 'Bottom', checked: true })).toBe(bottom);
  expect(sides.getAllByRole('radio', { checked: true })).toEqual([bottom]);
  expect(drawing.padCircles).toHaveLength(0);
  expect(drawing.labels.map(({ text }) => text)).toContain('R2');
  expect(drawing.labels.map(({ text }) => text)).not.toContain('R1');
  const bottomBrowser = within(screen.getByRole('group', { name: 'Designator browser' }));
  const bottomRadiusToggle = bottomBrowser.getByRole('checkbox', { name: 'Show radius' });
  fireEvent.click(bottomBrowser.getByRole('button', { name: 'R2' }));
  expect(drawing.padCircles).toHaveLength(1);
  expect(drawing.padCircles[0]?.x).toBeCloseTo(point(-3, 5).clientX);
  drawing.padCircles = [];
  fireEvent.click(bottomRadiusToggle);
  expect(drawing.padCircles).toHaveLength(0);
  fireEvent.click(bottomBrowser.getByRole('button', { name: 'Select overlapping pads' }));
  expect(canvas().dataset.selectedCount).toBe('1');
  expect(drawing.padCircles).toHaveLength(0);
  fireEvent.click(bottomRadiusToggle);
  expect(drawing.padCircles).toHaveLength(1);
  drawing.padCircles = [];
  fireEvent.click(bottomBrowser.getByRole('button', { name: 'Clear designator selection' }));
  expect(drawing.padCircles).toHaveLength(0);
  expect(canvas().dataset.selectedCount).toBe('1');
  view.rerender(createElement(Viewer, { ...props, centroidSets: [{ ...moved, visible: false }] }));
  expect(bottomBrowser.getByRole('textbox', { name: 'Filter designators' })).toHaveProperty(
    'disabled',
    true,
  );
  fireEvent.click(bottomBrowser.getByRole('button', { name: 'Clear object selection' }));
  expect(canvas().dataset.selectedCount).toBe('0');
});

it('locates one or more designators and optionally fits their combined positions', () => {
  const set: CentroidSet = {
    id: 'assembly',
    name: 'assembly.csv',
    visible: true,
    points: [
      { designator: 'R1', position: { x: 12, y: 8 }, angle: null, fields: [] },
      { designator: 'r1', position: { x: 16, y: 8 }, angle: null, fields: [] },
      { designator: 'R2', position: { x: 32, y: 12 }, angle: null, fields: [] },
    ],
  };
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect() {},
      centroidSets: [set],
    }),
  );
  const browser = within(screen.getByRole('group', { name: 'Designator browser' }));
  const multiMode = browser.getByRole('button', {
    name: 'Select multiple designators',
    pressed: false,
  });
  const autoZoom = browser.getByRole('button', { name: 'Auto-zoom to selection', pressed: false });
  const filter = browser.getByRole<HTMLTextAreaElement>('textbox', { name: 'Filter designators' });
  const first = browser.getByRole('button', { name: 'R1 (1 of 2)' });
  const second = browser.getByRole('button', { name: 'R1 (2 of 2)' });
  fireEvent.click(first);
  fireEvent.click(second);
  expect(first.getAttribute('aria-pressed')).toBe('false');
  expect(second.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByLabelText('Designator selection count').textContent).toBe(
    '1 designator selected',
  );
  fireEvent.click(autoZoom);
  expect(canvas().dataset.centreX).toBe('16');
  const scaleBeforeHover = canvas().dataset.scale;
  drawing.strokes = [];
  fireEvent.pointerOver(first);
  expect(drawing.strokes).toContain('#8ee1bf');
  expect(canvas().dataset.centreX).toBe('16');
  expect(canvas().dataset.scale).toBe(scaleBeforeHover);
  expect(second.getAttribute('aria-pressed')).toBe('true');
  drawing.strokes = [];
  fireEvent.pointerOut(first);
  expect(drawing.strokes).not.toContain('#8ee1bf');
  expect(drawing.strokes).toContain('#ffd166');
  fireEvent.change(filter, { target: { value: '2' } });
  expect(browser.getByRole('button', { name: 'R2', pressed: false })).toBeTruthy();
  fireEvent.change(filter, { target: { value: ' r2 ' } });
  expect(browser.getByRole('button', { name: 'R2', pressed: true })).toBeTruthy();
  expect(canvas().dataset.centreX).toBe('32');
  fireEvent.change(filter, { target: { value: 'r1' } });
  expect(browser.getByRole('button', { name: 'R1 (1 of 2)', pressed: true })).toBeTruthy();
  expect(canvas().dataset.centreX).toBe('12');
  fireEvent.change(filter, { target: { value: '' } });
  fireEvent.click(autoZoom);
  fireEvent.click(multiMode);
  expect(multiMode.getAttribute('aria-pressed')).toBe('true');
  expect(browser.getByRole('checkbox', { name: /^r1$/i, checked: true })).toBeTruthy();
  const clear = browser.getByRole('button', { name: 'Clear designator selection' });
  fireEvent.click(clear);
  const one = browser.getByRole<HTMLInputElement>('checkbox', { name: /^r1$/i });
  const two = browser.getByRole<HTMLInputElement>('checkbox', { name: 'R2' });
  const centre = canvas().dataset.centreX;
  drawing.strokes = [];
  fireEvent.click(one);
  expect(canvas().dataset.centreX).toBe(centre);
  expect(drawing.strokes).toContain('#ffd166');
  fireEvent.click(autoZoom);
  expect(canvas().dataset.centreX).toBe('14');
  // The two occurrences span only 4 mm, so the 20 mm context limits the zoom.
  expect(Number(canvas().dataset.scale)).toBeCloseTo(550 / 20);
  drawing.strokes = [];
  fireEvent.pointerOver(two);
  expect(drawing.strokes).toContain('#8ee1bf');
  expect(canvas().dataset.centreX).toBe('14');
  expect(two.checked).toBe(false);
  fireEvent.pointerOut(two);
  fireEvent.click(two);
  expect(one.checked && two.checked).toBe(true);
  expect(canvas().dataset.centreX).toBe('22');
  expect(canvas().dataset.centreY).toBe('10');
  // The selected points span 20 × 4 mm. Width limits the fit of this viewport.
  expect(Number(canvas().dataset.scale)).toBeCloseTo((850 - 48) / 20 / 2);
  fireEvent.change(filter, { target: { value: 'R2' } });
  expect(browser.queryByRole('checkbox', { name: /^r1$/i })).toBeNull();
  expect(screen.getByLabelText('Designator selection count').textContent).toBe(
    '2 designators selected',
  );
  expect(canvas().dataset.selectedCount).toBe('0');
  const clearFilter = browser.getByRole<HTMLButtonElement>('button', {
    name: 'Clear designator filter',
  });
  fireEvent.click(clearFilter);
  expect(filter.value).toBe('');
  expect(document.activeElement).toBe(filter);
  expect(clearFilter.disabled).toBe(true);
  expect(browser.getByRole('checkbox', { name: /^r1$/i, checked: true })).toBeTruthy();
  fireEvent.click(browser.getByRole('checkbox', { name: /^r1$/i }));
  expect(canvas().dataset.centreX).toBe('32');
  expect(canvas().dataset.centreY).toBe('12');
  expect(Number(canvas().dataset.scale)).toBeCloseTo(550 / 20);
  fireEvent.click(clear);
  expect(browser.getByRole<HTMLInputElement>('checkbox', { name: 'R2' }).checked).toBe(false);
});

it('selects all filtered designator matches on the current side', () => {
  const top = [{ label: 'Side', value: 'Top' }];
  const bottom = [{ label: 'Side', value: 'Bottom' }];
  const set: CentroidSet = {
    id: 'assembly',
    name: 'assembly.csv',
    visible: true,
    points: [
      { designator: 'R1', position: { x: 12, y: 8 }, angle: null, fields: top },
      { designator: 'R1', position: { x: 16, y: 8 }, angle: null, fields: top },
      { designator: 'R2', position: { x: 32, y: 8 }, angle: null, fields: top },
      { designator: 'R3', position: { x: 80, y: 8 }, angle: null, fields: bottom },
      { designator: 'C1', position: { x: 60, y: 8 }, angle: null, fields: top },
    ],
  };
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect() {},
      centroidSets: [set],
    }),
  );
  fireEvent.click(screen.getByRole('radio', { name: 'Top' }));
  const browser = within(screen.getByRole('group', { name: 'Designator browser' }));
  const filter = browser.getByRole('textbox', { name: 'Filter designators' });
  const selectAll = { name: 'Select all' };
  for (const value of ['', ' , ', 'C99', 'C1']) {
    fireEvent.change(filter, { target: { value } });
    expect(browser.queryByRole('button', selectAll)).toBeNull();
  }

  fireEvent.click(browser.getByRole('button', { name: 'Auto-zoom to selection' }));
  fireEvent.change(filter, { target: { value: 'r' } });
  const button = browser.getByRole('button', { ...selectAll, description: 'Select all' });
  expect(button.hasAttribute('title')).toBe(false);
  expect(filter.nextElementSibling).toContain(button);
  fireEvent.click(button);
  expect(screen.getByLabelText('Designator selection count').textContent).toBe(
    '3 designators selected',
  );
  expect(canvas().dataset.centreX).toBe('22');
  fireEvent.change(filter, { target: { value: '' } });
  expect(browser.getByRole('button', { name: 'C1', pressed: false })).toBeTruthy();
  expect(browser.queryByRole('button', selectAll)).toBeNull();

  fireEvent.click(browser.getByRole('button', { name: 'Select multiple designators' }));
  fireEvent.change(filter, { target: { value: 'R1' } });
  fireEvent.click(browser.getByRole('button', selectAll));
  expect(browser.getByRole('checkbox', { name: 'R1', checked: true })).toBeTruthy();
  expect(screen.getByLabelText('Designator selection count').textContent).toBe(
    '1 designator selected',
  );
  expect(canvas().dataset.centreX).toBe('14');
});

it('maps batch filter matches and retains the previous view if any designator is missing', () => {
  const set: CentroidSet = {
    id: 'assembly',
    name: 'assembly.csv',
    visible: true,
    points: [
      { designator: 'R1', position: { x: 12, y: 8 }, angle: null, fields: [] },
      { designator: 'R2', position: { x: 32, y: 12 }, angle: null, fields: [] },
      { designator: 'R3', position: { x: 20, y: 5 }, angle: null, fields: [] },
    ],
  };
  const onExportCentroidMap =
    vi.fn<NonNullable<Parameters<typeof Viewer>[0]['onExportCentroidMap']>>();
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect() {},
      centroidSets: [set],
      onExportCentroidMap,
      applicationMenus: [{ label: 'Export', actions: [{ label: 'Export visible SVG', run() {} }] }],
    }),
  );
  const browser = within(screen.getByRole('group', { name: 'Designator browser' }));
  const filter = browser.getByRole('textbox', { name: 'Filter designators' });
  const openExport = () => fireEvent.click(screen.getByRole('button', { name: 'Export menu' }));
  openExport();
  expect(screen.queryByRole('menuitem', { name: 'Export map SVG' })).toBeNull();
  expect(screen.queryByRole('menuitem', { name: 'Export map PDF' })).toBeNull();
  openExport();
  fireEvent.click(browser.getByRole('button', { name: 'Auto-zoom to selection' }));
  fireEvent.change(filter, { target: { value: 'r1, R2' } });
  expect(screen.getByLabelText('Designator selection count').textContent).toBe(
    '2 designators selected',
  );
  expect(canvas().dataset.centreX).toBe('22');
  fireEvent.change(filter, { target: { value: 'R3, R99' } });
  expect(browser.getByText('Designators not found: R99')).toBeTruthy();
  expect(screen.getByLabelText('Designator selection count').textContent).toBe(
    '2 designators selected',
  );
  expect(canvas().dataset.centreX).toBe('22');

  drawing.labels = [];
  fireEvent.click(screen.getByRole('button', { name: 'Map mode', pressed: false }));
  expect(screen.getByRole('button', { name: 'Map mode', pressed: true })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Fit map' })).toBeTruthy();
  expect(drawing.labels.map(({ text }) => text)).toEqual(expect.arrayContaining(['R1', 'R2']));
  expect(drawing.labels.map(({ text }) => text)).not.toContain('R3');
  const fitted = canvas().dataset.scale;
  fireEvent.change(filter, { target: { value: 'R2 R3' } });
  expect(screen.getByLabelText('Designator selection count').textContent).toBe(
    '2 designators selected',
  );
  expect(canvas().dataset.scale).toBe(fitted);
  expect(screen.queryByRole('button', { name: 'Export map SVG' })).toBeNull();
  for (const format of ['svg', 'pdf'] as const) {
    openExport();
    fireEvent.click(screen.getByRole('menuitem', { name: `Export map ${format.toUpperCase()}` }));
    expect(onExportCentroidMap).toHaveBeenLastCalledWith(
      format,
      set.points.slice(1),
      'assembly.csv',
      'both',
      'straight',
    );
  }
});

it('keeps selected map paths and labels fixed during hover and flash', () => {
  vi.useFakeTimers();
  try {
    const set: CentroidSet = {
      id: 'assembly',
      name: 'assembly.csv',
      visible: true,
      points: [
        { designator: 'R1', position: { x: 12, y: 8 }, angle: null, fields: [] },
        { designator: 'R2', position: { x: 32, y: 12 }, angle: null, fields: [] },
        { designator: 'R3', position: { x: 20, y: 5 }, angle: null, fields: [] },
      ],
    };
    render(createElement(Viewer, { board: board(), onInspect() {}, centroidSets: [set] }));
    const browser = within(screen.getByRole('group', { name: 'Designator browser' }));
    fireEvent.click(browser.getByRole('button', { name: 'Auto-zoom to selection' }));
    fireEvent.click(browser.getByRole('button', { name: 'Select multiple designators' }));
    fireEvent.click(browser.getByRole('checkbox', { name: 'R1' }));
    fireEvent.click(browser.getByRole('checkbox', { name: 'R2' }));
    const mapMode = screen.getByRole('button', { name: 'Map mode' });
    fireEvent.click(mapMode);
    fireEvent.wheel(canvas(), { deltaY: -20, clientX: 425, clientY: 275 });
    // A dock resize changes the artwork viewport while the map overlay is mounted.
    act(() => {
      viewport.width = 690;
      viewport.notify?.();
    });
    const overlay = canvas().parentElement?.querySelector('div[aria-hidden="true"] > canvas');
    expect(overlay).toBeInstanceOf(HTMLCanvasElement);
    expect(overlay).toHaveProperty('width', canvas().width);
    expect(overlay).toHaveProperty('height', canvas().height);
    act(() => vi.advanceTimersByTime(650));
    const { artworkPaints, mapPaths, mapLabels } = drawing;
    const scale = canvas().dataset.scale;
    expect(mapLabels.map(({ text }) => text)).toEqual(['R2', 'R1']);
    expect(mapPaths).toHaveLength(4);

    const selected = browser.getByRole('checkbox', { name: 'R2' });
    fireEvent.pointerOver(selected);
    expect(drawing.mapPaths).toEqual([
      ...mapPaths.slice(0, 2).map((path) => ({ ...path, colour: '#8ee1bf' })),
      ...mapPaths.slice(2),
    ]);
    expect(drawing.mapLabels).toEqual([{ ...mapLabels[0], colour: '#8ee1bf' }, mapLabels[1]]);
    fireEvent.pointerOut(selected);
    expect(drawing.mapPaths).toEqual(mapPaths);
    expect(drawing.mapLabels).toEqual(mapLabels);

    const unselected = browser.getByRole('checkbox', { name: 'R3' });
    fireEvent.pointerOver(unselected);
    expect(drawing.mapPaths.slice(0, 4)).toEqual(mapPaths);
    expect(drawing.mapLabels).toEqual([...mapLabels, expect.objectContaining({ text: 'R3' })]);
    fireEvent.pointerOut(unselected);
    expect(drawing.mapPaths).toEqual(mapPaths);
    expect(drawing.mapLabels).toEqual(mapLabels);

    fireEvent.click(browser.getByRole('button', { name: 'Flash selected' }));
    expect(drawing.mapPaths).toEqual(mapPaths.map((path) => ({ ...path, colour: '#fff5bc' })));
    expect(drawing.mapLabels).toEqual(mapLabels.map((label) => ({ ...label, colour: '#fff5bc' })));
    act(() => vi.advanceTimersByTime(650));
    expect(drawing.mapPaths).toEqual(mapPaths);
    expect(drawing.mapLabels).toEqual(mapLabels);
    expect(canvas().dataset.scale).toBe(scale);
    expect(drawing.artworkPaints).toBe(artworkPaints);

    // The arrow tip and the ordinary locator ring must share the same screen position.
    const tips = [mapPaths[1]?.vertices[0], mapPaths[3]?.vertices[0]];
    fireEvent.click(mapMode);
    expect(drawing.locatorCentres).toHaveLength(2);
    expect(drawing.locatorCentres).toEqual(expect.arrayContaining(tips));
  } finally {
    vi.useRealTimers();
  }
});

describe('selection and matching viewer flows', () => {
  it('scopes marquee picks to selected layers or all visible layers without merging coincident items', () => {
    const original = board();
    const active = original.layers[0] as BoardLayer<GeometryDocument>;
    // Coincident copies share item IDs but are separate physical layer selections.
    const layers = [
      active,
      { ...active, id: 'grouped' },
      { ...active, id: 'ungrouped' },
      { ...active, id: 'hidden', visible: false },
      { ...active, id: 'transparent', opacity: 0 },
    ];
    const props = {
      board: { ...original, layers },
      activeLayerId: active.id,
      selectedLayerIds: [active.id, 'grouped', 'hidden', 'transparent'],
      onInspect: () => {},
      preferences: {
        ...defaultPreferences,
        navigation: { ...defaultNavigation, profile: 'fusion360' as const },
      },
    };
    const view = render(createElement(Viewer, props));
    contextAction('Select');
    const scope = screen.getByLabelText('Select mode') as HTMLSelectElement;
    const count = screen.getByLabelText('Selection count');
    expect(scope.value).toBe('visible');
    fireEvent.change(scope, { target: { value: 'selected' } });
    marquee();
    expect(count.textContent).toBe('6 objects selected');
    fireEvent.change(scope, { target: { value: 'visible' } });
    marquee(true);
    expect(count.textContent).toBe('9 objects selected');
    expect(screen.getByLabelText('Active layer selection count').textContent).toContain(
      '3 on active layer',
    );
    marquee(true, { ctrlKey: true });
    expect(count.textContent).toBe('0 objects selected');
    marquee();
    fireEvent.change(scope, { target: { value: 'selected' } });
    expect(count.textContent).toBe('6 objects selected');
    view.rerender(
      createElement(Viewer, {
        ...props,
        board: {
          ...props.board,
          layers: layers.map((layer) =>
            layer.id === 'grouped' ? { ...layer, visible: false } : layer,
          ),
        },
      }),
    );
    expect(count.textContent).toBe('3 objects selected');
    view.rerender(createElement(Viewer, props));
    expect(count.textContent).toBe('3 objects selected');
    marquee();
    fireEvent.keyDown(canvas(), { key: 'Escape' });
    expect(count.textContent).toBe('0 objects selected');
  });

  it('can marquee visible artwork while the active layer is hidden', () => {
    const original = board();
    const layer = original.layers[0] as BoardLayer<GeometryDocument>;
    render(
      createElement(Viewer, {
        board: {
          ...original,
          layers: [
            { ...layer, visible: false },
            { ...layer, id: 'visible' },
          ],
        },
        activeLayerId: layer.id,
        onInspect: () => {},
      }),
    );
    contextAction('Select');
    fireEvent.change(screen.getByLabelText('Select mode'), {
      target: { value: 'selected' },
    });
    marquee();
    expect(canvas().dataset.selectedCount).toBe('0');
    fireEvent.change(screen.getByLabelText('Select mode'), {
      target: { value: 'visible' },
    });
    marquee();
    expect(canvas().dataset.selectedCount).toBe('3');
  });

  it('picks the topmost eligible material for clicks, context clicks and keyboard selection', () => {
    const original = board();
    const active = original.layers[0] as BoardLayer<GeometryDocument>;
    const onPlace = vi.fn();
    render(
      createElement(Viewer, {
        board: {
          ...original,
          layers: [
            active,
            { ...active, id: 'upper' },
            { ...active, id: 'hidden', visible: false },
            { ...active, id: 'transparent', opacity: 0 },
          ],
        },
        activeLayerId: active.id,
        selectedLayerIds: [active.id],
        onInspect: () => {},
        editing: { disabled: false, onAction: vi.fn(), onPlace },
        preferences: {
          ...defaultPreferences,
          navigation: { ...defaultNavigation, profile: 'fusion360' as const },
        },
      }),
    );
    contextAction('Select');
    contextAction('Fit all');
    const count = screen.getByLabelText('Selection count');
    click(-3.5, 5);
    expect(count.textContent).toBe('1 object selected');
    expect(screen.getByLabelText('Active layer selection count').textContent).toContain(
      '0 on active layer',
    );
    click(1, 5, { shiftKey: true });
    expect(count.textContent).toBe('2 objects selected');
    click(-3.5, 5, { ctrlKey: true });
    expect(count.textContent).toBe('1 object selected');
    fireEvent.contextMenu(canvas(), point(-3.5, 5));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy to new layer' }));
    expect(onPlace).toHaveBeenLastCalledWith('copyToNew', [
      expect.objectContaining({ layerId: 'upper' }),
    ]);

    fireEvent.change(screen.getByLabelText('Select mode'), { target: { value: 'selected' } });
    expect(count.textContent).toBe('0 objects selected');
    fireEvent.pointerMove(canvas(), point(-3.5, 5));
    fireEvent.keyDown(canvas(), { key: 'Enter' });
    expect(count.textContent).toBe('1 object selected');
    // With every pick on the active layer the compact readout exposes the breakdown via its tooltip.
    expect(count.getAttribute('aria-description')).toContain('1 on active layer');
  });

  it('recolours selected material and draws contrast/corner marks even on a pink layer', () => {
    const original = board();
    render(
      createElement(Viewer, {
        board: {
          ...original,
          layers: original.layers.map((layer) => ({ ...layer, colour: '#ff4fd8' })),
        },
        activeLayerId: 'paste',
        onInspect: () => {},
      }),
    );
    fireEvent.click(screen.getByLabelText('Select item-0'));
    expect(drawing.fills.at(-1)).toBe('#ff4fd8');
    expect(drawing.strokes).toContain('#101518');
    expect(drawing.strokes).toContain('#ffffff');
    expect(
      screen.getByRole('list', { name: 'Highlight legend' }).querySelectorAll('svg'),
    ).toHaveLength(4);
    expect(canvas().dataset.selectedCount).toBe('1');
    expect(original.layers[0]?.geometry?.holes).toBeGreaterThan(0);
  });

  it('keeps selection brackets and the status count visible over a stencil preview', async () => {
    render(
      createElement(Viewer, {
        board: board(),
        activeLayerId: 'paste',
        onInspect: () => {},
        editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn() },
      }),
    );
    contextAction('Select');
    click(1, 5);
    const count = screen.getByLabelText('Selection count');
    expect(count.textContent).toBe('1 object selected');
    fireEvent.click(screen.getByRole('tab', { name: 'Stencil' }));
    fireEvent.click(screen.getByRole('button', { name: 'Preview aperture modification' }));
    const changes = await screen.findByRole('button', { name: 'Changes' });

    drawing.fills = [];
    drawing.strokes = [];
    fireEvent.click(changes);
    // The overlay keeps its removed/inserted colours and only the selection brackets are painted above it.
    expect(drawing.fills).toEqual(expect.arrayContaining(['#ff9b9b', '#8ee1bf']));
    expect(drawing.fills).not.toContain('#ff4fd8');
    expect(drawing.strokes).toContain('#101518');
    expect(drawing.strokes).toContain('#ffffff');
    expect(count.textContent).toBe('1 object selected');

    drawing.fills = [];
    drawing.strokes = [];
    fireEvent.click(screen.getByRole('button', { name: 'Show aperture result' }));
    expect(drawing.fills).toContain('#8ab6ed');
    expect(drawing.fills).not.toContain('#ff4fd8');
    expect(drawing.strokes).toContain('#101518');
    expect(count.textContent).toBe('1 object selected');
  });

  it('finds matching single apertures through the enabled search control', async () => {
    render(createElement(Viewer, { board: board(), activeLayerId: 'paste', onInspect: () => {} }));
    fireEvent.click(screen.getByLabelText('Select item-0'));
    expect(
      (screen.getByRole('button', { name: 'Find matches' }) as HTMLButtonElement).disabled,
    ).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Find matches' }));
    await waitFor(() => expect(canvas().dataset.matchCount).toBe('7'));
    expect(screen.getByRole('row', { name: 'Match 1' })).toBeTruthy();
  });
  it('reports pair choices in the selection status and removes them when selection clears', async () => {
    render(createElement(Viewer, { board: board(), activeLayerId: 'paste', onInspect: () => {} }));
    const status = within(screen.getByRole('group', { name: 'Selection status' }));
    fireEvent.click(screen.getByRole('button', { name: /^Items \(/ }));
    fireEvent.click(screen.getByRole('row', { name: 'Item 1' }));
    fireEvent.click(screen.getByRole('row', { name: 'Item 2' }), { shiftKey: true });
    expect(status.getByLabelText('Selection count').textContent).toBe('2 objects selected');
    fireEvent.click(screen.getByRole('button', { name: 'Find matches' }));
    const pairs = await status.findByLabelText('Pair selection status');
    expect(pairs.textContent).toMatch(/^1 pair selected/);
    fireEvent.click(screen.getByRole('button', { name: 'Clear pair choices' }));
    expect(pairs.textContent).toMatch(/^0 pairs selected/);
    fireEvent.keyDown(canvas(), { key: 'd', ctrlKey: true });
    expect(status.queryByLabelText('Pair selection status')).toBeNull();
  });
  it('opens canvas actions by right click and keyboard without changing camera or selection', () => {
    render(createElement(Viewer, { board: board(), activeLayerId: 'paste', onInspect: () => {} }));
    expect(screen.queryByRole('toolbar', { name: 'Viewer tools' })).toBeNull();
    const before = [canvas().dataset.scale, canvas().dataset.centreX, canvas().dataset.centreY];
    fireEvent.pointerDown(canvas(), { button: 2, clientX: 400, clientY: 200 });
    const event = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 400,
      clientY: 200,
    });
    fireEvent(canvas(), event);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Fit all' }));
    fireEvent.keyDown(screen.getByRole('menu', { name: 'Canvas actions' }), { key: 'End' });
    expect(document.activeElement).toBe(
      screen.getByRole('menuitemcheckbox', { name: 'Crosshair' }),
    );
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(canvas());
    fireEvent.keyDown(canvas(), { key: 'F10', shiftKey: true });
    expect(screen.getByRole('menu', { name: 'Canvas actions' })).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
    expect([canvas().dataset.scale, canvas().dataset.centreX, canvas().dataset.centreY]).toEqual(
      before,
    );
    expect(canvas().dataset.selectedCount).toBe('0');
  });
  it('draws adaptive D-code highlights and refreshes them when layer colours change', () => {
    const initial = board();
    const layer = initial.layers[0];
    if (!layer) throw new Error('Missing layer');
    const source = readFileSync('tests/fixtures/selection/f045.gbr', 'utf8');
    const populated = { ...initial, layers: [{ ...layer, parseResult: parseGerber(source) }] };
    const props = { board: populated, activeLayerId: 'paste', onInspect: () => {} };
    const view = render(createElement(Viewer, props));
    fireEvent.change(screen.getByLabelText('Command:'), { target: { value: 'DCODES' } });
    fireEvent.submit(screen.getByLabelText('Command:').closest('form') as HTMLFormElement);
    drawing.strokes = [];
    fireEvent.click(screen.getByRole('button', { name: 'D10' }));
    // Leaving the active layer remounts the panel but preserves inspection of the same owner.
    view.rerender(createElement(Viewer, { ...props, activeLayerId: null }));
    view.rerender(createElement(Viewer, props));
    expect(
      screen.getByRole('button', { name: 'D10' }).closest('tr')?.getAttribute('aria-selected'),
    ).toBe('true');
    const accent = dcodeHighlightColour([layer.colour]);
    expect(drawing.strokes).toContain('#101518');
    expect(drawing.strokes).toContain(accent);
    drawing.strokes = [];
    view.rerender(
      createElement(Viewer, {
        ...props,
        board: {
          ...populated,
          layers: [{ ...layer, parseResult: parseGerber(source), colour: accent }],
        },
      }),
    );
    expect(drawing.strokes).toContain(dcodeHighlightColour([accent]));
    drawing.strokes = [];
    fireEvent.click(screen.getByRole('button', { name: 'Clear highlight' }));
    expect(drawing.strokes).not.toContain(dcodeHighlightColour([accent]));
  });
  it('highlights related source D-codes without starting geometry matching or moving the camera', () => {
    render(createElement(Viewer, { board: board(), activeLayerId: 'paste', onInspect: () => {} }));
    contextAction('Fit all');
    contextAction('Inspect');
    expect(document.activeElement).toBe(canvas());
    const scale = canvas().dataset.scale;
    click(1, 5);
    fireEvent.click(screen.getByRole('button', { name: 'Same D-code' }));
    expect(screen.getByLabelText('Related source operands').textContent).toContain(
      'Related D-code (8)',
    );
    expect(canvas().dataset.scale).toBe(scale);
    expect(canvas().dataset.matchCount).toBe('0');
    fireEvent.click(screen.getByRole('button', { name: 'Clear inspection' }));
    expect(screen.queryByLabelText('Related source operands')).toBeNull();
  });
  it('pins labelled measurements in screen space through tool changes and invalidates removed geometry', () => {
    const initial = board();
    const view = render(
      createElement(Viewer, { board: initial, activeLayerId: 'paste', onInspect: () => {} }),
    );
    contextAction('Fit all');
    contextAction('Measure');
    fireEvent.change(screen.getByLabelText('Measurement method'), { target: { value: 'centre' } });
    click(-3, 5);
    click(1, 5);
    fireEvent.click(screen.getByRole('button', { name: 'Pin measurement' }));
    fireEvent.change(screen.getByLabelText('Label for measurement 1'), {
      target: { value: 'Pad pitch' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Clear measurement' }));
    contextAction('Pan');
    expect(drawing.labels.at(-1)).toEqual({ text: 'Pad pitch', transform: [1, 0, 0, 1, 0, 0] });
    contextAction('Measure');
    expect(screen.getByLabelText('Pinned measurements').textContent).toContain('4.000000 mm');
    view.rerender(
      createElement(Viewer, {
        board: { ...initial, layers: [] },
        activeLayerId: null,
        onInspect: () => {},
      }),
    );
    expect(screen.getByLabelText('Pinned measurements').textContent).toContain('(0)');
  });
  it('measures the independently specified 2.8 mm F045 pad gap and draws closest endpoints', async () => {
    render(createElement(Viewer, { board: board(), activeLayerId: 'paste', onInspect: () => {} }));
    contextAction('Fit all');
    contextAction('Measure');
    fireEvent.change(screen.getByLabelText('Measurement method'), {
      target: { value: 'clearance' },
    });
    click(-3, 5);
    click(1, 5);
    await waitFor(() =>
      expect(screen.getByLabelText('Measured distance').textContent).toContain('2.800 mm'),
    );
    expect(screen.getByLabelText('Measurement controls').textContent).toContain('Separated');
    fireEvent.click(screen.getByRole('button', { name: 'Clear measurement' }));
    expect(screen.getByLabelText('Measured distance').textContent).toBe('No measurement');
  });
  it('measures snapped and centre distances without altering selection or camera', () => {
    render(createElement(Viewer, { board: board(), activeLayerId: 'paste', onInspect: () => {} }));
    contextAction('Fit all');
    contextAction('Measure');
    fireEvent.change(screen.getByLabelText('Measurement method'), { target: { value: 'centre' } });
    const scale = canvas().dataset.scale;
    click(-3, 5);
    click(1, 5);
    expect(screen.getByLabelText('Measured distance').textContent).toContain('4.000 mm');
    expect(screen.getByLabelText('Measurement controls').textContent).toContain('0.000°');
    expect(canvas().dataset.scale).toBe(scale);
    expect(canvas().dataset.selectedCount).toBe('0');
    fireEvent.change(screen.getByLabelText('Measurement method'), { target: { value: 'point' } });
    click(-3.01, 5.01);
    click(1.01, 5.01);
    expect(screen.getByLabelText('Measured distance').textContent).toContain('4.000 mm');
    expect(screen.getByLabelText('Measurement controls').textContent).toContain('Geometric Center');
    click(-3.01, 5.01);
    click(11.01, 9.01, { shiftKey: true });
    // The F045 centres are separated by (14, 4) mm. The exact centre snap takes priority.
    expect(screen.getByLabelText('Measured distance').textContent).toContain('14.560 mm');
  });
  it('pins item inspection, cycles source operands and clears removed-layer details without moving camera', () => {
    const initial = board(),
      onInspect = vi.fn();
    const view = render(
      createElement(Viewer, { board: initial, activeLayerId: 'paste', onInspect }),
    );
    contextAction('Fit all');
    contextAction('Inspect');
    const before = [canvas().dataset.scale, canvas().dataset.centreX, canvas().dataset.centreY];
    click(1, 5);
    expect(screen.getByLabelText('Item inspector').textContent).toContain('Resolved artwork');
    expect(screen.getByLabelText('Item inspector').textContent).toContain('D11');
    click(1, 5);
    expect(screen.getByLabelText('Item inspector').textContent).toContain('Source operand');
    expect(onInspect).toHaveBeenCalledWith('paste');
    expect([canvas().dataset.scale, canvas().dataset.centreX, canvas().dataset.centreY]).toEqual(
      before,
    );
    view.rerender(
      createElement(Viewer, { board: { ...initial, layers: [] }, activeLayerId: null, onInspect }),
    );
    expect(screen.getByLabelText('Item inspector').textContent).not.toContain('D11');
  });
  it('never refits on import bounds, mode changes or canvas resizing', () => {
    const initial = board(),
      props = { board: initial, activeLayerId: 'paste', onInspect: () => {} };
    const view = render(createElement(Viewer, props));
    const camera = () => [
      canvas().dataset.centreX,
      canvas().dataset.centreY,
      canvas().dataset.scale,
    ];
    expect(camera()).toEqual(['0', '0', '1']);
    contextAction('Fit all');
    contextAction('Zoom in');
    const before = camera();
    for (const mode of ['Select', 'Measure', 'Inspect', 'Pan']) {
      fireEvent.keyDown(canvas(), { key: 'F10', shiftKey: true });
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name: mode }));
      expect(camera()).toEqual(before);
    }
    act(() => {
      viewport.width = 650;
      viewport.height = 450;
      viewport.notify?.();
    });
    expect(camera()).toEqual(before);
    view.rerender(
      createElement(Viewer, {
        ...props,
        board: { ...initial, boundsMm: { min: { x: -100, y: -100 }, max: { x: 100, y: 100 } } },
      }),
    );
    expect(camera()).toEqual(before);
  });
  it('ends middle-button panning when another held mouse button is released last', () => {
    render(createElement(Viewer, { board: board(), activeLayerId: 'paste', onInspect: () => {} }));
    contextAction('Select');
    fireEvent.pointerDown(canvas(), { button: 1, clientX: 200, clientY: 200 });
    fireEvent.pointerMove(canvas(), { buttons: 6, clientX: 260, clientY: 230 });
    fireEvent.pointerUp(canvas(), { button: 2, buttons: 0, clientX: 260, clientY: 230 });
    const centre = canvas().dataset.centreX;
    fireEvent.pointerMove(canvas(), { buttons: 0, clientX: 300, clientY: 250 });
    expect(canvas().dataset.centreX).toBe(centre);
  });
  it.each(['Select', 'Measure', 'Inspect', 'Pan'])(
    'middle-button drag pans in %s without selecting or adding points',
    (mode) => {
      const onInspect = vi.fn();
      render(createElement(Viewer, { board: board(), activeLayerId: 'paste', onInspect }));
      contextAction('Select');
      marquee();
      contextAction(mode);
      const element = canvas(),
        before = Number(element.dataset.centreX),
        scale = Number(element.dataset.scale);
      fireEvent.pointerDown(element, { button: 1, clientX: 200, clientY: 200 });
      fireEvent.pointerMove(element, { buttons: 4, clientX: 260, clientY: 230 });
      fireEvent.pointerUp(element, { button: 1, clientX: 260, clientY: 230 });
      expect(Number(element.dataset.centreX)).toBeCloseTo(before - 60 / scale, 9);
      expect(element.dataset.selectedCount).toBe('3');
      expect(screen.getByLabelText('Measured distance').textContent).toBe('No measurement');
      expect(onInspect).not.toHaveBeenCalled();
    },
  );
  it('supports Fusion marquee directions, Shift/Ctrl and holes, then finds and focuses arbitrary-angle matches', async () => {
    const onAction = vi.fn();
    render(
      createElement(Viewer, {
        board: board(),
        activeLayerId: 'paste',
        onInspect: () => {},
        editing: { disabled: false, onAction },
        preferences: {
          ...defaultPreferences,
          navigation: { ...defaultNavigation, profile: 'fusion360' },
        },
      }),
    );
    contextAction('Select');
    marquee();
    expect((screen.getByLabelText('Matching tolerance (mm)') as HTMLInputElement).value).toBe(
      '0.02',
    );
    fireEvent.change(screen.getByLabelText('Matching tolerance (mm)'), {
      target: { value: '0.010' },
    });
    expect(canvas().dataset.selectedCount).toBe('3');
    click(-3.5, 5);
    expect(canvas().dataset.selectedCount).toBe('1');
    click(1, 5, { shiftKey: true });
    expect(canvas().dataset.selectedCount).toBe('2');
    click(-3.5, 5, { ctrlKey: true });
    expect(canvas().dataset.selectedCount).toBe('1');
    click(-3, 5);
    expect(canvas().dataset.selectedCount).toBe('0');
    marquee(true);
    expect(canvas().dataset.selectedCount).toBe('3');
    fireEvent.click(screen.getByRole('button', { name: 'Find matches' }));
    await waitFor(() => expect(canvas().dataset.matchCount).toBe('6'));
    await waitFor(() => expect(drawing.fills).toContain('#ff735a'));
    const previousScale = Number(canvas().dataset.scale),
      previousCentre = canvas().dataset.centreX;
    const matchRow = screen.getByRole('row', { name: 'Match 1' });
    drawing.fills = [];
    fireEvent.mouseEnter(matchRow);
    expect(drawing.fills).toContain('#67e8f9');
    expect(canvas().dataset.centreX).toBe(previousCentre);
    expect(matchRow.getAttribute('aria-selected')).toBe('false');
    expect(screen.getByLabelText('Matched group selection').textContent).toBe(
      '1 group selected · 1 unique shape',
    );
    drawing.fills = [];
    fireEvent.mouseLeave(matchRow);
    expect(drawing.fills).not.toContain('#67e8f9');
    vi.useFakeTimers();
    try {
      fireEvent.click(matchRow);
      expect(drawing.fills).toContain('#ffffff');
      for (const [delay, colour] of [
        [600, '#ff4fd8'],
        [300, '#ffffff'],
        [600, '#ff4fd8'],
        [300, '#ffffff'],
        [600, '#ff4fd8'],
      ] as const) {
        drawing.fills = [];
        await act(async () => {
          vi.advanceTimersByTime(delay);
        });
        expect(drawing.fills).toContain(colour);
      }
    } finally {
      vi.useRealTimers();
    }
    drawing.fills = [];
    fireEvent.click(matchRow);
    expect(drawing.fills).toContain('#ffffff');
    drawing.fills = [];
    await waitFor(() => expect(drawing.fills).toContain('#ff4fd8'));
    expect(screen.getByRole('row', { name: 'Match 1' }).getAttribute('aria-selected')).toBe('true');
    expect(drawing.fills).toContain('#ff4fd8');
    expect(canvas().dataset.selectedCount).toBe('3');
    expect(Number(canvas().dataset.scale)).toBe(previousScale);
    expect(canvas().dataset.centreX).toBe(previousCentre);
    expect(
      screen.getByRole('group', { name: 'Cursor coordinates' }).getAttribute('aria-description'),
    ).toBe('WCS X 25.000 · Y 5.000 mm');
    expect(screen.getByRole('grid', { name: 'Matches' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Items \(/ }));
    expect(screen.getByRole('grid', { name: 'Items' })).toBeTruthy();
    expect(matchRow.querySelector('button')).toBeNull();
    expect(matchRow.querySelector('td')?.textContent).toBe('1');
    fireEvent.click(screen.getByRole('row', { name: 'Match 2' }), { ctrlKey: true });
    expect(canvas().dataset.selectedCount).toBe('6');
    expect(screen.getByLabelText('Matched group selection').textContent).toBe(
      '2 groups selected · 1 unique shape',
    );
    expect(canvas().dataset.matchCount).toBe('6');
    fireEvent.contextMenu(screen.getByRole('row', { name: 'Match 1' }), {
      clientX: 200,
      clientY: 200,
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy artwork' }));
    expect(onAction.mock.calls[0]?.[0]).toBe('copy');
    expect(onAction.mock.calls[0]?.[3]).toHaveLength(6);
    fireEvent.click(screen.getByRole('row', { name: 'Match 3' }), { shiftKey: true });
    expect(screen.getByRole('row', { name: 'Match 1' }).getAttribute('aria-selected')).toBe(
      'false',
    );
    expect(screen.getByRole('row', { name: 'Match 2' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('row', { name: 'Match 3' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('row', { name: 'Match 5' }), {
      ctrlKey: true,
      shiftKey: true,
    });
    expect(screen.getByRole('row', { name: 'Match 4' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('row', { name: 'Match 2' }), { metaKey: true });
    expect(screen.getByRole('row', { name: 'Match 2' }).getAttribute('aria-selected')).toBe(
      'false',
    );
    fireEvent.change(screen.getByLabelText('Matching tolerance (mm)'), {
      target: { value: '0.02' },
    });
    expect(canvas().dataset.matchCount).toBe('0');
  });
  it('preserves selections on rename and pan/zoom but clears when the layer becomes hidden', () => {
    const initial = board(),
      props = { board: initial, activeLayerId: 'paste', onInspect: () => {} };
    const view = render(createElement(Viewer, props));
    contextAction('Select');
    marquee();
    contextAction('Zoom in');
    expect(canvas().dataset.selectedCount).toBe('3');
    view.rerender(
      createElement(Viewer, {
        ...props,
        board: {
          ...initial,
          layers: initial.layers.map((l) => ({ ...l, displayName: 'Renamed' })),
        },
      }),
    );
    expect(canvas().dataset.selectedCount).toBe('3');
    view.rerender(
      createElement(Viewer, {
        ...props,
        board: { ...initial, layers: initial.layers.map((l) => ({ ...l, visible: false })) },
      }),
    );
    expect(canvas().dataset.selectedCount).toBe('0');
  });
  it('ignores a late search result after selection changes and supports keyboard item selection', async () => {
    delayed.active = true;
    render(createElement(Viewer, { board: board(), activeLayerId: 'paste', onInspect: () => {} }));
    contextAction('Select');
    fireEvent.click(screen.getByLabelText('Select item-0'));
    fireEvent.click(screen.getByLabelText('Select item-2'));
    fireEvent.click(screen.getByLabelText('Select item-3'));
    fireEvent.click(screen.getByRole('button', { name: 'Find matches' }));
    expect(screen.getByRole('button', { name: 'Cancel search' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    delayed.resolve?.({
      status: 'complete',
      matches: [],
      uncertain: 0,
      hypotheses: 1,
      reason: null,
      processingMs: 1,
    });
    await waitFor(() => expect(canvas().dataset.selectedCount).toBe('0'));
    expect(screen.getByLabelText('Pattern search status').textContent).toBe('');
  });
});

it('switches canonical artwork to outlines without changing geometry or camera', () => {
  const document = board();
  const view = render(
    createElement(Viewer, { board: document, activeLayerId: 'paste', onInspect: () => {} }),
  );
  const scale = canvas().dataset.scale;
  drawing.fills = [];
  drawing.strokes = [];
  view.rerender(
    createElement(Viewer, {
      board: {
        ...document,
        layers: document.layers.map((layer) => ({ ...layer, viewMode: 'outlines' as const })),
      },
      activeLayerId: 'paste',
      onInspect: () => {},
    }),
  );
  expect(drawing.fills).not.toContain('#8ab6ed');
  expect(drawing.strokes).toContain('#8ab6ed');
  expect(canvas().dataset.scale).toBe(scale);
});

it('cycles Grid styling and shows units in the adjacent spacing readout', () => {
  render(createElement(Viewer, { board: board(), onInspect: () => {} }));
  const button = screen.getByRole('button', { name: 'Grid', pressed: false });
  const spacing = screen.getByLabelText('Displayed grid spacing');
  expect(button.nextElementSibling).toBe(spacing);
  expect(spacing.textContent).toBe('—');
  fireEvent.click(button);
  expect(screen.getByRole('button', { name: 'Grid', pressed: true })).toBe(button);
  expect(spacing.textContent).toMatch(/ mm$/);
  fireEvent.click(button);
  expect(screen.getByRole('button', { name: 'Grid', pressed: true })).toBe(button);
  expect(spacing.textContent).toMatch(/ in$/);
  fireEvent.click(button);
  expect(screen.getByRole('button', { name: 'Grid', pressed: false })).toBe(button);
  expect(spacing.textContent).toBe('—');
});

// Assert observable camera changes through the real event handlers, rather than just profile metadata.
describe('navigation profile gestures', () => {
  const mount = (profile: NavigationProfileId) =>
    render(
      createElement(Viewer, {
        board: board(),
        activeLayerId: 'paste',
        onInspect: () => {},
        preferences: { ...defaultPreferences, navigation: { ...defaultNavigation, profile } },
      }),
    );
  it.each(['autocad', 'fusion360', 'solidworks', 'altium'] as const)(
    '%s pans with its mapped pointer gesture',
    (profile) => {
      mount(profile);
      const before = Number(canvas().dataset.centreX);
      const button = profile === 'altium' ? 2 : 1,
        ctrlKey = profile === 'solidworks';
      fireEvent.pointerDown(canvas(), { button, ctrlKey, clientX: 200, clientY: 200 });
      fireEvent.pointerMove(canvas(), { button, ctrlKey, clientX: 250, clientY: 200 });
      fireEvent.pointerUp(canvas(), { button, ctrlKey, clientX: 250, clientY: 200 });
      expect(Number(canvas().dataset.centreX)).toBeLessThan(before);
      expect(canvas().dataset.selectedCount).toBe('0');
      if (profile === 'altium') {
        fireEvent.contextMenu(canvas());
        expect(screen.queryByRole('menu')).toBeNull();
        fireEvent.contextMenu(canvas());
        expect(screen.getByRole('menu')).toBeTruthy();
      }
    },
  );
  it('Altium wheel scrolls, Shift scrolls horizontally, Ctrl zooms, and V F fits', () => {
    mount('altium');
    const initial = Number(canvas().dataset.scale);
    fireEvent.wheel(canvas(), { deltaY: 100 });
    expect(Number(canvas().dataset.scale)).toBe(initial);
    expect(Number(canvas().dataset.centreY)).not.toBe(0);
    const x = Number(canvas().dataset.centreX);
    fireEvent.wheel(canvas(), { deltaY: 100, shiftKey: true });
    expect(Number(canvas().dataset.centreX)).not.toBe(x);
    fireEvent.wheel(canvas(), { deltaY: -100, ctrlKey: true, clientX: 200, clientY: 200 });
    expect(Number(canvas().dataset.scale)).toBeGreaterThan(initial);
    fireEvent.keyDown(canvas(), { key: 'v' });
    fireEvent.keyDown(canvas(), { key: 'f' });
    expect(Number(canvas().dataset.scale)).toBeGreaterThan(initial * 2);
  });
  it('SOLIDWORKS Shift-middle zooms, bare middle is not mistaken for orbit/pan', () => {
    mount('solidworks');
    const scale = Number(canvas().dataset.scale),
      x = canvas().dataset.centreX;
    fireEvent.pointerDown(canvas(), { button: 1, clientX: 200, clientY: 200 });
    fireEvent.pointerMove(canvas(), { button: 1, clientX: 250, clientY: 250 });
    fireEvent.pointerUp(canvas(), { button: 1 });
    expect(canvas().dataset.centreX).toBe(x);
    fireEvent.pointerDown(canvas(), { button: 1, shiftKey: true, clientX: 200, clientY: 200 });
    fireEvent.pointerMove(canvas(), { button: 1, shiftKey: true, clientX: 200, clientY: 250 });
    fireEvent.pointerUp(canvas(), { button: 1 });
    expect(Number(canvas().dataset.scale)).toBeLessThan(scale);
  });
  it('double middle fits and profile changes cancel gestures without changing artwork', () => {
    const view = mount('autocad');
    const initial = Number(canvas().dataset.scale);
    for (let i = 0; i < 2; i++) {
      fireEvent.pointerDown(canvas(), { button: 1, clientX: 100, clientY: 100 });
      fireEvent.pointerUp(canvas(), { button: 1, clientX: 100, clientY: 100 });
    }
    expect(Number(canvas().dataset.scale)).toBeGreaterThan(initial);
    fireEvent.pointerDown(canvas(), { button: 1, clientX: 100, clientY: 100 });
    view.rerender(
      createElement(Viewer, {
        board: board(),
        activeLayerId: 'paste',
        onInspect: () => {},
        preferences: {
          ...defaultPreferences,
          navigation: { ...defaultNavigation, profile: 'altium' },
        },
      }),
    );
    const centre = canvas().dataset.centreX;
    fireEvent.pointerMove(canvas(), { button: 1, clientX: 200, clientY: 100 });
    expect(canvas().dataset.centreX).toBe(centre);
  });
});

describe('additional view commands', () => {
  const mount = () =>
    render(createElement(Viewer, { board: board(), activeLayerId: 'paste', onInspect: () => {} }));
  const viewAction = (name: string) => {
    fireEvent.contextMenu(canvas());
    fireEvent.click(screen.getByRole('menuitem', { name }));
  };
  it('Zoom Window changes only camera and Previous restores the exact preceding view', () => {
    mount();
    const before = [canvas().dataset.scale, canvas().dataset.centreX, canvas().dataset.centreY];
    viewAction('Zoom window');
    fireEvent.pointerDown(canvas(), { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(canvas(), { clientX: 300, clientY: 300 });
    fireEvent.pointerUp(canvas(), { button: 0, clientX: 300, clientY: 300 });
    expect(Number(canvas().dataset.scale)).toBeGreaterThan(Number(before[0]));
    expect(canvas().dataset.selectedCount).toBe('0');
    expect(canvas().dataset.zoomTool).toBe('');
    viewAction('Zoom previous');
    expect([canvas().dataset.scale, canvas().dataset.centreX, canvas().dataset.centreY]).toEqual(
      before,
    );
    fireEvent.keyDown(canvas(), { key: ' ' });
    expect(canvas().dataset.zoomTool).toBe('window');
  });
  it('Zoom Realtime preserves the current selection and resumes it after Escape', () => {
    mount();
    fireEvent.click(screen.getByLabelText('Select item-0'));
    const scale = Number(canvas().dataset.scale);
    viewAction('Zoom realtime');
    fireEvent.pointerDown(canvas(), { button: 0, clientX: 200, clientY: 200 });
    fireEvent.pointerMove(canvas(), { clientX: 200, clientY: 150 });
    fireEvent.pointerUp(canvas(), { button: 0 });
    expect(Number(canvas().dataset.scale)).toBeGreaterThan(scale);
    expect(canvas().dataset.selectedCount).toBe('1');
    fireEvent.keyDown(canvas(), { key: 'Escape' });
    expect(canvas().dataset.selectedCount).toBe('1');
    expect(canvas().dataset.zoomTool).toBe('');
    viewAction('Zoom selected');
    expect(canvas().dataset.selectedCount).toBe('1');
  });
  it('ZOOM prompts accept options, relative scale and cancellation without accepting paper-space scale', () => {
    mount();
    const command = screen.getByLabelText('Command:');
    const submit = (value: string) => {
      fireEvent.change(command, { target: { value } });
      fireEvent.submit(command.closest('form') as HTMLFormElement);
    };
    submit('Z');
    expect((command as HTMLInputElement).placeholder).toContain('E / W');
    submit('E');
    const fitted = Number(canvas().dataset.scale);
    submit('ZOOM 2X');
    expect(Number(canvas().dataset.scale)).toBeCloseTo(fitted * 2);
    submit('ZOOM P');
    expect(Number(canvas().dataset.scale)).toBe(fitted);
    submit('ZOOM 2XP');
    expect(Number(canvas().dataset.scale)).toBe(fitted);
    submit('Z');
    fireEvent.keyDown(command, { key: 'Escape' });
    expect((command as HTMLInputElement).placeholder).toContain('Type a command or HELP');
    fireEvent.keyDown(canvas(), { key: 'z' });
    fireEvent.keyDown(canvas(), { key: ' ' });
    expect((command as HTMLInputElement).placeholder).toContain('E / W');
    fireEvent.keyDown(command, { key: ' ', repeat: true });
    expect((command as HTMLInputElement).placeholder).toContain('E / W');
    fireEvent.keyDown(command, { key: 'Escape' });
    fireEvent.keyDown(canvas(), { key: ' ' });
    expect(Number(canvas().dataset.scale)).toBeCloseTo(fitted * 2);
  });
});

it('AutoCAD defaults to additive picking and Shift removes without changing the camera', () => {
  render(createElement(Viewer, { board: board(), activeLayerId: 'paste', onInspect: () => {} }));
  contextAction('Fit all');
  const before = [canvas().dataset.scale, canvas().dataset.centreX, canvas().dataset.centreY];
  click(-3.5, 5);
  click(1, 5);
  expect(canvas().dataset.selectedCount).toBe('2');
  click(-3.5, 5, { shiftKey: true });
  expect(canvas().dataset.selectedCount).toBe('1');
  expect([canvas().dataset.scale, canvas().dataset.centreX, canvas().dataset.centreY]).toEqual(
    before,
  );
});

describe('drafting reference commands', () => {
  it('moves to a new layer in place with the canvas sequence or the command picker', () => {
    const onPlace = vi.fn();
    render(
      createElement(Viewer, {
        board: board(),
        activeLayerId: 'paste',
        onInspect: () => {},
        editing: { disabled: false, onAction: vi.fn(), onPlace },
      }),
    );
    const field = screen.getByLabelText<HTMLInputElement>('Command:');
    const submit = (value: string) => {
      fireEvent.change(field, { target: { value } });
      fireEvent.submit(field.closest('form') as HTMLFormElement);
    };
    fireEvent.click(screen.getByLabelText('Select item-0'));
    const sequence = () => {
      fireEvent.keyDown(canvas(), { key: 'm' });
      fireEvent.keyDown(canvas(), { key: 'n' });
    };
    submit('M');
    sequence();
    expect(onPlace).not.toHaveBeenCalled();
    expect(field.placeholder).toContain('specify base point');
    fireEvent.keyDown(field, { key: 'Escape' });
    sequence();
    expect(onPlace).toHaveBeenLastCalledWith('moveToNew', [
      expect.objectContaining({ layerId: 'paste', ids: ['item-0'] }),
    ]);
    expect(field.placeholder).toContain('Space repeats MOVE');
    fireEvent.click(screen.getByRole('button', { name: 'Edit menu' }));
    expect(screen.getByRole('menuitem', { name: 'Move to new layer' }).textContent).toContain(
      'M N',
    );
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Move to new layer' }), {
      key: 'Escape',
    });
    submit('Move to new layer (MN)');
    expect(onPlace).toHaveBeenCalledTimes(2);
  });

  it('restarts a menu Move with the current selection and a fresh base point', () => {
    const onPlace = vi.fn();
    render(
      createElement(Viewer, {
        board: board(),
        activeLayerId: 'paste',
        onInspect: () => {},
        editing: { disabled: false, onAction: vi.fn(), onPlace },
      }),
    );
    const field = screen.getByLabelText<HTMLInputElement>('Command:');
    const submit = (value: string) => {
      fireEvent.change(field, { target: { value } });
      fireEvent.submit(field.closest('form') as HTMLFormElement);
    };
    fireEvent.click(screen.getByLabelText('Select item-0'));
    fireEvent.contextMenu(canvas());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move with reference' }));
    submit('#0,0');
    submit('@4,0');
    expect(onPlace).toHaveBeenLastCalledWith(
      'move',
      [expect.objectContaining({ ids: ['item-0'] })],
      { x: 4, y: 0 },
    );

    submit('DESELECT');
    fireEvent.keyDown(canvas(), { key: ' ' });
    expect(onPlace).toHaveBeenCalledOnce();
    expect(field.closest('section')?.textContent).toContain('Select objects first.');
    fireEvent.click(screen.getByLabelText('Select item-2'));
    fireEvent.keyDown(canvas(), { key: ' ' });
    expect(field.placeholder).toContain('specify base point');
    expect(onPlace).toHaveBeenCalledOnce();
    submit('#5,3');
    submit('#7,1');
    expect(onPlace).toHaveBeenLastCalledWith(
      'move',
      [expect.objectContaining({ ids: ['item-2'] })],
      { x: 2, y: -2 },
    );
  });

  it('moves/copies from typed UCS vectors, captures clipboard references and cancels pending points', () => {
    const move = vi.fn(),
      copy = vi.fn().mockResolvedValue(undefined),
      base = vi.fn(),
      paste = vi.fn();
    const edit = vi.fn();
    render(
      createElement(Viewer, {
        board: board(),
        activeLayerId: 'paste',
        onInspect: () => {},
        editing: {
          disabled: false,
          canPaste: true,
          onAction: edit,
          onPlace: (kind, ...args) => (kind === 'move' ? move : copy)(kind, ...args),
          onCopyBase: base,
          onPasteAt: paste,
        },
      }),
    );
    fireEvent.click(screen.getByLabelText('Select item-0'));
    const field = screen.getByLabelText<HTMLInputElement>('Command:');
    const submit = (value: string) => {
      fireEvent.change(field, { target: { value } });
      fireEvent.submit(field.closest('form') as HTMLFormElement);
    };
    submit('UCS 10,20');
    submit('UCS Z 90');
    const suggestions = Array.from(field.list?.options ?? [], (option) => option.value);
    expect(suggestions.filter((value) => value.startsWith('Move'))).toEqual([
      'Move with reference (M)',
      'Move to new layer with reference (MOVENEW)',
      'Move to new layer (MN)',
      'Move artwork',
    ]);
    submit('Copy artwork (COPYCLIP)');
    expect(edit).toHaveBeenCalledWith('copy', 'paste', expect.anything(), ['item-0']);
    expect(field.placeholder).toContain('Type a command or HELP');
    submit('Move with reference (M)');
    submit('#0,0');
    submit('@2,3');
    expect(move.mock.calls[0]?.[2]).toEqual({ x: -3, y: 2 });
    submit('COPY');
    submit('#0,0');
    submit('@20,0');
    expect(copy.mock.calls[0]?.[2].y).toBeCloseTo(20, 12);
    submit('COPYBASE');
    submit('#2,3');
    expect(base.mock.calls[0]?.[1]).toEqual({ x: 7, y: 22 });
    submit('PASTECLIP');
    submit('#4,5');
    expect(paste.mock.calls[0]?.[0]).toEqual({ x: 5, y: 24 });
    submit('MOVE');
    fireEvent.keyDown(field, { key: 'Escape' });
    submit('#0,0');
    expect(move).toHaveBeenCalledTimes(1);
    submit('WCS');
    fireEvent.pointerMove(canvas(), point(2, 3));
    expect(screen.getByLabelText('Cursor coordinates').textContent).toContain('WCS');
  });
  it('accepts canvas base/destination picks without changing the selected object', () => {
    const move = vi.fn();
    render(
      createElement(Viewer, {
        board: board(),
        activeLayerId: 'paste',
        onInspect: () => {},
        editing: { disabled: false, onAction: vi.fn(), onPlace: move },
      }),
    );
    fireEvent.click(screen.getByLabelText('Select item-0'));
    const field = screen.getByLabelText('Command:');
    fireEvent.change(field, { target: { value: 'MOVE' } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
    click(100, 100);
    click(110, 120);
    expect(move.mock.calls[0]?.[2].x).toBeCloseTo(10, 10);
    expect(move.mock.calls[0]?.[2].y).toBeCloseTo(20, 10);
    expect(canvas().dataset.selectedCount).toBe('1');
  });
});

it('collects M2P and FROM reference points and releases a one-shot override after placement', () => {
  const move = vi.fn();
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: () => {},
      editing: { disabled: false, onAction: vi.fn(), onPlace: move },
    }),
  );
  fireEvent.click(screen.getByLabelText('Select item-0'));
  const field = screen.getByLabelText('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  submit('MOVE');
  submit('M2P');
  submit('#0,0');
  expect(move).not.toHaveBeenCalled();
  submit('#4,4');
  submit('FROM');
  submit('#10,10');
  submit('@2,3');
  expect(move.mock.calls[0]?.[2]).toEqual({ x: 10, y: 11 });
  submit('MOVE');
  submit('END');
  expect((field as HTMLInputElement).placeholder).toContain('Endpoint');
  submit('#0,0');
  expect((field as HTMLInputElement).placeholder).toContain('destination');
  fireEvent.contextMenu(canvas(), { shiftKey: true, clientX: 400, clientY: 200 });
  expect(screen.getByRole('menu', { name: 'Object Snap Override' })).toBeTruthy();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Midpoint' }));
  expect((field as HTMLInputElement).placeholder).toContain('Midpoint');
  expect(canvas().dataset.selectedCount).toBe('1');
});
it('keeps an unmatched override pending instead of accepting a free canvas point', () => {
  const move = vi.fn();
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: () => {},
      editing: { disabled: false, onAction: vi.fn(), onPlace: move },
    }),
  );
  fireEvent.click(screen.getByLabelText('Select item-0'));
  const field = screen.getByLabelText('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  submit('MOVE');
  submit('END');
  click(100, 100);
  expect(move).not.toHaveBeenCalled();
  expect((field as HTMLInputElement).placeholder).toContain('Endpoint');
  expect(screen.getByLabelText('Measured distance').textContent).toContain('No Endpoint');
  submit('NONE');
  submit('#0,0');
  submit('@2,3');
  expect(move.mock.calls[0]?.[2]).toEqual({ x: 2, y: 3 });
});

it('lets an origin pick own left clicks while the previous tool is Pan', () => {
  render(createElement(Viewer, { board: board(), activeLayerId: 'paste', onInspect: () => {} }));
  const field = screen.getByLabelText('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  submit('PAN');
  submit('UCS');
  click(100, 100);
  fireEvent.pointerMove(canvas(), point(100, 100));
  expect(screen.getByLabelText('Cursor coordinates').textContent).toContain('UCS');
  expect(screen.getByLabelText('Cursor coordinates').getAttribute('aria-description')).toBe(
    'UCS X 0.000 · Y 0.000 mm',
  );
});

it('suppresses running snaps for one NONE point and resets keyboard context-menu mode', () => {
  const move = vi.fn();
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: () => {},
      editing: { disabled: false, onAction: vi.fn(), onPlace: move },
    }),
  );
  fireEvent.click(screen.getByLabelText('Select item-0'));
  const field = screen.getByLabelText('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  submit('MOVE');
  submit('NONE');
  click(-2.98, 5.01);
  submit('#10,10');
  expect(move.mock.calls[0]?.[2].x).toBeCloseTo(12.98, 10);
  expect(move.mock.calls[0]?.[2].y).toBeCloseTo(4.99, 10);
  submit('MOVE');
  click(-3.01, 5.01);
  submit('#10,10');
  expect(move.mock.calls[1]?.[2]).toEqual({ x: 13, y: 5 });
  submit('MOVE');
  fireEvent.contextMenu(canvas(), { shiftKey: true, clientX: 400, clientY: 200 });
  fireEvent.keyDown(screen.getByRole('menu', { name: 'Object Snap Override' }), { key: 'Escape' });
  fireEvent.keyDown(canvas(), { key: 'F10', shiftKey: true });
  expect(screen.getByRole('menu', { name: 'Canvas actions' })).toBeTruthy();
});

it('lets native text copy take priority over selected artwork', () => {
  const onAction = vi.fn();
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: () => {},
      editing: { disabled: false, onAction },
    }),
  );
  fireEvent.click(screen.getByLabelText('Select item-0'));
  const text = screen.getByLabelText('Cursor coordinates');
  const selection = window.getSelection();
  if (!selection) throw new Error('Expected a document selection');
  // A text drag can leave keyboard focus on the canvas, outside the selection itself.
  canvas().focus();
  selection.selectAllChildren(text);
  try {
    expect(selection.toString()).toContain('WCS');
    expect(fireEvent.keyDown(canvas(), { key: 'c', ctrlKey: true })).toBe(true);
    expect(fireEvent.copy(text)).toBe(true);
    expect(onAction).not.toHaveBeenCalled();
  } finally {
    selection.removeAllRanges();
  }
  expect(fireEvent.keyDown(canvas(), { key: 'c', ctrlKey: true })).toBe(false);
  expect(fireEvent.copy(canvas())).toBe(false);
  expect(onAction).toHaveBeenCalledTimes(2);
  expect(onAction).toHaveBeenCalledWith('copy', 'paste', expect.anything(), ['item-0']);
});

it('uses point options for Copy Base and Paste and refuses misleading INSERT', () => {
  const base = vi.fn(),
    paste = vi.fn(),
    original = vi.fn();
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: () => {},
      editing: {
        disabled: false,
        canPaste: true,
        onAction: vi.fn(),
        onCopyBase: base,
        onPasteAt: paste,
        onPaste: original,
      },
    }),
  );
  fireEvent.click(screen.getByLabelText('Select item-0'));
  fireEvent.keyDown(canvas(), { key: 'c', ctrlKey: true, shiftKey: true });
  const field = screen.getByLabelText<HTMLInputElement>('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  fireEvent.contextMenu(canvas(), { ...point(0, 0), button: 2 });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Mid Between 2 Points (M2P)' }));
  fireEvent.contextMenu(canvas(), { ...point(0.4, 5.35), shiftKey: true });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Endpoint' }));
  click(0.39, 5.34);
  expect(base).not.toHaveBeenCalled();
  expect(field.placeholder).toBe('M2P: specify second point');
  fireEvent.contextMenu(canvas(), { ...point(1.03, 5.01), shiftKey: true });
  fireEvent.click(screen.getByRole('menuitem', { name: 'None' }));
  expect(field.placeholder).toContain('M2P: specify second point');
  click(1.03, 5.01);
  // F045's 1.2 × 0.7 mm rectangle at (1,5) has upper-left corner (0.4,5.35).
  // Average that corner with (1.03,5.01), which would otherwise snap to the centre.
  expect(base.mock.calls[0]?.[1].x).toBeCloseTo(0.715, 10);
  expect(base.mock.calls[0]?.[1].y).toBeCloseTo(5.18, 10);
  expect(screen.queryByRole('button', { name: 'Point options' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Edit menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Paste artwork' }));
  expect(paste).not.toHaveBeenCalled();
  fireEvent.contextMenu(canvas(), { ...point(8, 17), button: 2 });
  fireEvent.click(screen.getByRole('menuitem', { name: 'From' }));
  submit('#8,17');
  expect(paste).not.toHaveBeenCalled();
  submit('@2,3');
  expect(paste).toHaveBeenCalledWith({ x: 10, y: 20 });
  submit('INSERT');
  expect(field.closest('section')?.querySelector('[role="status"]')?.textContent).toContain(
    'INSERT requires',
  );
  submit('PASTEORIG');
  expect(original).toHaveBeenCalledTimes(1);
});

it('cancels a temporary point procedure without replacing the Move base', () => {
  const move = vi.fn();
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: () => {},
      editing: { disabled: false, onAction: vi.fn(), onPlace: move },
    }),
  );
  fireEvent.click(screen.getByLabelText('Select item-0'));
  const field = screen.getByLabelText<HTMLInputElement>('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  submit('MOVE');
  submit('#2,3');
  fireEvent.contextMenu(canvas(), { ...point(0, 0), shiftKey: true });
  fireEvent.click(screen.getByRole('menuitem', { name: 'From' }));
  submit('#40,50');
  fireEvent.keyDown(canvas(), { key: 'Escape' });
  expect(field.placeholder).toContain('MOVE: specify destination');
  submit('@5,7');
  expect(move).toHaveBeenCalledTimes(1);
  expect(move.mock.calls[0]?.[2]).toEqual({ x: 5, y: 7 });
});

it('cycles live snap candidates with Tab and accepts the displayed candidate', () => {
  const move = vi.fn();
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: () => {},
      editing: { disabled: false, onAction: vi.fn(), onPlace: move },
    }),
  );
  fireEvent.click(screen.getByLabelText('Select item-0'));
  const field = screen.getByLabelText('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  submit('MOVE');
  fireEvent.pointerMove(canvas(), point(-3.01, 5.01));
  expect(Number(canvas().dataset.snapCount)).toBeGreaterThan(1);
  fireEvent.keyDown(canvas(), { key: 'Tab' });
  expect(canvas().dataset.snapIndex).toBe('1');
  const chosen = { x: Number(canvas().dataset.snapX), y: Number(canvas().dataset.snapY) };
  fireEvent.keyDown(canvas(), { key: 'Enter' });
  submit('#10,10');
  expect(move.mock.calls[0]?.[2]).toEqual({ x: 10 - chosen.x, y: 10 - chosen.y });
});

it('does not resurrect a repeated COPY prompt after Escape while publication is pending', async () => {
  let resolve: ((value: readonly GeometryDocument[]) => void) | undefined;
  const copy = vi.fn(
    () =>
      new Promise<readonly GeometryDocument[]>((done) => {
        resolve = done;
      }),
  );
  const document = board();
  render(
    createElement(Viewer, {
      board: document,
      activeLayerId: 'paste',
      onInspect: () => {},
      editing: { disabled: false, onAction: vi.fn(), onPlace: copy },
    }),
  );
  fireEvent.click(screen.getByLabelText('Select item-0'));
  const field = screen.getByLabelText('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  submit('COPY');
  submit('#0,0');
  submit('#20,0');
  fireEvent.keyDown(field, { key: 'Escape' });
  const geometry = document.layers[0]?.geometry;
  if (!geometry) throw new Error('Missing geometry');
  await act(async () => {
    resolve?.([geometry]);
  });
  expect((field as HTMLInputElement).placeholder).toContain('Type a command or HELP');
});

it('avoids overlapping Firefox menus and opens Point options after a plain right-click', () => {
  render(createElement(Viewer, { board: board(), activeLayerId: 'paste', onInspect: () => {} }));
  const field = screen.getByLabelText<HTMLInputElement>('Command:');
  fireEvent.contextMenu(canvas(), { shiftKey: true, clientX: 400, clientY: 200 });
  expect(screen.queryByRole('menu', { name: 'Object Snap Override' })).toBeNull();
  fireEvent.change(field, { target: { value: 'UCS' } });
  fireEvent.submit(field.closest('form') as HTMLFormElement);
  const scale = canvas().dataset.scale;
  // Firefox delivers pointer events but forces its own menu without contextmenu for Shift-right-click.
  fireEvent.pointerDown(canvas(), { button: 2, shiftKey: true, clientX: 400, clientY: 200 });
  fireEvent.pointerUp(canvas(), { button: 2, shiftKey: true, clientX: 400, clientY: 200 });
  expect(screen.queryByRole('menu', { name: 'Object Snap Override' })).toBeNull();
  fireEvent.pointerDown(canvas(), { button: 2, clientX: 400, clientY: 200 });
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    button: 2,
    clientX: 400,
    clientY: 200,
  });
  fireEvent(canvas(), event);
  expect(event.defaultPrevented).toBe(true);
  expect(screen.getByRole('menu', { name: 'Object Snap Override' })).toBeTruthy();
  fireEvent.pointerUp(canvas(), { button: 2, clientX: 400, clientY: 200 });
  expect(canvas().dataset.scale).toBe(scale);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Midpoint' }));
  expect(field.placeholder).toContain('Midpoint');
  fireEvent.keyDown(canvas(), { key: 'F10', ctrlKey: true, shiftKey: true });
  expect(screen.getByRole('menu', { name: 'Object Snap Override' })).toBeTruthy();
  fireEvent.keyDown(screen.getByRole('menu', { name: 'Object Snap Override' }), { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'Snaps menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Object Snap Override' }));
  expect(screen.getByRole('menu', { name: 'Object Snap Override' })).toBeTruthy();
});

it('lets an Altium right-click open Point options and a right-drag pan during point picking', () => {
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: () => {},
      preferences: {
        ...defaultPreferences,
        navigation: { ...defaultNavigation, profile: 'altium' },
      },
    }),
  );
  const field = screen.getByLabelText<HTMLInputElement>('Command:');
  fireEvent.change(field, { target: { value: 'UCS' } });
  fireEvent.submit(field.closest('form') as HTMLFormElement);
  const element = canvas();
  const start = { button: 2, clientX: 400, clientY: 200 };
  const before = Number(element.dataset.centreX);
  // Browsers can dispatch the context menu before the right button is released.
  fireEvent.pointerDown(element, start);
  fireEvent.contextMenu(element, start);
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.pointerUp(element, start);
  const menu = screen.getByRole('menu', { name: 'Object Snap Override' });
  expect(Number(element.dataset.centreX)).toBe(before);
  fireEvent.keyDown(menu, { key: 'Escape' });

  fireEvent.pointerDown(element, start);
  fireEvent.contextMenu(element, start);
  fireEvent.pointerMove(element, { ...start, buttons: 2, clientX: 450 });
  fireEvent.pointerUp(element, { ...start, clientX: 450 });
  expect(screen.queryByRole('menu')).toBeNull();
  expect(Number(element.dataset.centreX)).toBeLessThan(before);

  // The next click can also deliver contextmenu after pointerup.
  fireEvent.pointerDown(element, start);
  fireEvent.pointerUp(element, start);
  fireEvent.contextMenu(element, start);
  expect(screen.getByRole('menu', { name: 'Object Snap Override' })).toBeTruthy();
  expect(field.placeholder).toContain('UCS: specify origin');
});

it('opens a selected pad in the stencil inspector and restores its draft after switching layers', () => {
  const initial = board();
  const first = initial.layers[0];
  if (!first) throw new Error('Missing fixture layer');
  const second = { ...first, id: 'second', displayName: 'Second' };
  const ownBoard = { ...initial, layers: [...initial.layers, second] };
  const props = {
    board: ownBoard,
    activeLayerId: 'paste',
    onInspect: vi.fn(),
    editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
  };
  const view = render(createElement(Viewer, props));
  // Both layers have the same artwork, so restrict the pick to the active stencil layer.
  fireEvent.change(screen.getByLabelText('Select mode'), { target: { value: 'selected' } });
  contextAction('Fit all');
  click(1, 5);
  expect(canvas().dataset.selectedCount).toBe('1');
  fireEvent.contextMenu(canvas(), point(1, 5));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Modify stencil' }));
  expect(screen.getByLabelText('Stencil aperture modifications').textContent).toContain(
    '1 selected',
  );
  expect(screen.queryByLabelText('Overlapping source flashes')).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: 'Edge offset' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit drawing…' }));
  fireEvent.change(screen.getByLabelText('Modification offset (world mm)'), {
    target: { value: '-0.2' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));
  view.rerender(createElement(Viewer, { ...props, activeLayerId: 'second' }));
  view.rerender(createElement(Viewer, props));
  fireEvent.click(screen.getByRole('button', { name: 'Edit drawing…' }));
  expect((screen.getByLabelText('Modification offset (world mm)') as HTMLInputElement).value).toBe(
    '-0.2',
  );
});

it('picks an alignment target on the canvas without changing the source selection', () => {
  const document = board(),
    onMove = vi.fn();
  render(
    createElement(Viewer, {
      board: document,
      activeLayerId: 'paste',
      onInspect: vi.fn(),
      editing: { onPlace: onMove, disabled: false, onAction: vi.fn() },
    }),
  );
  contextAction('Fit all');
  fireEvent.click(screen.getByLabelText('Select item-0'));
  const count = canvas().dataset.selectedCount;
  fireEvent.click(screen.getByRole('button', { name: 'Edit menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Move artwork' }));
  fireEvent.click(screen.getByRole('button', { name: 'Pick target' }));
  click(1, 5);
  expect(screen.getByText(/Target: Paste/)).toBeTruthy();
  expect(canvas().dataset.selectedCount).toBe(count);
  fireEvent.click(screen.getByRole('button', { name: 'Align centres' }));
  expect(onMove).toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Pick target' }));
  fireEvent.keyDown(canvas(), { key: 'Escape' });
  expect(screen.queryByRole('button', { name: 'Cancel target pick' })).toBeNull();
});

it('explains disabled matching and array actions beside their controls', () => {
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: vi.fn(),
      editing: { disabled: false, onAction: vi.fn(), onArray: vi.fn() },
    }),
  );
  const find = screen.getByRole('button', { name: 'Find matches' }) as HTMLButtonElement;
  expect(find.disabled).toBe(true);
  expect(
    document.getElementById(find.getAttribute('aria-describedby') ?? '')?.textContent,
  ).toContain('Select one or more');
  fireEvent.click(screen.getByLabelText('Select item-0'));
  fireEvent.change(screen.getByLabelText('Matching tolerance (mm)'), { target: { value: '2' } });
  expect(find.disabled).toBe(true);
  expect(
    document.getElementById(find.getAttribute('aria-describedby') ?? '')?.textContent,
  ).toContain('tolerance');
  fireEvent.click(screen.getByRole('button', { name: 'Rect array' }));
  fireEvent.change(screen.getByLabelText('Array Rows'), { target: { value: '' } });
  const apply = screen.getByRole('button', { name: 'Apply array' }) as HTMLButtonElement;
  expect(apply.disabled).toBe(true);
  expect(
    document.getElementById(apply.getAttribute('aria-describedby') ?? '')?.textContent,
  ).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Array Rows'), { target: { value: '2' } });
  expect(apply.disabled).toBe(false);
});

it('selects matching item rows by pointer and keyboard, with ranges and independent checkbox toggling', () => {
  render(createElement(Viewer, { board: board(), activeLayerId: 'paste', onInspect: vi.fn() }));
  fireEvent.click(screen.getByRole('button', { name: /^Items \(/ }));
  const first = screen.getByRole('row', { name: 'Item 1' });
  fireEvent.focus(first);
  expect(drawing.strokes).toContain('#67e8f9');
  fireEvent.click(first);
  expect(canvas().dataset.selectedCount).toBe('1');
  fireEvent.keyDown(screen.getByRole('row', { name: 'Item 3' }), { key: ' ', shiftKey: true });
  expect(canvas().dataset.selectedCount).toBe('3');
  fireEvent.click(screen.getByLabelText('Select item-0'));
  expect(canvas().dataset.selectedCount).toBe('2');
  fireEvent.keyDown(first, { key: 'Enter', ctrlKey: true });
  expect(canvas().dataset.selectedCount).toBe('3');
});

it('fits the first loaded batch after an empty project, preserves later views and rearms after clearing', () => {
  const loaded = board();
  const empty = { ...loaded, layers: [], boundsMm: null };
  const props = { board: empty, activeLayerId: null, onInspect: vi.fn() };
  const view = render(createElement(Viewer, props));
  const camera = () => [canvas().dataset.centreX, canvas().dataset.centreY, canvas().dataset.scale];
  const before = camera();
  const failed = {
    ...loaded.layers[0],
    id: 'bad',
    geometry: null,
    boundsMm: null,
    state: 'error',
  } as BoardLayer<GeometryDocument>;
  view.rerender(createElement(Viewer, { ...props, board: { ...empty, layers: [failed] } }));
  expect(camera()).toEqual(before);
  view.rerender(createElement(Viewer, { ...props, board: loaded, activeLayerId: 'paste' }));
  expect(Number(canvas().dataset.scale)).toBeGreaterThan(1);
  expect(Number(canvas().dataset.centreX)).toBeCloseTo(
    ((loaded.boundsMm?.min.x ?? 0) + (loaded.boundsMm?.max.x ?? 0)) / 2,
  );
  contextAction('Zoom in');
  const navigated = camera();
  view.rerender(
    createElement(Viewer, {
      ...props,
      board: {
        ...loaded,
        layers: [
          ...loaded.layers,
          { ...loaded.layers[0], id: 'second' } as BoardLayer<GeometryDocument>,
        ],
      },
    }),
  );
  expect(camera()).toEqual(navigated);
  view.rerender(createElement(Viewer, props));
  view.rerender(createElement(Viewer, { ...props, board: loaded }));
  expect(camera()).not.toEqual(navigated);
  expect(camera()).not.toEqual(before);
});
