// @vitest-environment jsdom
import { resolveShapes } from '@gerber-studio/geometry';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { PatternPreview } from '../../apps/web/artwork/PatternPreview';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('fits artwork uniformly and picks the same physical point across dock widths', () => {
  let notifyResize: ResizeObserverCallback | undefined;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: ResizeObserverCallback) {
        notifyResize = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('devicePixelRatio', 1.5);
  vi.stubGlobal('PointerEvent', MouseEvent);
  const setTransform = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    setTransform,
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  const geometry = resolveShapes([
    { kind: 'rectangle', centre: { x: 10, y: 20 }, width: 8, height: 4 },
  ]);
  const onPoint = vi.fn();
  render(createElement(PatternPreview, { geometry, onPoint, anchors: [] }));
  const canvas = screen.getByRole<HTMLCanvasElement>('img', {
    name: 'Replacement pattern preview',
  });
  const rect = vi.spyOn(canvas, 'getBoundingClientRect');
  const left = 40;
  const top = 60;
  const height = 158;

  // With 10 CSS px of padding per edge, 8 × 4 mm is width-limited at 180.5 px
  // (160.5 / 8) and height-limited at 420.5 px (138 / 4). Neither depends on DPR.
  for (const [width, scale] of [
    [180.5, 20.0625],
    [420.5, 34.5],
  ] as const) {
    rect.mockReturnValue({ left, top, width, height } as DOMRect);
    act(() => {
      notifyResize?.(
        [{ contentRect: { width, height } } as ResizeObserverEntry],
        {} as ResizeObserver,
      );
    });
    const [sx, , , sy] = setTransform.mock.lastCall ?? [];
    expect((sx * width) / canvas.width).toBeCloseTo(scale, 10);
    expect((-sy * height) / canvas.height).toBeCloseTo(scale, 10);
    fireEvent.pointerDown(canvas, {
      button: 0,
      clientX: left + width / 2 + scale,
      clientY: top + height / 2 - scale,
    });
    expect(onPoint).toHaveBeenLastCalledWith({ x: 11, y: 21 });
  }
});
