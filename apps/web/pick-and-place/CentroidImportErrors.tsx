'use client';

import { useEffect, useId, useRef, useState } from 'react';
import styles from './CentroidPanel.module.css';

export type CentroidImportIssue = { name: string; bytes?: number; detail: string };

export function CentroidImportErrors({
  issues,
  onClose,
}: {
  issues: readonly CentroidImportIssue[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const reportBody = useRef<HTMLElement>(null);
  const reportText = useRef<HTMLPreElement>(null);
  const title = useId();
  const [copyStatus, setCopyStatus] = useState('');
  const report = issues
    .map(
      ({ name, bytes, detail }) =>
        `${name}${bytes === undefined ? '' : ` (${bytes} bytes)`}\n${detail}`,
    )
    .join('\n\n');
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const close = () => {
    // Closing a native modal restores focus before React removes it.
    dialog.current?.close();
    onClose();
  };

  return (
    <dialog
      ref={dialog}
      className={styles.helpDialog}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header className={styles.helpHeader}>
        <h2 id={title}>Pick and place import failed</h2>
        <button type="button" onClick={close}>
          Close
        </button>
      </header>
      <section
        ref={reportBody}
        className={styles.helpBody}
        aria-label="Import error details"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: The report region must scroll with the keyboard.
        tabIndex={0}
      >
        <pre ref={reportText} className={styles.errorReport}>
          {report}
        </pre>
      </section>
      <footer className={styles.errorFooter}>
        <output aria-live="polite">{copyStatus}</output>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(report);
              setCopyStatus('Copied to clipboard.');
            } catch {
              const selection = window.getSelection();
              const text = reportText.current;
              if (selection && text) {
                reportBody.current?.focus();
                selection.selectAllChildren(text);
              }
              setCopyStatus('Clipboard unavailable. Copy the selected report text.');
            }
          }}
        >
          Copy details
        </button>
      </footer>
    </dialog>
  );
}
