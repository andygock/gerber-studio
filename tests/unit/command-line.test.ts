// @vitest-environment jsdom
// DOM checks exercise command dispatch and history without browser automation.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, test, vi } from 'vitest';
import { CommandLine } from '../../apps/web/viewer/CommandLine';

afterEach(cleanup);
it('repeats the root command rather than coordinates or a temporary snap modifier', () => {
  const onCommand = vi.fn(() => 'Accepted');
  const view = render(createElement(CommandLine, { actions: [], onCommand }));
  const field = screen.getByLabelText('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  submit('MOVE');
  view.rerender(createElement(CommandLine, { actions: [], onCommand, prompt: 'Base point' }));
  submit('END');
  submit('#0,0');
  submit('@20,0');
  submit('');
  expect(onCommand).toHaveBeenLastCalledWith('');
  view.rerender(createElement(CommandLine, { actions: [], onCommand }));
  submit('');
  expect(onCommand).toHaveBeenLastCalledWith('MOVE');
  fireEvent.keyDown(field, { key: ' ' });
  expect(onCommand).toHaveBeenLastCalledWith('MOVE');
});
it('accepts modifier/command tokens and point answers with Space and keeps names editable', () => {
  const onCommand = vi.fn(() => 'Accepted');
  const view = render(createElement(CommandLine, { actions: [], onCommand }));
  const field = screen.getByLabelText('Command:');
  for (const value of ['COPYBASE', 'MID', 'UCS']) {
    fireEvent.change(field, { target: { value } });
    fireEvent.keyDown(field, { key: ' ' });
    expect(onCommand).toHaveBeenLastCalledWith(value);
  }
  view.rerender(createElement(CommandLine, { actions: [], onCommand, prompt: 'Point' }));
  fireEvent.change(field, { target: { value: '@20,0' } });
  fireEvent.keyDown(field, { key: ' ' });
  expect(onCommand).toHaveBeenLastCalledWith('@20,0');
  fireEvent.change(field, { target: { value: 'Show origin' } });
  fireEvent.keyDown(field, { key: ' ' });
  expect(onCommand).toHaveBeenLastCalledWith('@20,0');
});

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
  fireEvent.change(field, { target: { value: 'ZOOM E' } });
  fireEvent.submit(field.closest('form') as HTMLFormElement);
  fireEvent.submit(field.closest('form') as HTMLFormElement);
  expect(run).toHaveBeenCalledTimes(2);
  fireEvent.change(field, { target: { value: 'draft' } });
  fireEvent.keyDown(field, { key: 'ArrowUp' });
  expect(field).toHaveProperty('value', 'ZOOM E');
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  expect(field).toHaveProperty('value', 'draft');
  fireEvent.change(field, { target: { value: 'CUT' } });
  fireEvent.submit(field.closest('form') as HTMLFormElement);
  expect(run).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('status').textContent).toContain('unavailable');
});

it('keeps sequential UCS options out of command repetition', () => {
  const onCommand = vi.fn(() => 'Accepted');
  const view = render(createElement(CommandLine, { actions: [], onCommand }));
  const field = screen.getByLabelText('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  submit('UCS');
  view.rerender(
    createElement(CommandLine, {
      actions: [],
      onCommand,
      prompt: 'UCS: specify origin or Z / World',
    }),
  );
  submit('Z');
  submit('45');
  view.rerender(createElement(CommandLine, { actions: [], onCommand }));
  submit('');
  expect(onCommand).toHaveBeenLastCalledWith('UCS');
});
