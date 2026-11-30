// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { TipsEnabled, Tooltip } from '../../apps/web/ui/Tooltip';
import { placeTooltip } from '../../apps/web/ui/tooltip-placement';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('opens a dock tooltip on hover and keyboard focus and keeps it inside the viewport', () => {
  vi.useFakeTimers();
  const description = 'Measure the distance between two points.';
  const toolbar = document.createElement('div');
  const toolbarBounds = new DOMRect(window.innerWidth - 240, 100, 240, 56);
  const measureToolbar = vi.spyOn(toolbar, 'getBoundingClientRect').mockReturnValue(toolbarBounds);
  const view = render(
    createElement(Tooltip, {
      heading: 'Measure',
      description,
      placementBoundary: { current: toolbar },
      // biome-ignore lint/correctness/noChildrenProp: React's createElement types require this child in the props argument in this .ts suite.
      children: createElement(
        'button',
        { type: 'button', 'aria-describedby': 'measurement-help' },
        'Measure',
      ),
    }),
  );
  const button = screen.getByRole('button', { name: 'Measure', description });
  const anchor = button.parentElement as HTMLSpanElement;
  // jsdom has no layout. Place the control in the second row near the right edge.
  const bounds = new DOMRect(window.innerWidth - 28, 128, 28, 28);
  vi.spyOn(anchor, 'getClientRects').mockReturnValue({ length: 1 } as DOMRectList);
  const measureAnchor = vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(bounds);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 160, 48),
  );

  fireEvent.pointerOver(button, { clientX: window.innerWidth - 20, clientY: 138 });
  fireEvent.pointerMove(button, { clientX: window.innerWidth - 16, clientY: 145 });
  expect(screen.queryByRole('tooltip')).toBeNull();
  act(() => vi.advanceTimersByTime(699));
  expect(screen.queryByRole('tooltip')).toBeNull();
  act(() => vi.advanceTimersByTime(1));
  const tooltip = screen.getByRole('tooltip');
  expect(tooltip.parentElement).toBe(document.body);
  expect(tooltip.style.getPropertyValue('--tooltip-x')).toBe(`${window.innerWidth - 168}px`);
  expect(tooltip.style.getPropertyValue('--tooltip-y')).toBe('157px');
  expect(tooltip.getAttribute('data-positioned')).toBe('');
  expect(button.getAttribute('aria-describedby')).toBe(`measurement-help ${tooltip.id}`);

  fireEvent.pointerOut(button);
  fireEvent.pointerMove(document.body, { clientX: window.innerWidth - 20, clientY: 170 });
  act(() => vi.advanceTimersByTime(260));
  expect(screen.getByRole('tooltip')).toBe(tooltip);
  fireEvent.pointerMove(document.body, { clientX: 10, clientY: 10 });
  act(() => vi.advanceTimersByTime(260));
  expect(screen.queryByRole('tooltip')).toBeNull();

  const matches = button.matches.bind(button);
  vi.spyOn(button, 'matches').mockImplementation(
    (selector) => selector === ':focus-visible' || matches(selector),
  );
  act(() => button.focus());
  expect(screen.queryByRole('tooltip')).toBeNull();
  act(() => vi.advanceTimersByTime(500));
  const keyboardTip = screen.getByRole('tooltip');
  expect(keyboardTip.textContent).toContain(description);
  expect(keyboardTip.style.getPropertyValue('--tooltip-y')).toBe('44px');

  // Keyboard placement uses the toolbar and flips below it near the viewport edge.
  measureToolbar.mockReturnValue(new DOMRect(toolbarBounds.x, 12, 240, 56));
  measureAnchor.mockReturnValue(new DOMRect(bounds.x, 40, 28, 28));
  fireEvent.resize(window);
  expect(keyboardTip.style.getPropertyValue('--tooltip-y')).toBe('76px');
  fireEvent.keyDown(button, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).toBeNull();
  expect(document.activeElement).toBe(button);
  view.unmount();
});

it('keeps a tooltip for a disabled control inside its modal', () => {
  vi.useFakeTimers();
  const description = 'Source matching requires complete shapes.';
  render(
    createElement(
      'dialog',
      { open: true },
      createElement(Tooltip, {
        asChild: true,
        description,
        // biome-ignore lint/correctness/noChildrenProp: React's createElement types require this child in the props argument.
        children: createElement(
          'button',
          { type: 'button', disabled: true, 'aria-description': 'Previous help' },
          'Save with source',
        ),
      }),
    ),
  );
  const dialog = screen.getByRole('dialog');
  const button = screen.getByRole('button', { name: 'Save with source' });
  expect(button.getAttribute('aria-description')).toBe(description);
  expect(button.parentElement).toBe(dialog);
  fireEvent.pointerOver(button);
  act(() => vi.advanceTimersByTime(700));
  expect(screen.getByRole('tooltip').parentElement).toBe(dialog);
});

