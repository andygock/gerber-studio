// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { PaneBoundary } from '../../apps/web/viewer/PaneBoundary';
import { PanelGroup, PanelSection } from '../../apps/web/viewer/PanelGroup';
import { SplitPanels } from '../../apps/web/viewer/SplitPanels';
import { ToolGlyph } from '../../apps/web/viewer/ToolGlyph';

afterEach(cleanup);

it('keeps list and properties independently visible and resets only properties on selection', () => {
  const update = vi.fn();
  const view = render(
    createElement(SplitPanels, {
      primary: 'Rows',
      secondary: 'Properties',
      primaryLabel: 'List',
      secondaryLabel: 'Properties',
      resetKey: 'a',
      ratio: 0.55,
      onRatio: update,
    }),
  );
  const list = screen.getByRole('region', { name: 'List' });
  const properties = screen.getByRole('region', { name: 'Properties' });
  list.scrollTop = 200;
  properties.scrollTop = 150;
  view.rerender(
    createElement(SplitPanels, {
      primary: 'Rows',
      secondary: 'Properties B',
      primaryLabel: 'List',
      secondaryLabel: 'Properties',
      resetKey: 'b',
      ratio: 0.55,
      onRatio: update,
    }),
  );
  expect(properties.scrollTop).toBe(0);
  expect(list.scrollTop).toBe(200);
  fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize Properties' }), {
    key: 'ArrowUp',
  });
  expect(update).toHaveBeenLastCalledWith(0.5);
});

it('resizes opposite boundaries with captured drags, clamps widths and stops on cancellation', () => {
  // jsdom lacks PointerEvent; MouseEvent supplies the CSS-pixel coordinates used by the grip.
  vi.stubGlobal('PointerEvent', MouseEvent);
  try {
    for (const side of ['left', 'right'] as const) {
      const update = vi.fn();
      const view = render(
        createElement(PaneBoundary, { label: side, edge: side, size: 280, onSize: update }),
      );
      const grip = screen.getByRole('separator', { name: side });
      Object.assign(grip, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn() });
      fireEvent.pointerDown(grip, { button: 0, clientX: 500 });
      fireEvent.pointerMove(grip, { clientX: 560 });
      expect(update).toHaveBeenLastCalledWith(side === 'left' ? 340 : 240);
      fireEvent.pointerMove(grip, { clientX: side === 'left' ? 1000 : 0 });
      expect(update).toHaveBeenLastCalledWith(480);
      fireEvent.pointerCancel(grip);
      update.mockClear();
      fireEvent.pointerMove(grip, { clientX: 520 });
      expect(update).not.toHaveBeenCalled();
      fireEvent.keyDown(grip, { key: 'ArrowRight', shiftKey: true });
      expect(update).toHaveBeenLastCalledWith(side === 'left' ? 320 : 240);
      fireEvent.keyDown(grip, { key: 'End' });
      expect(update).toHaveBeenLastCalledWith(480);
      fireEvent.doubleClick(grip);
      expect(update).toHaveBeenLastCalledWith(280);
      view.unmount();
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

it('preserves inputs through tab switches and collapse, with keyboard focus following the active tab', () => {
  function Dock() {
    const [active, setActive] = useState('a');
    return createElement(PanelGroup, {
      label: 'Tools',
      active,
      onActive: setActive,
      tabs: [
        {
          id: 'a',
          label: 'First',
          content: createElement('input', { 'aria-label': 'Draft', defaultValue: 'initial' }),
        },
        { id: 'b', label: 'Second', content: 'Other controls' },
      ],
    });
  }
  render(createElement(Dock));
  fireEvent.change(screen.getByRole('textbox', { name: 'Draft' }), {
    target: { value: 'retained' },
  });
  fireEvent.keyDown(screen.getByRole('tab', { name: 'First' }), { key: 'ArrowRight' });
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Second' }));
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Collapse Tools' }));
  expect(screen.queryByRole('tabpanel')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'First' }));
  expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('retained');
  expect(screen.getByRole('button', { name: 'Collapse Tools' }).getAttribute('aria-expanded')).toBe(
    'true',
  );
});

it('uses an explicit section button and retains section contents when collapsed', () => {
  render(
    createElement(
      PanelSection,
      { title: 'Geometry' },
      createElement('input', { 'aria-label': 'Value', defaultValue: '42' }),
    ),
  );
  const toggle = screen.getByRole('button', { name: 'Geometry' });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '43' } });
  fireEvent.click(toggle);
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(toggle);
  expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('43');
});

it('marks the active glyph tab and preserves drafts when tool availability changes', () => {
  const onActive = vi.fn();
  const props = {
    label: 'Tool panels',
    active: 'a',
    onActive,
    tabs: [
      {
        id: 'a',
        label: 'Move',
        glyph: createElement(ToolGlyph, { tool: 'properties' }),
        content: createElement('input', { 'aria-label': 'Offset', defaultValue: '2' }),
      },
      {
        id: 'b',
        label: 'Inspect',
        glyph: createElement(ToolGlyph, { tool: 'inspect' }),
        description: 'Inspect artwork details.',
        content: 'Properties',
      },
    ],
  };
  const view = render(createElement(PanelGroup, props));
  fireEvent.change(screen.getByRole('textbox', { name: 'Offset' }), { target: { value: '7' } });
  const move = screen.getByRole('tab', { name: 'Move', selected: true });
  const inspect = screen.getByRole('tab', {
    name: 'Inspect',
    selected: false,
    description: 'Inspect artwork details.',
  });
  fireEvent.click(move);
  expect(onActive).not.toHaveBeenCalled();
  fireEvent.keyDown(move, { key: 'ArrowRight' });
  expect(document.activeElement).toBe(inspect);
  expect(onActive).toHaveBeenLastCalledWith('b');
  view.rerender(createElement(PanelGroup, { ...props, active: 'b' }));
  expect(screen.getByRole('tab', { name: 'Inspect', selected: true })).toBe(inspect);
  expect(screen.getByRole('tabpanel', { name: 'Inspect' }).id).toBe(
    inspect.getAttribute('aria-controls'),
  );
  expect(screen.queryByRole('textbox', { name: 'Offset' })).toBeNull();
  view.rerender(createElement(PanelGroup, props));
  expect((screen.getByRole('textbox', { name: 'Offset' }) as HTMLInputElement).value).toBe('7');
  onActive.mockClear();
  view.rerender(createElement(PanelGroup, { ...props, unavailable: { a: 'Select artwork.' } }));
  expect(screen.getByRole('tab', { name: 'Move', description: 'Select artwork.' })).toBe(move);
  expect(move.getAttribute('aria-disabled')).toBe('true');
  expect(screen.getByRole('tab', { name: 'Inspect', selected: true })).toBe(inspect);
  expect(onActive).not.toHaveBeenCalled();
  fireEvent.click(inspect);
  expect(onActive).toHaveBeenCalledWith('b');
});
