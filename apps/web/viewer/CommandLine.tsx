'use client';

import { useRef, useState } from 'react';
import styles from './CommandLine.module.css';
import type { MenuAction } from './MenuBar';

// Commands resolve against live menu actions so availability and edit guards stay shared.
export function CommandLine({ actions }: { actions: readonly MenuAction[] }) {
  const [text, setText] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [output, setOutput] = useState<{ id: number; text: string }[]>([]);
  const nextId = useRef(0);
  const [position, setPosition] = useState<number | null>(null);
  const draft = useRef('');
  const aliases: Record<string, string> = {
    Z: 'Fit all',
    ZOOM: 'Fit all',
    PAN: 'Pan',
    SELECT: 'Select pattern',
    COPY: 'Copy artwork',
    CUT: 'Cut artwork',
    PASTE: 'Paste artwork',
    U: 'Undo',
    UNDO: 'Undo',
    REDO: 'Redo',
    ERASE: 'Delete artwork',
    MOVE: 'Move artwork',
    COMPARE: 'Compare layers',
    DCODES: 'D-code definitions',
    INSPECT: 'Inspect artwork',
    DIST: 'Point distance',
  };
  const submit = () => {
    // Empty Enter repeats the last command; navigation preserves the unfinished draft.
    const command = text.trim() || history.at(-1) || '';
    if (!command) return;
    setHistory((current) => [...current.slice(-99), command]);
    setPosition(null);
    setText('');
    const name = aliases[command.toUpperCase()] ?? command;
    const action = actions.find(
      (entry) =>
        entry.label.toLowerCase() === name.toLowerCase() ||
        entry.label.toLowerCase().startsWith(`${name.toLowerCase()} (`),
    );
    let response: string;
    if (command.toUpperCase() === 'HELP')
      response = `Commands: HELP, ${Object.keys(aliases).join(', ')}; or type a menu action name. Enter repeats; Escape cancels.`;
    else if (!action) response = 'Unknown command. Type HELP or a menu action name.';
    else if (action.disabled) response = `${action.label} is unavailable in the current selection.`;
    else {
      action.run();
      response = action.label;
    }
    setOutput((current) => [
      ...current.slice(-49),
      { id: nextId.current++, text: `Command: ${command} — ${response}` },
    ]);
  };
  return (
    <section className={styles.panel} aria-label="Command line">
      <details>
        <summary>Command history</summary>
        <div className={styles.log} role="log">
          {output.map((line) => (
            <div key={line.id}>{line.text}</div>
          ))}
        </div>
      </details>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label htmlFor="viewer-command">Command:</label>
        <input
          id="viewer-command"
          autoComplete="off"
          value={text}
          placeholder="Type a command or HELP"
          list="viewer-commands"
          onChange={(event) => {
            setText(event.target.value);
            setPosition(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              setText('');
              setPosition(null);
            }
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault();
              if (!history.length) return;
              if (position === null) draft.current = text;
              const next =
                event.key === 'ArrowUp'
                  ? Math.max(0, (position ?? history.length) - 1)
                  : Math.min(history.length, (position ?? history.length) + 1);
              setPosition(next === history.length ? null : next);
              setText(next === history.length ? draft.current : (history[next] ?? ''));
            }
          }}
        />
        <datalist id="viewer-commands">
          {actions.map((action) => (
            <option key={action.label} value={action.label} />
          ))}
        </datalist>
        <button type="submit">Enter</button>
      </form>
      <div className={styles.response} role="status">
        {output.at(-1)?.text ?? 'Ready. Type HELP for commands.'}
      </div>
    </section>
  );
}
