'use client';

import { useEffect, useId, useRef, useState } from 'react';
import styles from './ProjectDialog.module.css';

export type ProjectQuestion =
  | { kind: 'filename'; initial: string }
  | { kind: 'discard' | 'remove'; message: string };
// In-app browsers may not implement window.prompt/confirm. Native HTML dialogs provide the same
// keyboard/focus contract as export modals and resolve a question without starting any file operation.
export function ProjectDialog({
  question,
  onAnswer,
}: {
  question: ProjectQuestion;
  onAnswer: (answer: string | null) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const filename = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const title = useId();
  const errorId = useId();
  const [error, setError] = useState(false);
  const [name, setName] = useState(question.kind === 'filename' ? question.initial : '');
  useEffect(() => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = dialog.current;
    element?.showModal();
    filename.current?.focus();
    filename.current?.select();
    return () => element?.close();
  }, []);
  const answer = (value: string | null) => {
    dialog.current?.close();
    if (opener.current?.isConnected) opener.current.focus();
    onAnswer(value);
  };
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        answer(null);
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (question.kind !== 'filename') return answer(question.kind);
          // Validate the downloadable filename while the field still owns focus and its draft.
          const safe = Array.from(name.trim(), (character) =>
            character.charCodeAt(0) < 32 || /[<>:"/\\|?*]/.test(character) ? '-' : character,
          )
            .join('')
            .slice(0, 180);
          if (!safe || /^\.+$/.test(safe)) {
            setError(true);
            filename.current?.focus();
            filename.current?.select();
            return;
          }
          answer(/\.gerberstudio$/i.test(safe) ? safe : `${safe}.gerberstudio`);
        }}
      >
        <h2 id={title}>
          {question.kind === 'filename'
            ? 'Save project as'
            : question.kind === 'remove'
              ? 'Delete all layers?'
              : 'Unsaved project changes'}
        </h2>
        {question.kind === 'filename' ? (
          <label>
            Project filename
            <input
              ref={filename}
              aria-label="Save project filename"
              required
              maxLength={180}
              value={name}
              aria-invalid={error || undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={(event) => {
                setError(false);
                setName(event.target.value);
              }}
            />
          </label>
        ) : (
          <p>{question.message}</p>
        )}
        {error && (
          <p id={errorId} role="alert">
            Enter a project filename.
          </p>
        )}
        <footer>
          <button type="button" onClick={() => answer(null)}>
            Cancel
          </button>
          <button type="submit">
            {question.kind === 'filename'
              ? 'Save project'
              : question.kind === 'remove'
                ? 'Delete layers'
                : 'Discard changes'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
