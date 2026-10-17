// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import type { GeometryDocument } from '@gerber-studio/geometry';
import { findPatternMatches, type MatchingResult } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { parseGerber } from '@gerber-studio/gerber-parser';
import type { BoardDocument, BoardLayer } from '@gerber-studio/shared';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { defaultPreferences } from '../../apps/web/preferences/settings';
import { measureClearance } from '../../apps/web/viewer/clearance.js';
import { dcodeHighlightColour } from '../../apps/web/viewer/dcode-highlight';
import { defaultNavigation, type NavigationProfileId } from '../../apps/web/viewer/navigation';
import { Viewer } from '../../apps/web/viewer/Viewer.js';

const delayed = vi.hoisted(() => ({
  active: false,
  resolve: null as null | ((result: MatchingResult & { processingMs: number }) => void),
}));
const drawing = vi.hoisted(() => ({
  fills: [] as string[],
  strokes: [] as string[],
  transform: [] as number[],
  labels: [] as { text: string; transform: number[] }[],
}));
const viewport = vi.hoisted(() => ({
  width: 850,
  height: 550,
  notify: null as null | (() => void),
}));
vi.mock('../../apps/web/viewer/clearance-worker', () => ({
  clearanceInWorker: vi.fn((a, b) => Promise.resolve(measureClearance(a, b))),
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
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      ({
        fillStyle: '',
        clearRect() {},
        setTransform(...values: number[]) {
          drawing.transform = values;
        },
        fillText(text: string) {
          drawing.labels.push({ text, transform: drawing.transform });
        },
        beginPath() {},
        moveTo() {},
        lineTo() {},
        arc() {},
        rect() {},
        stroke(this: CanvasRenderingContext2D) {
          drawing.strokes.push(String(this.strokeStyle));
        },
        closePath() {},
        fill(this: CanvasRenderingContext2D) {
          drawing.fills.push(String(this.fillStyle));
        },
        setLineDash() {},
      }) as unknown as CanvasRenderingContext2D,
  );
});
afterEach(() => {
  cleanup();
  delayed.active = false;
  delayed.resolve = null;
  drawing.fills = [];
  drawing.strokes = [];
  drawing.labels = [];
  viewport.width = 850;
  viewport.height = 550;
  viewport.notify = null;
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

it('edits saved shape dimensions through the Draw dock with immutable owner callbacks', async () => {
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
  fireEvent.change(screen.getByRole('combobox', { name: 'Tool panels' }), {
    target: { value: 'drawing' },
  });
  fireEvent.change(screen.getByLabelText('Shape Radius (mm)'), { target: { value: '2' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Apply dimensions' })));
  expect(onDrawings.mock.calls[0]?.[0]).toBe('paste');
  expect(onDrawings.mock.calls[0]?.[1]).toBe(layer.geometry);
  expect(onDrawings.mock.calls[0]?.[2][0].primitive.radius).toBe(2);
  const messages = errors.mock.calls;
  errors.mockRestore();
  expect(messages.filter((call) => String(call[0]).includes('same key'))).toEqual([]);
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
  fireEvent.keyDown(canvas, { key: 'Tab' });
  expect((screen.getByLabelText('Editable drawing') as HTMLSelectElement).value).toBe('circle-2');
  fireEvent.keyDown(canvas, { key: 'Tab', shiftKey: true });
  expect((screen.getByLabelText('Editable drawing') as HTMLSelectElement).value).toBe('circle-1');
});

it('shows selection tools only while material is selected', () => {
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: vi.fn(),
      editing: { disabled: false, onAction: vi.fn(), onArray: vi.fn(), onMove: vi.fn() },
    }),
  );
  expect(screen.queryByRole('tab', { name: 'Array' })).toBeNull();
  expect(screen.queryByRole('tab', { name: 'Inspect' })).toBeNull();
  expect((screen.getByRole('button', { name: 'Rect array' }) as HTMLButtonElement).disabled).toBe(
    true,
  );
  fireEvent.click(screen.getByLabelText('Select item-0'));
  expect(screen.getByRole('option', { name: 'Array' })).toBeTruthy();
  expect(screen.getByRole('option', { name: 'Inspect' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
  expect(screen.queryByRole('tab', { name: 'Array' })).toBeNull();
  expect(screen.queryByRole('tab', { name: 'Inspect' })).toBeNull();
});

it('opens rectangular array settings from the toolbar and routes selected material through its owner', async () => {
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
  fireEvent.click(screen.getByRole('button', { name: 'Rect array' }));
  fireEvent.change(screen.getByLabelText('Array Rows'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Array Columns'), { target: { value: '3' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Apply array' })));
  expect(onArray.mock.calls[0]?.[0]).toBe('paste');
  expect(onArray.mock.calls[0]?.[2]).toEqual(['item-0']);
  expect(onArray.mock.calls[0]?.[3]).toMatchObject({ kind: 'rectangular', rows: 2, columns: 3 });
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
  expect((field as HTMLInputElement).placeholder).not.toContain('LINE');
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
function marquee(reverse = false) {
  contextAction('Fit all');
  const a = point(reverse ? 2 : -4, reverse ? 10 : 4),
    b = point(reverse ? -4 : 2, reverse ? 4 : 10);
  fireEvent.pointerDown(canvas(), a);
  fireEvent.pointerMove(canvas(), b);
  fireEvent.pointerUp(canvas(), b);
}
describe('selection and matching viewer flows', () => {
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
      contextAction(mode);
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
    expect(screen.getByRole('group', { name: 'Cursor coordinates' }).getAttribute('title')).toBe(
      'WCS X 25.000 · Y 5.000 mm',
    );
    expect(screen.getByRole('grid', { name: 'Matches' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Items \(/ }));
    expect(screen.getByRole('grid', { name: 'Items' })).toBeTruthy();
    expect(matchRow.querySelector('button')).toBeNull();
    expect(matchRow.querySelector('td')?.textContent).toBe('1');
    fireEvent.click(screen.getByRole('row', { name: 'Match 2' }), { ctrlKey: true });
    expect(canvas().dataset.selectedCount).toBe('6');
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

it('cycles the Grid button through off, millimetres and decimal inches', () => {
  render(createElement(Viewer, { board: board(), onInspect: () => {} }));
  const button = screen.getByRole('button', { name: 'Toggle grid' });
  expect(button.textContent).toBe('Grid off');
  fireEvent.click(button);
  expect(button.textContent).toBe('Grid mm');
  fireEvent.click(button);
  expect(button.textContent).toBe('Grid in');
  expect(screen.getByLabelText('Displayed grid spacing').textContent).toContain('in');
  fireEvent.click(button);
  expect(button.textContent).toBe('Grid off');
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
    expect((command as HTMLInputElement).placeholder).toBe('Type a command or HELP');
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
  it('moves/copies from typed UCS vectors, captures clipboard references and cancels pending points', () => {
    const move = vi.fn(),
      copy = vi.fn(),
      base = vi.fn(),
      paste = vi.fn();
    render(
      createElement(Viewer, {
        board: board(),
        activeLayerId: 'paste',
        onInspect: () => {},
        editing: {
          disabled: false,
          canPaste: true,
          onAction: vi.fn(),
          onMove: move,
          onCopyAt: copy,
          onCopyBase: base,
          onPasteAt: paste,
        },
      }),
    );
    fireEvent.click(screen.getByLabelText('Select item-0'));
    const field = screen.getByLabelText('Command:');
    const submit = (value: string) => {
      fireEvent.change(field, { target: { value } });
      fireEvent.submit(field.closest('form') as HTMLFormElement);
    };
    submit('UCS 10,20');
    submit('UCS Z 90');
    submit('MOVE');
    submit('#0,0');
    submit('@2,3');
    expect(move.mock.calls[0]?.[3]).toEqual({ x: -3, y: 2 });
    submit('COPY');
    submit('#0,0');
    submit('@20,0');
    expect(copy.mock.calls[0]?.[3].y).toBeCloseTo(20, 12);
    submit('COPYBASE');
    submit('#2,3');
    expect(base.mock.calls[0]?.[3]).toEqual({ x: 7, y: 22 });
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
        editing: { disabled: false, onAction: vi.fn(), onMove: move },
      }),
    );
    fireEvent.click(screen.getByLabelText('Select item-0'));
    const field = screen.getByLabelText('Command:');
    fireEvent.change(field, { target: { value: 'MOVE' } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
    click(100, 100);
    click(110, 120);
    expect(move.mock.calls[0]?.[3].x).toBeCloseTo(10, 10);
    expect(move.mock.calls[0]?.[3].y).toBeCloseTo(20, 10);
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
      editing: { disabled: false, onAction: vi.fn(), onMove: move },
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
  expect(move.mock.calls[0]?.[3]).toEqual({ x: 10, y: 11 });
  submit('MOVE');
  submit('END');
  expect((field as HTMLInputElement).placeholder).toContain('Endpoint');
  submit('#0,0');
  expect((field as HTMLInputElement).placeholder).toContain('destination');
  fireEvent.keyDown(field, { key: 'Escape' });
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
      editing: { disabled: false, onAction: vi.fn(), onMove: move },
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
  expect(move.mock.calls[0]?.[3]).toEqual({ x: 2, y: 3 });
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
  expect(screen.getByLabelText('Cursor coordinates').getAttribute('title')).toBe(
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
      editing: { disabled: false, onAction: vi.fn(), onMove: move },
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
  expect(move.mock.calls[0]?.[3].x).toBeCloseTo(12.98, 10);
  expect(move.mock.calls[0]?.[3].y).toBeCloseTo(4.99, 10);
  submit('MOVE');
  click(-3.01, 5.01);
  submit('#10,10');
  expect(move.mock.calls[1]?.[3]).toEqual({ x: 13, y: 5 });
  fireEvent.contextMenu(canvas(), { shiftKey: true, clientX: 400, clientY: 200 });
  fireEvent.keyDown(screen.getByRole('menu', { name: 'Object Snap Override' }), { key: 'Escape' });
  fireEvent.keyDown(canvas(), { key: 'F10', shiftKey: true });
  expect(screen.getByRole('menu', { name: 'Canvas actions' })).toBeTruthy();
});

it('routes Ctrl+Shift+C and menu Paste through reference prompts and refuses misleading INSERT', () => {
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
  const field = screen.getByLabelText('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  submit('#2,3');
  expect(base.mock.calls[0]?.[3]).toEqual({ x: 2, y: 3 });
  fireEvent.click(screen.getByRole('button', { name: 'Edit menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Paste artwork' }));
  expect(paste).not.toHaveBeenCalled();
  submit('#10,20');
  expect(paste).toHaveBeenCalledWith({ x: 10, y: 20 });
  submit('INSERT');
  expect(field.closest('section')?.querySelector('[role="status"]')?.textContent).toContain(
    'INSERT requires',
  );
  submit('PASTEORIG');
  expect(original).toHaveBeenCalledTimes(1);
});

it('cycles live snap candidates with Tab and accepts the displayed candidate', () => {
  const move = vi.fn();
  render(
    createElement(Viewer, {
      board: board(),
      activeLayerId: 'paste',
      onInspect: () => {},
      editing: { disabled: false, onAction: vi.fn(), onMove: move },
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
  expect(move.mock.calls[0]?.[3]).toEqual({ x: 10 - chosen.x, y: 10 - chosen.y });
});

it('does not resurrect a repeated COPY prompt after Escape while publication is pending', async () => {
  let resolve: ((value: GeometryDocument) => void) | undefined;
  const copy = vi.fn(
    () =>
      new Promise<GeometryDocument>((done) => {
        resolve = done;
      }),
  );
  const document = board();
  render(
    createElement(Viewer, {
      board: document,
      activeLayerId: 'paste',
      onInspect: () => {},
      editing: { disabled: false, onAction: vi.fn(), onCopyAt: copy },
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
    resolve?.(geometry);
  });
  expect((field as HTMLInputElement).placeholder).toBe('Type a command or HELP');
});

it('avoids overlapping Firefox menus and provides cancellable Alt-right-click snap access', () => {
  render(createElement(Viewer, { board: board(), activeLayerId: 'paste', onInspect: () => {} }));
  const scale = canvas().dataset.scale;
  // Firefox delivers pointer events but forces its own menu without contextmenu for Shift-right-click.
  fireEvent.pointerDown(canvas(), { button: 2, shiftKey: true, clientX: 400, clientY: 200 });
  fireEvent.pointerUp(canvas(), { button: 2, shiftKey: true, clientX: 400, clientY: 200 });
  expect(screen.queryByRole('menu', { name: 'Object Snap Override' })).toBeNull();
  fireEvent.pointerDown(canvas(), { button: 2, altKey: true, clientX: 400, clientY: 200 });
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    altKey: true,
    clientX: 400,
    clientY: 200,
  });
  fireEvent(canvas(), event);
  expect(event.defaultPrevented).toBe(true);
  expect(screen.getByRole('menu', { name: 'Object Snap Override' })).toBeTruthy();
  fireEvent.pointerUp(canvas(), { button: 2, altKey: true, clientX: 400, clientY: 200 });
  expect(canvas().dataset.scale).toBe(scale);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Midpoint' }));
  expect((screen.getByLabelText('Command:') as HTMLInputElement).placeholder).toContain('Midpoint');
  fireEvent.keyDown(canvas(), { key: 'F10', ctrlKey: true, shiftKey: true });
  expect(screen.getByRole('menu', { name: 'Object Snap Override' })).toBeTruthy();
  fireEvent.keyDown(screen.getByRole('menu', { name: 'Object Snap Override' }), { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'Snaps menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Object Snap Override' }));
  expect(screen.getByRole('menu', { name: 'Object Snap Override' })).toBeTruthy();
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
  contextAction('Fit all');
  click(1, 5);
  expect(canvas().dataset.selectedCount).toBe('1');
  fireEvent.contextMenu(canvas(), point(1, 5));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Modify stencil' }));
  expect(screen.getByLabelText('Stencil aperture modifications').textContent).toContain(
    '1 / 1 targets',
  );
  expect(screen.queryByLabelText('Overlapping source flashes')).toBeNull();
  fireEvent.change(screen.getByLabelText('Modification offset (world mm)'), {
    target: { value: '-0.2' },
  });
  view.rerender(createElement(Viewer, { ...props, activeLayerId: 'second' }));
  view.rerender(createElement(Viewer, props));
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
      editing: { onMove, disabled: false, onAction: vi.fn() },
    }),
  );
  contextAction('Fit all');
  fireEvent.click(screen.getByLabelText('Select item-0'));
  const count = canvas().dataset.selectedCount;
  fireEvent.change(screen.getByRole('combobox', { name: 'Tool panels' }), {
    target: { value: 'move' },
  });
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
