// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { DrawingToolbar } from '../../apps/web/viewer/DrawingToolbar';

afterEach(cleanup);
it('keeps pictogram buttons named, tooltip-labelled and operable without visible text', () => {
  const start = vi.fn();
  render(
    createElement(DrawingToolbar, {
      disabled: false,
      start,
      width: 1,
      onWidth: vi.fn(),
      polarity: 'dark',
      onPolarity: vi.fn(),
      ortho: false,
      onOrtho: vi.fn(),
      increment: 0,
      onIncrement: vi.fn(),
      onRectArray: vi.fn(),
      onPolarArray: vi.fn(),
    }),
  );
  for (const name of [
    'Line',
    'Polyline',
    'Rectangle',
    'Circle',
    'Polygon',
    'Rect array',
    'Polar array',
    'Ortho',
  ]) {
    const button = screen.getByRole('button', { name });
    expect(button.hasAttribute('title')).toBe(false);
    expect(button.getAttribute('aria-description')).toBeTruthy();
    expect(button.textContent?.trim()).toBe('');
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  }
  fireEvent.click(screen.getByRole('button', { name: 'Line' }));
  expect(start).toHaveBeenCalledWith('line');
});
