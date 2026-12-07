'use client';

import { validateFabricationSet } from '@gerber-studio/gerber-interpreter';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { diagnosticDisplaySeverity, isDiagnosticVisible } from '../import/config';
import styles from './DiagnosticsDialog.module.css';
import { validateGerberNetlist } from './netlist';
import type { Layer } from './order';
import { validateGerberRegistration } from './registration';

const severityLabels = { error: 'Error', warning: 'Warning', info: 'Note' } as const;

export function DiagnosticsDialog({
  layer,
  layers = [layer],
  onClose,
}: {
  layer: Layer;
  layers?: readonly Layer[];
  onClose: () => void;
}) {
  const files = useMemo(
    () =>
      layers.filter(
        ({ sourceFormat, source }) =>
          (sourceFormat === undefined || sourceFormat === 'gerber') && source !== undefined,
      ),
    [layers],
  );
  const [setType, setSetType] = useState('layers');
  const complete = setType !== 'layers';
  const fabrication = setType === 'fabrication';
  const setIssues = validateFabricationSet(
    files.map((item) => item.attributes),
    complete && (fabrication || 'assembly'),
  );
  const registration = useMemo(
    () => (complete ? validateGerberRegistration(files) : []),
    [complete, files],
  );
  const netIssues = useMemo(
    () => (fabrication ? validateGerberNetlist(files) : []),
    [fabrication, files],
  );
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const copyText = useRef<HTMLTextAreaElement>(null);
  const title = useId();
  const [copyStatus, setCopyStatus] = useState('');
  // Clipboard access can fail in local/insecure contexts; retain a selectable report fallback.
  const [manualCopy, setManualCopy] = useState(false);
  const [severity, setSeverity] = useState<keyof typeof severityLabels | 'all'>('error');
  const diagnostics = layer.diagnostics
    .map((diagnostic) => ({ diagnostic, severity: diagnosticDisplaySeverity(diagnostic) }))
    .filter(({ diagnostic, severity }) => severity === 'info' || isDiagnosticVisible(diagnostic));
  const errors = diagnostics.filter((diagnostic) => diagnostic.severity === 'error').length;
  const warnings = diagnostics.filter((diagnostic) => diagnostic.severity === 'warning').length;
  const notes = diagnostics.length - errors - warnings;
  const filtered = diagnostics.filter(
    (diagnostic) => severity === 'all' || diagnostic.severity === severity,
  );
  const emptyMessage = diagnostics.length
    ? severity === 'error'
      ? 'No errors reported.'
      : 'No diagnostics match this filter.'
    : 'No diagnostics reported.';
  // Copy exactly the displayed severity filter; the full immutable diagnostics remain on the layer.
  const report = [
    `Layer: ${layer.displayName}`,
    `Source: ${layer.sourceName}`,
    ...(layer.archivePath ? [`Archive path: ${layer.archivePath}`] : []),
    `State: ${layer.state}`,
    `Filter: ${severity === 'all' ? 'All' : `${severityLabels[severity]}s`}`,
    '',
    ...filtered.map(
      ({ diagnostic, severity }) =>
        `${severityLabels[severity].toUpperCase()} ${diagnostic.code}${diagnostic.span ? ` · ${diagnostic.span.startLine}:${diagnostic.span.startColumn}` : ''}: ${diagnostic.message}`,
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
        {files.length > 0 && (
          <details>
            <summary>
              Gerber set checks · {files.length} files ·{' '}
              {setIssues.length + registration.length + netIssues.length} findings
            </summary>
            <label>
              Check supplied files as{' '}
              <select value={setType} onChange={(e) => setSetType(e.target.value)}>
                <option value="layers">Individual layers</option>
                <option value="fabrication">Fabrication set</option>
                <option value="assembly">Assembly set</option>
              </select>
            </label>
            {fabrication && (
              <p>
                {netIssues.length
                  ? netIssues.slice(0, 50).join(' ')
                  : 'No connectivity conflicts found among the supplied terminals.'}
                {netIssues.length > 50 ? ' Additional findings omitted.' : ''}
              </p>
            )}
            <ol>
              {files.map((file) => (
                <li key={file.id}>{file.displayName}</li>
              ))}
            </ol>
            <ul>
              {[...new Set(registration.slice(0, 50))].map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
              {registration.length > 50 && <li>Additional registration findings omitted.</li>}
              {setIssues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </details>
        )}
        <strong className={styles.name}>{layer.displayName}</strong>
        <p className={styles.source}>
          {layer.sourceName}
          {layer.archivePath ? ` · ${layer.archivePath}` : ''}
        </p>
        <p>
          {errors} {errors === 1 ? 'error' : 'errors'} · {warnings}{' '}
          {warnings === 1 ? 'warning' : 'warnings'}
          {notes > 0 && ` · ${notes} ${notes === 1 ? 'note' : 'notes'}`}
        </p>
        <label className={styles.filter}>
          Show
          <select
            aria-label="Diagnostic severity"
            value={severity}
            onChange={(event) => {
              setSeverity(event.currentTarget.value as typeof severity);
              setCopyStatus('');
              setManualCopy(false);
            }}
          >
            <option value="error">Errors ({errors})</option>
            <option value="warning">Warnings ({warnings})</option>
            {notes > 0 && <option value="info">Notes ({notes})</option>}
            <option value="all">All ({diagnostics.length})</option>
          </select>
        </label>
        {filtered.length ? (
          <ol className={styles.diagnostics}>
            {filtered.map(({ diagnostic, severity }, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Immutable import diagnostics can repeat at identical source spans.
              <li key={`${diagnostic.code}-${diagnostic.span?.startOffset}-${index}`}>
                <div className={styles.metadata}>
                  <strong data-severity={severity}>{severityLabels[severity]}</strong>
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
