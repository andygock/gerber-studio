// @vitest-environment jsdom
import { resolveShapes } from '@gerber-studio/geometry';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LibraryPreview } from '../../apps/web/library/LibraryPreview';

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('PointerEvent', MouseEvent);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 640,
    height: 480,
  } as DOMRect);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Expectations are camera algebra in CSS pixels, independent of the production camera helpers.
it('maps fit, zoom and pan back into Y-up mm without changing geometry', () => {
  const geometry = resolveShapes([
    { kind: 'rectangle', centre: { x: 10, y: 20 }, width: 2, height: 4 },
  ]);
  const original = JSON.stringify(geometry);
  const onPoint = vi.fn();
  render(createElement(LibraryPreview, { geometry, anchor: { x: 10, y: 20 }, onPoint }));
  const canvas = screen.getByRole('img', { name: 'Library shape preview' });
  fireEvent.pointerDown(canvas, { button: 0, clientX: 374, clientY: 240 });
  expect(onPoint.mock.lastCall?.[0]).toEqual({ x: 10.5, y: 20 });
  fireEvent.click(screen.getByLabelText('Zoom in library preview'));
  fireEvent.pointerDown(canvas, { button: 0, clientX: 374, clientY: 240 });
  expect(onPoint.mock.lastCall?.[0]).toEqual({ x: 10.4, y: 20 });
  fireEvent.keyDown(canvas, { key: 'ArrowRight' });
  fireEvent.pointerDown(canvas, { button: 0, clientX: 374, clientY: 240 });
  expect(onPoint.mock.lastCall?.[0].x).toBeCloseTo(10 + 86 / 135, 10);
  fireEvent.click(screen.getByRole('button', { name: 'Fit shape and anchor' }));
  fireEvent.pointerDown(canvas, { button: 0, clientX: 320, clientY: 186 });
  expect(onPoint.mock.lastCall?.[0]).toEqual({ x: 10, y: 20.5 });
  expect(JSON.stringify(geometry)).toBe(original);
});
it('snaps anchors to analytic features and refits when switching entries', () => {
  const geometry = resolveShapes([
    { kind: 'rectangle', centre: { x: 10, y: 20 }, width: 2, height: 4 },
  ]);
  const onPoint = vi.fn();
  const view = render(createElement(LibraryPreview, { geometry, anchor: { x: 0, y: 0 }, onPoint }));
  const canvas = screen.getByRole('img');
  fireEvent.pointerDown(canvas, { button: 0, clientX: 322, clientY: 242 });
  expect(onPoint.mock.lastCall?.[0]).toEqual({ x: 10, y: 20 });
  fireEvent.click(screen.getByLabelText('Zoom in library preview'));
  const next = resolveShapes([{ kind: 'circle', centre: { x: -4, y: 3 }, radius: 1 }]);
  view.rerender(
    createElement(LibraryPreview, { geometry: next, anchor: { x: -4, y: 3 }, onPoint }),
  );
  fireEvent.pointerDown(canvas, { button: 0, clientX: 320, clientY: 240 });
  expect(onPoint.mock.lastCall?.[0]).toEqual({ x: -4, y: 3 });
});
