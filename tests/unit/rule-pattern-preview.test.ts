// @vitest-environment jsdom
import { resolveShapes } from '@gerber-studio/geometry';
import { drawGeometry, strokeGeometry } from '@gerber-studio/renderer';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LibraryRevision, LibraryRule } from '../../apps/web/library/model';
import { RulePatternPreview } from '../../apps/web/library/RulePatternPreview';

vi.mock('@gerber-studio/renderer', () => ({ drawGeometry: vi.fn(), strokeGeometry: vi.fn() }));

const context = { setTransform: vi.fn(), setLineDash: vi.fn() };
let setOnScreen: (visible: boolean) => void;
const rule: LibraryRule = {
  id: 'rule',
  name: 'Connector',
  notes: '',
  entryId: 'entry',
  revisionId: 'revision',
  source: resolveShapes([{ kind: 'rectangle', centre: { x: 10, y: 20 }, width: 4, height: 2 }]),
  toleranceMm: 0.005,
};
const replacement: LibraryRevision = {
  id: 'revision',
  name: 'Replacement',
  notes: '',
  tags: [],
  created: '2026-11-25T00:00:00Z',
  geometry: resolveShapes([{ kind: 'rectangle', centre: { x: -1, y: -0.5 }, width: 2, height: 1 }]),
  anchor: { x: -2, y: 0 },
};

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        setOnScreen = (isIntersecting) =>
          callback(
            [{ isIntersecting } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          );
      }
      observe() {
        setOnScreen(true);
      }
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe() {
        this.callback(
          [{ contentRect: { width: 320, height: 200 } } as ResizeObserverEntry],
          this as unknown as ResizeObserver,
        );
      }
      disconnect() {}
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('aligns a saved off-centre anchor and preserves the shared scale across visibility changes', () => {
  render(createElement(RulePatternPreview, { rule, replacement }));
  expect(screen.getByText('4 × 2 mm · 1 opening')).toBeTruthy();
  expect(screen.getByText('2 × 1 mm · 1 opening')).toBeTruthy();

  // Independent fit: (320 − 48) / 4 = 68 px/mm. The source centre and replacement
  // anchor both land at (160, 100); the replacement extends to (296, 168).
  const sourceTransform = [68, 0, 0, -68, -520, 1460];
  const replacementTransform = [68, 0, 0, -68, 296, 100];
  expect(context.setTransform.mock.calls).toEqual([replacementTransform, sourceTransform]);
  expect(drawGeometry).toHaveBeenCalledWith(context, replacement.geometry, expect.any(String));
  expect(strokeGeometry).toHaveBeenLastCalledWith(context, rule.source, expect.any(String));
  expect(context.setLineDash).toHaveBeenCalledWith([5 / 68, 4 / 68]);

  const source = screen.getByRole('checkbox', { name: /source pattern/i });
  const target = screen.getByRole('checkbox', { name: /replacement pattern/i });
  vi.clearAllMocks();
  fireEvent.click(source);
  expect(context.setTransform.mock.calls).toEqual([replacementTransform]);
  expect(strokeGeometry).toHaveBeenCalledTimes(1);
  expect(strokeGeometry).toHaveBeenCalledWith(context, replacement.geometry, expect.any(String));

  vi.clearAllMocks();
  fireEvent.click(target);
  expect(strokeGeometry).not.toHaveBeenCalled();
  expect(drawGeometry).not.toHaveBeenCalled();
  expect(screen.getByRole('status').textContent).toBe('Turn on a pattern to view it.');
  fireEvent.click(source);
  expect(context.setTransform.mock.calls).toEqual([sourceTransform]);
  expect(strokeGeometry).toHaveBeenCalledWith(context, rule.source, expect.any(String));
});

it('labels D-code comparisons as saved flash samples and centres their bounds', () => {
  render(
    createElement(RulePatternPreview, {
      rule: { ...rule, dcode: { fingerprint: 'definition' } },
      replacement,
    }),
  );
  expect(screen.getByRole('checkbox', { name: /source flash/i })).toBeTruthy();
  expect(screen.getByText(/review placement and inherited transforms/i)).toBeTruthy();
  // The replacement centre (-1, -0.5) maps to (160, 100) in the centred sample.
  expect(context.setTransform.mock.calls[0]).toEqual([68, 0, 0, -68, 228, 66]);
});

it('releases backing pixels offscreen and restores the chosen view on return', () => {
  render(createElement(RulePatternPreview, { rule, replacement }));
  const canvas = screen.getByRole<HTMLCanvasElement>('img');
  const source = screen.getByRole('checkbox', { name: /source pattern/i });
  fireEvent.click(source);
  expect(canvas.width).toBe(320);
  act(() => setOnScreen(false));
  expect(canvas.width).toBe(1);
  vi.clearAllMocks();
  act(() => setOnScreen(true));
  expect(canvas.width).toBe(320);
  expect(strokeGeometry).toHaveBeenCalledExactlyOnceWith(
    context,
    replacement.geometry,
    expect.any(String),
  );
});
