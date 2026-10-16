// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { PanelGroup } from '../../apps/web/viewer/PanelGroup';
import { availableToolTabs, type ToolContext } from '../../apps/web/viewer/tool-context';

afterEach(cleanup);
const empty: ToolContext = {
  material: false,
  selected: false,
  drawing: false,
  selectedDrawing: false,
  canMove: true,
  canArray: true,
  canReplace: true,
  replacements: false,
  replacementPending: false,
  inspected: false,
  measuring: false,
  measurements: false,
  dCodes: false,
  comparableLayers: 0,
};

// Selection and operation eligibility are independent of the menu commands remaining available.
it('exposes only actionable tools and retained editable data', () => {
  expect(availableToolTabs(empty)).toEqual([]);
  expect(availableToolTabs({ ...empty, material: true })).toEqual(['matching', 'stencilChecks']);
  expect(availableToolTabs({ ...empty, selected: true })).toEqual([
    'array',
    'move',
    'replacement',
    'inspect',
  ]);
  expect(availableToolTabs({ ...empty, drawing: true })).toEqual(['drawing']);
  expect(availableToolTabs({ ...empty, drawing: true, selectedDrawing: true })).toEqual([
    'array',
    'drawing',
  ]);
  expect(
    availableToolTabs({ ...empty, comparableLayers: 2, dCodes: true, measurements: true }),
  ).toEqual(['comparison', 'dcodes', 'measure']);
  expect(availableToolTabs({ ...empty, measuring: true, replacementPending: true })).toEqual([
    'replacement',
    'measure',
  ]);
});

it('removes unavailable triggers, falls back and preserves dormant form values', () => {
  const onActive = vi.fn();
  const tabs = [
    {
      id: 'array',
      label: 'Array',
      content: createElement('input', { 'aria-label': 'Pitch', defaultValue: '10' }),
    },
    { id: 'matching', label: 'Matching', content: 'Select material' },
  ];
  const props = { label: 'Tools', tabs, active: 'array', onActive };
  const view = render(createElement(PanelGroup, { ...props, available: ['array', 'matching'] }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Pitch' }), { target: { value: '12' } });
  view.rerender(createElement(PanelGroup, { ...props, available: ['matching'] }));
  expect(screen.queryByRole('tab', { name: 'Array' })).toBeNull();
  expect(screen.getByRole('tab', { name: 'Matching' }).getAttribute('aria-selected')).toBe('true');
  expect(onActive).not.toHaveBeenCalled();
  view.rerender(createElement(PanelGroup, { ...props, available: ['array'] }));
  expect((screen.getByRole('textbox', { name: 'Pitch' }) as HTMLInputElement).value).toBe('12');
  view.rerender(createElement(PanelGroup, { ...props, available: [] }));
  expect(screen.queryByRole('tab')).toBeNull();
});

it('keeps stencil flash review and operation management accessible without material selection', () => {
  expect(availableToolTabs({ ...empty, canStencil: true, material: true })).toContain('stencil');
  expect(availableToolTabs({ ...empty, canStencil: true, replacements: true })).toContain(
    'stencil',
  );
  expect(availableToolTabs({ ...empty, canStencil: true })).not.toContain('stencil');
});
