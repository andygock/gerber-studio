// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { PanelGroup } from '../../apps/web/viewer/PanelGroup';
import {
  type ToolContext,
  toolTabIds,
  unavailableToolTabs,
} from '../../apps/web/viewer/tool-context';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const empty: ToolContext = {
  material: false,
  selected: false,
  canReplace: true,
  replacements: false,
  replacementPending: false,
  inspected: false,
  dCodes: false,
  comparableLayers: 0,
};

function availableToolTabs(context: ToolContext) {
  const unavailable = unavailableToolTabs(context);
  return toolTabIds.filter((id) => !unavailable[id]);
}

// Selection and operation eligibility are independent of the menu commands remaining available.
it('keeps Properties enabled and derives the remaining tabs from available artwork', () => {
  expect(availableToolTabs(empty)).toEqual(['properties']);
  expect(availableToolTabs({ ...empty, material: true })).toEqual(['matching', 'properties']);
  expect(availableToolTabs({ ...empty, selected: true })).toEqual([
    'replacement',
    'inspect',
    'properties',
  ]);
  expect(availableToolTabs({ ...empty, comparableLayers: 2, dCodes: true })).toEqual([
    'comparison',
    'dcodes',
    'properties',
  ]);
  expect(availableToolTabs({ ...empty, replacementPending: true })).toEqual([
    'replacement',
    'properties',
  ]);
});

it('explains why tabs are disabled, falls back and preserves dormant form values', () => {
  vi.useFakeTimers();
  const onActive = vi.fn();
  const tabs = [
    {
      id: 'inspect',
      label: 'Inspect',
      content: createElement('input', { 'aria-label': 'Pitch', defaultValue: '10' }),
    },
    { id: 'matching', label: 'Matching', content: 'Select material' },
  ];
  const props = { label: 'Tools', tabs, active: 'inspect', onActive };
  const view = render(createElement(PanelGroup, props));
  fireEvent.change(screen.getByRole('textbox', { name: 'Pitch' }), { target: { value: '12' } });
  const unavailable = unavailableToolTabs({ ...empty, material: true });
  const reason = 'Select artwork to inspect it.';
  view.rerender(createElement(PanelGroup, { ...props, unavailable }));
  const inspect = screen.getByRole('tab', { name: 'Inspect', description: reason });
  const matching = screen.getByRole('tab', { name: 'Matching', selected: true });
  expect(inspect.getAttribute('aria-disabled')).toBe('true');
  expect(screen.queryByRole('textbox', { name: 'Pitch' })).toBeNull();
  fireEvent.click(inspect);
  fireEvent.pointerOver(inspect);
  act(() => vi.advanceTimersByTime(700));
  expect(screen.getByRole('tooltip').textContent).toContain(reason);
  fireEvent.pointerOut(inspect);
  fireEvent.keyDown(matching, { key: 'Escape' });
  const matches = inspect.matches.bind(inspect);
  vi.spyOn(inspect, 'matches').mockImplementation(
    (selector) => selector === ':focus-visible' || matches(selector),
  );
  fireEvent.keyDown(matching, { key: 'ArrowLeft' });
  expect(document.activeElement).toBe(inspect);
  act(() => vi.advanceTimersByTime(500));
  expect(screen.getByRole('tooltip').textContent).toContain(reason);
  fireEvent.keyDown(inspect, { key: 'Enter' });
  expect(matching.getAttribute('aria-selected')).toBe('true');
  expect(onActive).not.toHaveBeenCalled();
  view.rerender(createElement(PanelGroup, props));
  expect((screen.getByRole('textbox', { name: 'Pitch' }) as HTMLInputElement).value).toBe('12');
  view.rerender(createElement(PanelGroup, { ...props, unavailable: unavailableToolTabs(empty) }));
  expect(screen.getAllByRole('tab')).toHaveLength(2);
  expect(inspect.tabIndex).toBe(0);
  expect(screen.queryByRole('tabpanel')).toBeNull();
});

it('keeps stencil flash review and operation management accessible without material selection', () => {
  expect(availableToolTabs({ ...empty, canStencil: true, material: true })).toContain('stencil');
  expect(availableToolTabs({ ...empty, canStencil: true, replacements: true })).toContain(
    'stencil',
  );
  expect(availableToolTabs({ ...empty, canStencil: true })).not.toContain('stencil');
});
