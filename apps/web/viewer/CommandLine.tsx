'use client';

import { type Ref, useContext, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { TipsEnabled, Tooltip } from '../ui/Tooltip';
import styles from './CommandLine.module.css';
import type { MenuAction } from './MenuBar';
import { commandFocusShortcut, fixedMenuShortcuts } from './navigation';

export const commandInputId = 'viewer-command';
const commandHelpId = 'viewer-command-help';
const undoHistorySuggestion = { label: 'Show artwork undo history', command: 'UNDOHISTORY' };
const repeatCommandHint =
  'Space on the idle canvas or Space/Enter at an empty command line repeats the last eligible command.';

const actionAliases: Record<string, string> = {
  P: 'Pan',
  PAN: 'Pan',
  SELECT: 'Select pattern',
  DESELECT: 'Clear selection',
  COPY: 'Copy artwork',
  COPYCLIP: 'Copy artwork',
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
  STENCILPRESETS: 'Find stencil preset',
  STENCILREPEAT: 'Repeat last stencil edit',
};

const zoomOptions: Record<string, string> = {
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

// Use the first accepted token per label. Viewer dispatch handles MOVE and COPY as
// point-based tools, distinct from those two fallback menu actions.
const suggestionCommands = new Map([
  ...Object.entries(zoomOptions)
    .reverse()
    .map(([key, label]) => [label, `Z ${key}`] as const),
  ...Object.entries(actionAliases)
    .reverse()
    .filter(([key]) => key !== 'MOVE' && key !== 'COPY')
    .map(([key, label]) => [label, key] as const),
]);

// Viewer actions can supply an equivalent command handled by the viewer's dispatcher.
export type CommandLineAction = MenuAction & { command?: string };

// Commands resolve against live menu actions so availability and edit guards stay shared.
export interface CommandLineHandle {
  focus: () => void;
  zoomOptions: () => void;
  // Tool entry points remember their command after checking that it can start.
  remember: (command: string) => void;
  repeat: () => boolean;
}
export function CommandLine({
  actions,
  onZoomScale,
  handleRef,
  onCommand,
  describeUndoHistory,
  onCancel,
  prompt,
  promptOptions,
  onPointOptions,
  repeatBlocked,
  workspaceShortcut = false,
}: {
  onCommand?: (command: string) => string | null;
  describeUndoHistory?: (() => string) | undefined;
  onCancel?: () => void;
  prompt?: string;
  // Option buttons submit the same answers as keyboard entry.
  promptOptions?: readonly { label: string; value: string }[];
  // The current point tool owns the menu; the command line only provides its anchor.
  onPointOptions?: (anchor: HTMLButtonElement) => void;
  // Some canvas tools own a prompt outside the command line.
  repeatBlocked?: boolean;
  workspaceShortcut?: boolean;
  actions: readonly CommandLineAction[];
  onZoomScale?: (factor: number) => void;
  handleRef?: Ref<CommandLineHandle>;
}) {
  const focusHint = workspaceShortcut
    ? `${commandFocusShortcut} switches focus between the command line and your previous control.`
    : '';
  const panel = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const historyDetails = useRef<HTMLDetailsElement>(null);
  const historyLog = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [output, setOutput] = useState<
    { id: number; text: string; kind: 'command' | 'help' | 'undoHistory' }[]
  >([]);
  const nextId = useRef(0);
  const [position, setPosition] = useState<number | null>(null);
  const draft = useRef('');
  // Keep replay separate from raw input history. Only admitted tool starts and zooms opt in.
  const [lastCommand, setLastCommand] = useState('');
  const [zoomPrompt, setZoomPrompt] = useState(false);
  const tipsEnabled = useContext(TipsEnabled);
  const [helpOpen, setHelpOpen] = useState(false);
  useEffect(() => {
    if (!tipsEnabled) setHelpOpen(false);
  }, [tipsEnabled]);

  function showHelp() {
    // HELP stays available as command output when popups are disabled.
    if (tipsEnabled) setHelpOpen(true);
    else if (historyDetails.current) historyDetails.current.open = true;
  }
  useEffect(() => {
    if (!helpOpen) return;

    // Outside clicks can land on a non-focusable part of the viewer.
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !panel.current?.contains(event.target)) {
        setHelpOpen(false);
      }
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    return () => document.removeEventListener('pointerdown', dismissOutside, true);
  }, [helpOpen]);
  // Native pickers display and insert the value across browsers. Decode the full label before
  // dispatch, including standalone commands that have no menu action.
  const suggestions = [
    ...(describeUndoHistory ? [{ ...undoHistorySuggestion, action: undefined }] : []),
    ...actions.map((action) => ({
      action,
      label: action.label,
      command: action.command ?? suggestionCommands.get(action.label),
    })),
  ].map((entry) => ({
    ...entry,
    value: entry.command ? `${entry.label} (${entry.command})` : entry.label,
  }));
  const findSuggestion = (value: string) =>
    suggestions.find((entry) => entry.command && entry.value === value);
  const [repeatName, repeatOption] = lastCommand.toUpperCase().split(/\s+/);
  const repeatLabel =
    repeatName === 'ZOOM'
      ? (zoomOptions[repeatOption ?? ''] ?? `Zoom ${repeatOption}`)
      : (suggestions.find((entry) => entry.command === lastCommand)?.label ?? lastCommand);
  const repeatHint = lastCommand && !repeatBlocked ? ` · Space repeats ${repeatLabel}` : '';
  const submit = (answer = text) => {
    // Empty idle Enter repeats a command; empty prompted Enter is delegated as completion/default input.
    const typed = answer.trim();
    const suggestion = findSuggestion(typed);
    const entered = suggestion?.command ?? typed;
    const requested = entered || (prompt || repeatBlocked ? '' : lastCommand);
    // The read-only query can run during point or Zoom prompts without consuming their input.
    const isUndoHistory =
      !!describeUndoHistory &&
      (zoomPrompt ? entered : requested).toUpperCase() === undoHistorySuggestion.command;
    // Deselect acts on the selection even while another command is waiting for input.
    const isDeselect = /^(DESELECT|CLEAR SELECTION)$/i.test(zoomPrompt ? entered : requested);
    const standalone = isUndoHistory || isDeselect;
    const command = zoomPrompt && !suggestion && !standalone ? `ZOOM ${entered || 'R'}` : requested;
    if (!command && !prompt) return;
    setHistory((current) => [...current.slice(-99), command]);
    setPosition(null);
    setText('');
    const words = command.toUpperCase().split(/\s+/);
    const isZoom = words[0] === 'Z' || words[0] === 'ZOOM';
    const isHelp = words[0] === 'HELP';
    if (isHelp) showHelp();
    else setHelpOpen(false);
    const name = isZoom
      ? zoomOptions[words[1] ?? '']
      : (actionAliases[command.toUpperCase()] ?? command);
    // Only relative nX scale is admitted; desktop paper-space nXP has no meaning in this 2D canvas.
    const scale =
      isZoom && words.length === 2 && /^[0-9]+(?:\.[0-9]+)?X$/.test(words[1] ?? '')
        ? Number(words[1]?.slice(0, -1))
        : null;
    const action =
      suggestion?.action ??
      actions.find(
        (entry) =>
          entry.label.toLowerCase() === name?.toLowerCase() ||
          (name !== undefined && entry.label.toLowerCase().startsWith(`${name.toLowerCase()} (`)),
      );
    let response: string;
    if (!standalone) setZoomPrompt(false);
    const custom = standalone || suggestion?.action?.disabled ? null : onCommand?.(command);
    if (isUndoHistory) response = `\n${describeUndoHistory()}`;
    else if (custom != null) response = custom;
    else if (isZoom && words.length === 1) {
      setZoomPrompt(true);
      response =
        'ZOOM: E Extents, W Window, P Previous, O Object, R Realtime, or relative scale (2X). Enter chooses Realtime; Escape cancels.';
    } else if (isZoom && words.length > 2) response = 'ZOOM accepts one option or relative scale.';
    else if (scale !== null && scale > 0 && Number.isFinite(scale) && onZoomScale) {
      onZoomScale(scale);
      setLastCommand(command);
      response = `Zoom scale ${scale}X`;
    } else if (command.toUpperCase() === 'HELP')
      response = `Commands: HELP, ZOOM (E/W/P/O/R/nX), ${Object.keys(actionAliases).join(', ')}; or type a menu action name. Escape cancels.`;
    else if (!action) response = 'Unknown command. Type HELP or a menu action name.';
    else if (action.disabled) response = `${action.label} is unavailable in the current selection.`;
    else {
      action.run();
      response = action.label;
    }
    if (isHelp)
      response += ` ${repeatCommandHint} DESELECT clears selection (${fixedMenuShortcuts['Clear selection']} anywhere in the app).`;
    if (isHelp) {
      if (focusHint) response += ` ${focusHint}`;
      const stencilHint = (alias: 'STENCILPRESETS' | 'STENCILREPEAT') => {
        const key = actions.find(({ label }) => label === actionAliases[alias])?.shortcut;
        return key ? `${alias} (${key} on canvas)` : alias;
      };
      if (actions.some(({ label }) => label === actionAliases.STENCILPRESETS))
        response += ` ${stencilHint('STENCILPRESETS')} finds a preset. ${stencilHint('STENCILREPEAT')} previews the last applied stencil edit for the current selection.`;
    }
    if (isHelp && describeUndoHistory)
      response += ` ${undoHistorySuggestion.command} lists artwork undo and redo steps.`;
    const result = isUndoHistory
      ? `Command: ${command}${response}`
      : `Command: ${command} — ${response}`;
    setOutput((current) => [
      ...current.slice(-49),
      {
        id: nextId.current++,
        text: result,
        kind: isUndoHistory ? 'undoHistory' : isHelp ? 'help' : 'command',
      },
    ]);
  };
  useImperativeHandle(handleRef, () => ({
    focus: () => input.current?.focus(),
    zoomOptions: () => {
      setText('');
      setZoomPrompt(true);
      input.current?.focus();
    },
    remember: setLastCommand,
    repeat: () => {
      // A canvas shortcut must leave an unfinished command-line draft or prompt intact.
      if (text.trim() || prompt || zoomPrompt || repeatBlocked || !lastCommand) return false;
      submit('');
      return true;
    },
  }));
  const latest = output.at(-1);
  useEffect(() => {
    const details = historyDetails.current;
    const log = historyLog.current;
    if (!details || !log) return;
    if (latest?.kind !== 'undoHistory' && !(latest?.kind === 'help' && details.open)) return;

    // Start at the new response, even when it spans more than the visible log.
    details.open = true;
    const entry = log.lastElementChild;
    if (entry instanceof HTMLElement) log.scrollTop = entry.offsetTop;
  }, [latest]);
  const help = latest?.kind === 'help' ? latest.text : undefined;
  const visibleHelp = tipsEnabled && helpOpen ? help : undefined;
  const status =
    latest?.kind === 'undoHistory'
      ? 'Artwork undo and redo steps are in Command history.'
      : latest?.text;
  return (
    <section
      ref={panel}
      className={styles.panel}
      aria-label="Command line"
      data-command-line
      onPointerLeave={() => setHelpOpen(false)}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) setHelpOpen(false);
      }}
      onKeyDownCapture={(event) => {
        if (event.key !== 'Escape' || !visibleHelp) return;

        // Dismiss help first so Escape can leave an in-progress tool intact.
        event.preventDefault();
        event.stopPropagation();
        setHelpOpen(false);
      }}
    >
      <details ref={historyDetails} className={styles.history}>
        <summary>Command history</summary>
        <div
          ref={historyLog}
          className={styles.log}
          role="log"
          aria-label="Command output"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll long command results.
          tabIndex={0}
        >
          {output.map((line) => (
            <div
              key={line.id}
              className={line.kind === 'undoHistory' ? styles.historyResult : undefined}
            >
              {line.text}
            </div>
          ))}
        </div>
      </details>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label htmlFor={commandInputId}>Command:</label>
        <Tooltip asChild description={[repeatCommandHint, focusHint].filter(Boolean).join(' ')}>
          <input
            id={commandInputId}
            ref={input}
            aria-describedby={visibleHelp ? commandHelpId : undefined}
            autoComplete="off"
            value={text}
            placeholder={
              prompt ||
              (zoomPrompt
                ? 'E / W / P / O / R / 2X'
                : `Type a command or HELP${repeatHint}${workspaceShortcut ? ` · ${commandFocusShortcut} switches focus` : ''}`)
            }
            list="viewer-commands"
            onChange={(event) => {
              setHelpOpen(false);
              setText(event.target.value);
              setPosition(null);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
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
                !event.ctrlKey &&
                !event.metaKey &&
                !event.altKey &&
                !event.shiftKey &&
                (zoomPrompt ||
                  !text.trim() ||
                  findSuggestion(text.trim()) ||
                  (!!describeUndoHistory &&
                    text.trim().toUpperCase() === undoHistorySuggestion.command) ||
                  /^(LINE|L|PLINE|POLYLINE|PL|RECTANGLE|RECTANG|REC|CIRCLE|C|POLYGON|POL|ARRAY|ARRAYRECT|ARRAYPOLAR|D|DIMENSIONS|DIAMETER|CLOSE|Z|ZOOM|PAN|P|SELECT|DESELECT|COPY|CO|COPYNEW|COPYBASE|COPYCLIP|CUT|PASTE|PASTECLIP|PASTEORIG|U|UNDO|REDO|ERASE|MOVE|M|MN|M\s+N|MOVENEW|MIRROR|MI|FLIPH|FLIPV|COMPARE|DCODES|INSPECT|DIST|UCS|WCS|HELP|END|MID|CEN|GCEN|QUA|INT|PER|TAN|NEA|NOD|INS|EXT|PAR|APP|M2P|MTP|FROM|NONE)$/i.test(
                    text.trim(),
                  ) ||
                  promptOptions?.some(({ value }) => value.startsWith(text.trim().toUpperCase())) ||
                  (!!prompt && /^[@#]?[+\-.\d]/.test(text.trim())))
              ) {
                event.preventDefault();
                if (!event.repeat) submit();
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
        </Tooltip>
        <datalist id="viewer-commands">
          {suggestions.map(({ value }) => (
            <option key={value} value={value} />
          ))}
        </datalist>
        <button type="submit">Enter</button>
        {onPointOptions && (
          <Tooltip
            asChild
            description="Object snap overrides · Right click on the canvas during a point prompt"
          >
            <button
              type="button"
              aria-haspopup="menu"
              onClick={(event) => onPointOptions(event.currentTarget)}
            >
              Point options
            </button>
          </Tooltip>
        )}
        {promptOptions?.map(({ label, value }) => (
          <button key={value} type="button" onClick={() => submit(value)}>
            {label}
          </button>
        ))}
      </form>
      <div className={styles.feedback}>
        {help && (
          <Tooltip asChild description={visibleHelp ? undefined : help}>
            <button
              type="button"
              className={styles.helpTrigger}
              aria-describedby={visibleHelp ? commandHelpId : undefined}
              onClick={showHelp}
            >
              Command help
            </button>
          </Tooltip>
        )}
        <div className={styles.response} role="status">
          {prompt || (help ? '' : status || 'Ready. Type HELP for commands.')}
        </div>
      </div>
      {visibleHelp && (
        <div id={commandHelpId} className={styles.helpTooltip} role="tooltip">
          {visibleHelp}
        </div>
      )}
    </section>
  );
}
