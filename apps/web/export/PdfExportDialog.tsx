'use client';

import { useEffect, useId, useRef } from 'react';
import styles from './ExportSettingsDialog.module.css';
import { type PdfPrintSettings, PdfSettingsFields } from './PdfSettingsFields';

// Opening a modal captures an export snapshot; no Worker or download starts until its form is submitted.
export function PdfExportDialog({
  pdf,
  setPdf,
  name,
  zip,
  onExport,
  onClose,
}: {
  pdf: PdfPrintSettings;
  setPdf: (patch: Partial<PdfPrintSettings>) => void;
  name: string;
  zip: boolean;
  onExport: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    opener = useRef<HTMLElement | null>(null);
  const title = useId();
  useEffect(() => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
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
      <form
        onSubmit={(event) => {
          event.preventDefault();
          // Native constraints reject missing/negative dimensions before the exporter does its resource checks.
          dismiss();
          onExport();
        }}
      >
        <header>
          <h2 id={title}>{zip ? 'Export PDF ZIP' : 'Export PDF'}</h2>
          <button type="button" onClick={dismiss} aria-label="Close PDF export">
            ×
          </button>
        </header>
        <div className={styles.body}>
          <p className={styles.destination}>{name}</p>
          <PdfSettingsFields pdf={pdf} setPdf={setPdf} />
        </div>
        <footer>
          <button type="button" onClick={dismiss}>
            Cancel
          </button>
          <button type="submit">{zip ? 'Export ZIP' : 'Export PDF'}</button>
        </footer>
      </form>
    </dialog>
  );
}
