import { useId, useLayoutEffect, useRef } from 'react';
import { handleDeleteKey } from '../ui/delete-shortcut';
import { Tooltip } from '../ui/Tooltip';
import styles from './LibraryPanel.module.css';

export interface LibraryDeletion {
  kind: 'shape' | 'rule';
  id: string;
  name: string;
}

export function LibraryDeleteButton({
  target,
  disabled,
  blocked,
  onRequest,
}: {
  target: LibraryDeletion;
  disabled: boolean;
  blocked?: boolean;
  onRequest: (skip: boolean) => void;
}) {
  const shape = target.kind === 'shape';
  return (
    <Tooltip
      asChild
      description={
        blocked
          ? 'Remove the rules that use this shape before deleting it.'
          : `Delete ${target.kind}. Delete asks for confirmation. Shift+Delete or Shift+click deletes immediately.`
      }
    >
      <button
        type="button"
        className={shape ? `${styles.deleteButton} ${styles.shapeDelete}` : styles.deleteButton}
        disabled={disabled || blocked}
        aria-label={`Delete ${target.kind} ${target.name}`}
        aria-keyshortcuts={blocked ? undefined : 'Delete Shift+Delete'}
        onKeyDown={(event) => handleDeleteKey(event, onRequest)}
        onClick={(event) => onRequest(event.shiftKey)}
      >
        {shape ? (
          <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2.5 4.5h11m-9 0 .75 9h5.5l.75-9M6 4.5v-2h4v2M7 7v4m2-4v4" />
          </svg>
        ) : (
          'Delete rule'
        )}
      </button>
    </Tooltip>
  );
}

export function LibraryDeleteConfirmation({
  target,
  onConfirm,
  onCancel,
}: {
  target: LibraryDeletion;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const title = useId();
  const description = useId();
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    // The nested modal keeps the library inert and restores the opener on close.
    element.showModal();
    confirm.current?.focus();
    return () => element.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      className={styles.captureDialog}
      aria-labelledby={title}
      aria-describedby={description}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        // Enter confirms by default. The focused Cancel button retains its native activation.
        if (
          event.key === 'Enter' &&
          !event.nativeEvent.isComposing &&
          event.target !== cancel.current
        ) {
          event.preventDefault();
          if (!event.repeat) onConfirm();
        }
      }}
    >
      <h2 id={title}>Delete {target.kind}?</h2>
      <p id={description}>Delete “{target.name}” from this browser library?</p>
      <div className={styles.actions}>
        <button ref={confirm} className={styles.deleteButton} type="button" onClick={onConfirm}>
          Delete {target.kind}
        </button>
        <button ref={cancel} type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </dialog>
  );
}