it('preserves a focusable table row and its existing focus handler', () => {
  vi.useFakeTimers();
  const onFocus = vi.fn();
  const description = 'Choosing this pair replaces match 2.';
  render(
    createElement(
      'table',
      null,
      createElement(
        'tbody',
        null,
        createElement(Tooltip, {
          asChild: true,
          description,
          // biome-ignore lint/correctness/noChildrenProp: React's createElement types require this child in the props argument.
          children: createElement(
            'tr',
            { tabIndex: 0, onFocus },
            createElement('td', null, 'Match 1'),
          ),
        }),
      ),
    ),
  );
  const row = screen.getByRole('row', { name: 'Match 1' });
  expect(row.getAttribute('aria-description')).toBe(description);
  expect(row.parentElement?.tagName).toBe('TBODY');
  expect(row.parentElement?.childElementCount).toBe(1);
  const matches = row.matches.bind(row);
  vi.spyOn(row, 'matches').mockImplementation(
    (selector) => selector === ':focus-visible' || matches(selector),
  );
  act(() => row.focus());
  act(() => vi.advanceTimersByTime(500));
  expect(onFocus).toHaveBeenCalledOnce();
  expect(screen.getByRole('tooltip').textContent).toBe(description);
  fireEvent.keyDown(row, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).toBeNull();
  expect(document.activeElement).toBe(row);
});

it('places a tooltip beside a tall menu and favours the side clear of the artwork', () => {
  const viewport = new DOMRect(0, 0, 1200, 640);
  const menu = new DOMRect(520, 24, 220, 592);
  const item = new DOMRect(520, 200, 220, 26);
  const artwork = new DOMRect(0, 0, 740, 640);
  expect(placeTooltip(item, menu, { width: 180, height: 48 }, viewport, [artwork])).toEqual({
    x: 748,
    y: 189,
  });
  expect(placeTooltip(item, viewport, { width: 180, height: 48 }, viewport)).toBeNull();
});

it('keeps hover tips beside the pointer inside tall groups and near viewport edges', () => {
  const viewport = new DOMRect(0, 0, 1200, 640);
  const menu = new DOMRect(520, 24, 220, 592);
  const item = new DOMRect(520, 200, 220, 26);
  const artwork = new DOMRect(0, 0, 520, 640);

  // The pointer is far from the group edges, and the row immediately above is occupied.
  const shortItem = new DOMRect(520, 200, 220, 20);
  const above = new DOMRect(520, 160, 220, 32);
  expect(
    placeTooltip(shortItem, menu, { width: 180, height: 48 }, viewport, [above], {
      x: 624,
      y: 210,
    }),
  ).toEqual({ x: 534, y: 222 });
  expect(
    placeTooltip(item, menu, { width: 180, height: 48 }, viewport, [artwork], { x: 732, y: 213 }),
  ).toEqual({ x: 744, y: 189 });

  const edge = new DOMRect(1170, 610, 30, 30);
  expect(
    placeTooltip(edge, edge, { width: 180, height: 48 }, viewport, [], { x: 1197, y: 632 }),
  ).toEqual({ x: 1012, y: 572 });
});

it('cancels pending tips during interaction and dismisses open tips when disabled', () => {
  vi.useFakeTimers();
  const button = createElement('button', { type: 'button', 'aria-describedby': 'help' }, 'Grid');
  const tip = createElement(Tooltip, {
    asChild: true,
    description: 'Change grid units',
    // biome-ignore lint/correctness/noChildrenProp: React's createElement types require this child in the props argument.
    children: button,
  });
  const view = render(createElement(TipsEnabled.Provider, { value: true }, tip));
  const trigger = screen.getByRole('button', { name: 'Grid' });
  fireEvent.pointerOver(trigger);
  fireEvent.pointerDown(trigger);
  act(() => vi.advanceTimersByTime(700));
  expect(screen.queryByRole('tooltip')).toBeNull();

  fireEvent.pointerOut(trigger);
  fireEvent.pointerOver(trigger);
  act(() => vi.advanceTimersByTime(700));
  expect(screen.getByRole('tooltip')).toBeTruthy();
  view.rerender(createElement(TipsEnabled.Provider, { value: false }, tip));
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.pointerOut(trigger);
  fireEvent.pointerOver(trigger);
  act(() => vi.advanceTimersByTime(700));
  expect(screen.queryByRole('tooltip')).toBeNull();
});
