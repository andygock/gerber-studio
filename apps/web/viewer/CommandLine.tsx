'use client';

import { type Ref, useImperativeHandle, useRef, useState } from 'react';
import styles from './CommandLine.module.css';
import type { MenuAction } from './MenuBar';

// Commands resolve against live menu actions so availability and edit guards stay shared.
export interface CommandLineHandle {
  zoomOptions: () => void;
}
export function CommandLine({
  actions,
  onZoomScale,
  handleRef,
  onCommand,
  onCancel,
  prompt,
}: {
  onCommand?: (command: string) => string | null;
  onCancel?: () => void;
  prompt?: string;
  actions: readonly MenuAction[];
  onZoomScale?: (factor: number) => void;
  handleRef?: Ref<CommandLineHandle>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [output, setOutput] = useState<{ id: number; text: string }[]>([]);
  const nextId = useRef(0);
  const [position, setPosition] = useState<number | null>(null);
  const draft = useRef('');
  // Prompt answers and temporary snap modifiers belong to input history, not command repetition.
  const lastCommand = useRef('');
  const [zoomPrompt, setZoomPrompt] = useState(false);
  useImperativeHandle(
    handleRef,
    () => ({
      zoomOptions: () => {
        setText('');
        setZoomPrompt(true);
        input.current?.focus();
      },
    }),
    [],
  );
  const aliases: Record<string, string> = {
    P: 'Pan',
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
    // Empty idle Enter repeats a command; empty prompted Enter is delegated as completion/default input.
    const entered = text.trim();
    const command = zoomPrompt
      ? `ZOOM ${entered || 'R'}`
      : entered || (prompt ? '' : lastCommand.current);
    if (!command && !prompt) return;
    const modifier =
      /^(END|MID|CEN|GCEN|QUA|INT|PER|TAN|NEA|NOD|INS|EXT|PAR|APP|M2P|MTP|FROM|NONE)$/i.test(
        entered,
      );
    const rootCommand =
      /^(LINE|L|PLINE|POLYLINE|PL|RECTANGLE|RECTANG|REC|CIRCLE|C|POLYGON|POL|ARRAY|ARRAYRECT|ARRAYPOLAR|ORTHO|POLAR|MOVE|M|COPY|CO|COPYBASE|COPYCLIP|CUT|PASTE|PASTECLIP|PASTEORIG|UCS|WCS|DIST|PAN|SELECT|UNDO|U|REDO|ZOOM|Z|HELP)$/i.test(
        entered.split(/\s+/)[0] ?? '',
      );
    // UCS Z/World are options at the active prompt, not new repeatable commands.
    const ucsOption = prompt?.startsWith('UCS:') && /^(Z|W|WORLD|O|ORIGIN)$/i.test(entered);
    const drawingOption =
      (prompt?.startsWith('POLYLINE:') && /^(C|CLOSE)$/i.test(entered)) ||
      (!!prompt && /^(D|DIMENSIONS|DIAMETER|W|WIDTH)(?:\s|$)/i.test(entered));
    if (
      command &&
      !ucsOption &&
      !drawingOption &&
      !modifier &&
      !/^[@#]?[+\-.\d]/.test(command) &&
      (!prompt || rootCommand) &&
      !zoomPrompt
    )
      lastCommand.current = command;
    if (zoomPrompt && command) lastCommand.current = command;
    setHistory((current) => [...current.slice(-99), command]);
    setPosition(null);
    setText('');
    const words = command.toUpperCase().split(/\s+/);
    const isZoom = words[0] === 'Z' || words[0] === 'ZOOM';
    const options: Record<string, string> = {
      E: 'Fit all',
      EXTENTS: 'Fit all',
      A: 'Fit all',
      ALL: 'Fit all',
      W: 'Zoom window',
      WINDOW: 'Zoom window',
      P: 'Zoom previous',
      PREVIOUS: 'Zoom previous',
      O: 'Zoom selected',
      OBJECT: 'Zoom selected',
      R: 'Zoom realtime',
      REALTIME: 'Zoom realtime',
    };
    const name = isZoom ? options[words[1] ?? ''] : (aliases[command.toUpperCase()] ?? command);
    // Only relative nX scale is admitted; desktop paper-space nXP has no meaning in this 2D canvas.
    const scale =
      isZoom && words.length === 2 && /^[0-9]+(?:\.[0-9]+)?X$/.test(words[1] ?? '')
        ? Number(words[1]?.slice(0, -1))
        : null;
    const action = actions.find(
      (entry) =>
        entry.label.toLowerCase() === name?.toLowerCase() ||
        (name !== undefined && entry.label.toLowerCase().startsWith(`${name.toLowerCase()} (`)),
    );
    let response: string;
    setZoomPrompt(false);
    const custom = onCommand?.(command);
    if (custom != null) response = custom;
    else if (isZoom && words.length === 1) {
      setZoomPrompt(true);
      response =
        'ZOOM: E Extents, W Window, P Previous, O Object, R Realtime, or relative scale (2X). Enter chooses Realtime; Escape cancels.';
    } else if (isZoom && words.length > 2) response = 'ZOOM accepts one option or relative scale.';
    else if (scale !== null && scale > 0 && Number.isFinite(scale) && onZoomScale) {
      onZoomScale(scale);
      response = `Zoom scale ${scale}X`;
    } else if (command.toUpperCase() === 'HELP')
      response = `Commands: HELP, ZOOM (E/W/P/O/R/nX), ${Object.keys(aliases).join(', ')}; or type a menu action name. Enter repeats; Escape cancels.`;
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
          ref={input}
          autoComplete="off"
          value={text}
          placeholder={prompt || (zoomPrompt ? 'E / W / P / O / R / 2X' : 'Type a command or HELP')}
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
              setZoomPrompt(false);
              onCancel?.();
            }
            // Space accepts command tokens and prompt values, while menu action names can contain spaces.
            if (
              event.key === ' ' &&
              (zoomPrompt ||
                !text.trim() ||
                /^(LINE|L|PLINE|POLYLINE|PL|RECTANGLE|RECTANG|REC|CIRCLE|C|POLYGON|POL|ARRAY|ARRAYRECT|ARRAYPOLAR|D|DIMENSIONS|DIAMETER|CLOSE|Z|ZOOM|PAN|P|SELECT|COPY|CO|COPYBASE|COPYCLIP|CUT|PASTE|PASTECLIP|PASTEORIG|U|UNDO|REDO|ERASE|MOVE|M|COMPARE|DCODES|INSPECT|DIST|UCS|WCS|HELP|END|MID|CEN|GCEN|QUA|INT|PER|TAN|NEA|NOD|INS|EXT|PAR|APP|M2P|MTP|FROM|NONE)$/i.test(
                  text.trim(),
                ) ||
                (!!prompt && /^[@#]?[+\-.\d]/.test(text.trim())))
            ) {
              event.preventDefault();
              submit();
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
        {prompt || output.at(-1)?.text || 'Ready. Type HELP for commands.'}
      </div>
    </section>
  );
}
