// @vitest-environment jsdom
// DOM checks exercise command dispatch and history without browser automation.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, createRef } from 'react';
import { afterEach, expect, it, test, vi } from 'vitest';
import { TipsEnabled } from '../../apps/web/ui/Tooltip';
import { CommandLine, type CommandLineHandle } from '../../apps/web/viewer/CommandLine';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it('repeats the root command rather than coordinates or a temporary snap modifier', () => {
  const handleRef = createRef<CommandLineHandle>();
  const onCommand = vi.fn((command: string) => {
    if (command === 'MOVE') handleRef.current?.remember(command);
    return 'Accepted';
  });
  const props = { actions: [], onCommand, handleRef };
  const view = render(createElement(CommandLine, props));
  const field = screen.getByLabelText('Command:');
  expect(field).not.toHaveProperty('placeholder', expect.stringContaining('Space repeats'));
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  submit('MOVE');
  expect(field).toHaveProperty('placeholder', expect.stringContaining('Space repeats MOVE'));
  view.rerender(createElement(CommandLine, { ...props, prompt: 'Base point' }));
  submit('END');
  submit('#0,0');
  submit('@20,0');
  submit('');
  expect(onCommand).toHaveBeenLastCalledWith('');
  view.rerender(createElement(CommandLine, props));
  submit('');
  expect(onCommand).toHaveBeenLastCalledWith('MOVE');
  fireEvent.keyDown(field, { key: ' ' });
  expect(onCommand).toHaveBeenLastCalledWith('MOVE');
});
it('accepts modifier/command tokens and point answers with Space and keeps names editable', () => {
  const onCommand = vi.fn(() => 'Accepted');
  const view = render(createElement(CommandLine, { actions: [], onCommand }));
  const field = screen.getByLabelText('Command:');
  for (const value of ['COPYBASE', 'COPYNEW', 'MOVENEW', 'MID', 'UCS']) {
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

test('repeats relative zoom and skips help, unknown commands and unavailable actions', () => {
  const run = vi.fn();
  const onZoomScale = vi.fn();
  render(
    createElement(CommandLine, {
      actions: [{ label: 'Cut artwork', run, disabled: true }],
      onZoomScale,
    }),
  );
  const field = screen.getByLabelText('Command:');
  fireEvent.change(field, { target: { value: 'ZOOM 2X' } });
  fireEvent.submit(field.closest('form') as HTMLFormElement);
  fireEvent.submit(field.closest('form') as HTMLFormElement);
  expect(field).toHaveProperty('placeholder', expect.stringContaining('Space repeats Zoom 2X'));
  expect(onZoomScale.mock.calls).toEqual([[2], [2]]);
  fireEvent.change(field, { target: { value: 'draft' } });
  fireEvent.keyDown(field, { key: 'ArrowUp' });
  expect(field).toHaveProperty('value', 'ZOOM 2X');
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  expect(field).toHaveProperty('value', 'draft');
  fireEvent.change(field, { target: { value: 'CUT' } });
  fireEvent.submit(field.closest('form') as HTMLFormElement);
  expect(run).not.toHaveBeenCalled();
  expect(screen.getByRole('status').textContent).toContain('unavailable');
  for (const value of ['HELP', 'UNKNOWN', 'ZOOM 2XP']) {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  }
  fireEvent.keyDown(field, { key: ' ', repeat: true });
  expect(onZoomScale).toHaveBeenCalledTimes(2);
  fireEvent.keyDown(field, { key: ' ' });
  expect(onZoomScale.mock.calls).toEqual([[2], [2], [2]]);
});

it('shows command tokens in suggestions and submits the selected command', () => {
  const fit = vi.fn();
  const grid = vi.fn();
  const cut = vi.fn();
  render(
    createElement(CommandLine, {
      actions: [
        { label: 'Fit all', run: fit },
        { label: 'Grid', run: grid },
        { label: 'Cut artwork', run: cut, disabled: true },
      ],
    }),
  );
  const field = screen.getByLabelText<HTMLInputElement>('Command:');
  const options = Array.from(field.list?.options ?? [], (option) => option.value);
  expect(options).toEqual(['Fit all (Z E)', 'Grid', 'Cut artwork (CUT)']);
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  submit('Fit all (Z E)');
  expect(screen.getByRole('status').textContent).toContain('Command: Z E');
  expect(fit).toHaveBeenCalledOnce();
  submit('Grid');
  expect(grid).toHaveBeenCalledOnce();
  submit('Cut artwork (CUT)');
  expect(cut).not.toHaveBeenCalled();
  expect(screen.getByRole('status').textContent).toContain('unavailable');
});

it('keeps sequential UCS options out of command repetition', () => {
  const handleRef = createRef<CommandLineHandle>();
  const onCommand = vi.fn((command: string) => {
    if (command === 'LINE') handleRef.current?.remember(command);
    return 'Accepted';
  });
  const props = { actions: [], handleRef, onCommand };
  const view = render(createElement(CommandLine, props));
  const field = screen.getByLabelText('Command:');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  submit('LINE');
  submit('UCS');
  view.rerender(
    createElement(CommandLine, {
      ...props,
      prompt: 'UCS: specify origin or Z / World',
    }),
  );
  submit('Z');
  submit('45');
  view.rerender(createElement(CommandLine, props));
  submit('');
  expect(onCommand).toHaveBeenLastCalledWith('LINE');
});

it('shows full HELP in a dismissible tooltip while keeping the active prompt', () => {
  vi.useFakeTimers();
  const help = 'Drawing commands: LINE, PLINE, RECTANGLE, CIRCLE and POLYGON. Enter a point in mm.';
  const prompt = 'Specify base point';
  const onCommand = (command: string) => (command.toUpperCase() === 'HELP' ? help : 'Accepted');
  const onCancel = vi.fn();
  render(createElement(CommandLine, { actions: [], onCommand, onCancel, prompt }));
  const field = screen.getByLabelText<HTMLInputElement>('Command:');
  const status = screen.getByRole('status');
  const submit = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
  };
  submit('help');
  expect(screen.getByRole('tooltip').textContent).toContain(help);
  expect(screen.getByRole('tooltip').textContent).toContain('Space on the idle canvas');
  expect(screen.getByRole('tooltip').textContent).toContain('Ctrl+D anywhere in the app');
  expect(status.textContent).toBe(prompt);
  expect(field.placeholder).toBe(prompt);

  fireEvent.keyDown(field, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).toBeNull();
  expect(onCancel).not.toHaveBeenCalled();

  const trigger = screen.getByRole('button', { name: 'Command help' });
  fireEvent.pointerOver(trigger);
  expect(screen.queryByRole('tooltip')).toBeNull();
  act(() => vi.advanceTimersByTime(700));
  expect(screen.getByRole('tooltip').textContent).toContain(help);
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('tooltip')).toBeNull();

  fireEvent.click(trigger);
  expect(screen.getByRole('tooltip').textContent).toContain(help);
  fireEvent.change(field, { target: { value: '#0,0' } });
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.submit(field.closest('form') as HTMLFormElement);
  expect(screen.queryByRole('button', { name: 'Command help' })).toBeNull();
});

it('keeps explicit command help available in history when tips are off', () => {
  const help = 'Drawing commands: LINE and CIRCLE.';
  render(
    createElement(
      TipsEnabled.Provider,
      { value: false },
      createElement(CommandLine, { actions: [], onCommand: () => help }),
    ),
  );
  const field = screen.getByLabelText('Command:');
  fireEvent.change(field, { target: { value: 'HELP' } });
  fireEvent.submit(field.closest('form') as HTMLFormElement);
  expect(screen.queryByRole('tooltip')).toBeNull();
  const history = screen.getByRole('log', { name: 'Command output' });
  expect(history.closest('details')?.open).toBe(true);
  expect(history.textContent).toContain(help);
});
