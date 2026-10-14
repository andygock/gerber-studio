// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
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
