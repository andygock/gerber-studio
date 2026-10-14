// @vitest-environment jsdom

// DOM checks exercise command dispatch and history without browser automation.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { CommandLine } from '../../apps/web/viewer/CommandLine';

afterEach(cleanup);
test('aliases, repeat, draft history and unavailable actions', () => {
  const run = vi.fn();
  render(
    createElement(CommandLine, {
      actions: [
        { label: 'Fit all', run },
        { label: 'Cut artwork', run, disabled: true },
      ],
    }),
  );
  const field = screen.getByLabelText('Command:');
  fireEvent.change(field, { target: { value: 'Z' } });
  fireEvent.submit(field.closest('form') as HTMLFormElement);
  fireEvent.submit(field.closest('form') as HTMLFormElement);
  expect(run).toHaveBeenCalledTimes(2);
  fireEvent.change(field, { target: { value: 'draft' } });
  fireEvent.keyDown(field, { key: 'ArrowUp' });
  expect(field).toHaveProperty('value', 'Z');
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  expect(field).toHaveProperty('value', 'draft');
  fireEvent.change(field, { target: { value: 'CUT' } });
  fireEvent.submit(field.closest('form') as HTMLFormElement);
  expect(run).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('status').textContent).toContain('unavailable');
});
