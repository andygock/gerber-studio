'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { isDiagnosticVisible } from '../import/config';
import styles from './DiagnosticsDialog.module.css';
import type { Layer } from './order';

export function DiagnosticsDialog({ layer, onClose }: { layer: Layer; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const copyText = useRef<HTMLTextAreaElement>(null);
  const title = useId();
  const [copyStatus, setCopyStatus] = useState('');
  // Clipboard access can fail in local/insecure contexts; retain a selectable report fallback.
  const [manualCopy, setManualCopy] = useState(false);
  const [severity, setSeverity] = useState('error');
  const diagnostics = layer.diagnostics.filter((diagnostic) => isDiagnosticVisible(diagnostic));
  const errors = diagnostics.filter((diagnostic) => diagnostic.severity === 'error').length;
  const filtered = diagnostics.filter(
    (diagnostic) => severity === 'all' || diagnostic.severity === severity,
  );
  const emptyMessage = diagnostics.length
    ? severity === 'error'
      ? 'No errors reported.'
      : 'No diagnostics match this filter.'
    : 'No errors or warnings reported.';
  // Copy exactly the displayed severity filter; the full immutable diagnostics remain on the layer.
  const report = [
    `Layer: ${layer.displayName}`,
    `Source: ${layer.sourceName}`,
    ...(layer.archivePath ? [`Archive path: ${layer.archivePath}`] : []),
    `State: ${layer.state}`,
    `Filter: ${severity === 'all' ? 'All' : severity === 'error' ? 'Errors' : 'Warnings'}`,
    '',
    ...filtered.map(
      (diagnostic) =>
        `${diagnostic.severity.toUpperCase()} ${diagnostic.code}${diagnostic.span ? ` · ${diagnostic.span.startLine}:${diagnostic.span.startColumn}` : ''}: ${diagnostic.message}`,
    ),
    ...(filtered.length ? [] : [emptyMessage]),
  ].join('\n');
  useEffect(() => {
    const element = dialog.current;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element?.showModal();
    return () => element?.close();
  }, []);
  useEffect(() => {
    if (manualCopy) {
      copyText.current?.focus();
      copyText.current?.select();
    }
  }, [manualCopy]);
  // The native dialog traps focus while open; all dismissal paths return to the surviving opener.
  const dismiss = () => {
    dialog.current?.close();
    if (opener.current?.isConnected) opener.current.focus();
    onClose();
  };
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <header className={styles.header}>
        <h2 id={title}>Layer diagnostics</h2>
        <button type="button" onClick={dismiss} aria-label="Close layer diagnostics">
          ×
        </button>
      </header>
      <div className={styles.body}>
        <strong className={styles.name}>{layer.displayName}</strong>
        <p className={styles.source}>
          {layer.sourceName}
          {layer.archivePath ? ` · ${layer.archivePath}` : ''}
        </p>
        <p>
          {errors} {errors === 1 ? 'error' : 'errors'} · {diagnostics.length - errors}{' '}
          {diagnostics.length - errors === 1 ? 'warning' : 'warnings'}
        </p>
        <label className={styles.filter}>
          Show
          <select
            aria-label="Diagnostic severity"
            value={severity}
            onChange={(event) => {
              setSeverity(event.currentTarget.value);
              setCopyStatus('');
              setManualCopy(false);
            }}
          >
            <option value="error">Errors ({errors})</option>
            <option value="warning">Warnings ({diagnostics.length - errors})</option>
            <option value="all">All ({diagnostics.length})</option>
          </select>
        </label>
        {filtered.length ? (
          <ol className={styles.diagnostics}>
            {filtered.map((diagnostic, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Immutable import diagnostics can repeat at identical source spans.
              <li key={`${diagnostic.code}-${diagnostic.span?.startOffset}-${index}`}>
                <div className={styles.metadata}>
                  <strong data-severity={diagnostic.severity}>
                    {diagnostic.severity === 'error' ? 'Error' : 'Warning'}
                  </strong>
                  <code>{diagnostic.code}</code>
                  {diagnostic.span && (
                    <span>
                      Line {diagnostic.span.startLine}, column {diagnostic.span.startColumn}
                    </span>
                  )}
                </div>
                <p>{diagnostic.message}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p>{emptyMessage}</p>
        )}
        {manualCopy && (
          <textarea
            ref={copyText}
            className={styles.copyText}
            aria-label="Diagnostics to copy"
            readOnly
            value={report}
            onFocus={(event) => event.currentTarget.select()}
          />
        )}
      </div>
      <footer className={styles.footer}>
        <output aria-live="polite">{copyStatus}</output>
        <button
          type="button"
          onClick={async () => {
            try {
              if (!navigator.clipboard) throw new Error('Clipboard unavailable');
              await navigator.clipboard.writeText(report);
              setManualCopy(false);
              setCopyStatus('Copied to clipboard.');
            } catch {
              setManualCopy(true);
              setCopyStatus('Clipboard unavailable. Select and copy the text above.');
            }
          }}
        >
          Copy to clipboard
        </button>
        <button type="button" onClick={dismiss}>
          Close
        </button>
      </footer>
    </dialog>
  );
}
