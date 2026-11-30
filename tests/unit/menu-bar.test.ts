// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { MenuBar } from '../../apps/web/viewer/MenuBar.js';
import { defaultNavigation, navigationMenuShortcut } from '../../apps/web/viewer/navigation';

afterEach(cleanup);
it('waits for the application header without mounting a temporary viewer menu', () => {
  const menus = [{ label: 'File', actions: [] }];
  const view = render(createElement(MenuBar, { menus, host: null }));
  expect(view.container.querySelector('nav')).toBeNull();
  const header = document.createElement('header');
  view.rerender(createElement(MenuBar, { menus, host: header }));
  expect(view.container.querySelector('nav')).toBeNull();
  expect(header.querySelector('button')?.textContent).toBe('File');
});

it('updates visible shortcut hints for an open menu without changing command identity', () => {
  const menus = [{ label: 'View', actions: [{ label: 'Fit all', run: vi.fn() }] }];
  const view = render(
    createElement(MenuBar, {
      menus,
      shortcutFor: (label) => navigationMenuShortcut(defaultNavigation, label),
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'View menu' }));
  expect(screen.getByRole('menuitem', { name: 'Fit all' }).textContent).toBe('Fit all (F)');
  view.rerender(
    createElement(MenuBar, {
      menus,
      shortcutFor: (label) =>
        navigationMenuShortcut({ ...defaultNavigation, profile: 'altium' }, label),
    }),
  );
  expect(screen.getByRole('menuitem', { name: 'Fit all' }).textContent).toBe('Fit all (V F)');
  view.rerender(
    createElement(MenuBar, {
      menus,
      shortcutFor: (label) =>
        navigationMenuShortcut({ ...defaultNavigation, bindings: { fit: '' } }, label),
    }),
  );
  expect(screen.getByRole('menuitem', { name: 'Fit all' }).textContent).toBe('Fit all');
});
it('dismisses on outside pointer and Escape, restores focus, and runs an action once', () => {
  const run = vi.fn();
  render(
    createElement(MenuBar, {
      menus: [
        {
          label: 'View',
          actions: [
            { label: 'Fit all', run },
            { label: 'Unavailable', run, disabled: true },
          ],
        },
      ],
    }),
  );
  const trigger = screen.getByRole('button', { name: 'View menu' });
  fireEvent.click(trigger);
  expect(
    (screen.getByRole('menuitem', { name: 'Unavailable' }) as HTMLButtonElement).disabled,
  ).toBe(true);
  act(() => screen.getByRole('menuitem', { name: 'Fit all' }).focus());
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
  expect(document.activeElement).toBe(trigger);
  fireEvent.click(trigger);
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Fit all' }));
  expect(run).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('menu')).toBeNull();
});
it('moves between enabled commands with arrows and Home/End', () => {
  render(
    createElement(MenuBar, {
      menus: [
        {
          label: 'Measure',
          actions: ['A', 'B', 'C'].map((label) => ({
            label,
            run: () => {},
            disabled: label === 'B',
          })),
        },
      ],
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Measure menu' }));
  const menu = screen.getByRole('menu');
  act(() => screen.getByRole('menuitem', { name: 'A' }).focus());
  fireEvent.keyDown(menu, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'C' }));
  fireEvent.keyDown(menu, { key: 'Home' });
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'A' }));
});
it('switches menus with horizontal arrows and pointer hover without leaving two menus open', () => {
  render(
    createElement(MenuBar, {
      menus: ['View', 'Inspect', 'Measure'].map((label) => ({
        label,
        actions: [{ label: `${label} action`, run: () => {} }],
      })),
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'View menu' }));
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowRight' });
  expect(screen.getByRole('menu').getAttribute('aria-label')).toBe('Inspect menu');
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Inspect menu' }));
  fireEvent.pointerEnter(screen.getByRole('button', { name: 'Measure menu' }));
  expect(screen.getAllByRole('menu')).toHaveLength(1);
  expect(screen.getByRole('menu').getAttribute('aria-label')).toBe('Measure menu');
});
