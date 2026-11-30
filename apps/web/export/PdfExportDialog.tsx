'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { MapPdfArrowheads } from '../pick-and-place/map-pdf-options';
import styles from './ExportSettingsDialog.module.css';
import {
  PdfOutlineWidthField,
  type PdfPrintSettings,
  PdfSettingsFields,
} from './PdfSettingsFields';

// Opening a modal captures an export snapshot; no Worker or download starts until its form is submitted.
export function PdfExportDialog({
  pdf,
  setPdf,
  mapArrowheads,
  setMapArrowheads,
  name,
  kind,
  onExport,
  onClose,
}: {
  pdf: PdfPrintSettings;
  setPdf: (patch: Partial<PdfPrintSettings>) => void;
  mapArrowheads: MapPdfArrowheads;
  setMapArrowheads: (patch: Partial<MapPdfArrowheads>) => void;
  name: string;
  kind: 'file' | 'zip' | 'map';
  onExport: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    opener = useRef<HTMLElement | null>(null);
  const title = useId();
  const [arrowheadSizeDraft, setArrowheadSizeDraft] = useState<string | null>(null);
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
          <h2 id={title}>
            {kind === 'map' ? 'Export map PDF' : kind === 'zip' ? 'Export PDF ZIP' : 'Export PDF'}
          </h2>
          <button type="button" onClick={dismiss} aria-label="Close PDF export">
            ×
          </button>
        </header>
        <div className={styles.body}>
          <p className={styles.destination}>{name}</p>
          {kind === 'map' ? (
            <fieldset>
              <legend>Black artwork</legend>
              <div className={styles.pdfOptions}>
                <PdfOutlineWidthField
                  width={pdf.strokeWidthMm}
                  onChange={(strokeWidthMm) => setPdf({ strokeWidthMm })}
                />
                <label>
                  Leader ends
                  <select
                    value={mapArrowheads.visible ? 'arrows' : 'bare'}
                    onChange={({ currentTarget }) =>
                      setMapArrowheads({ visible: currentTarget.value === 'arrows' })
                    }
                  >
                    <option value="arrows">Arrowheads</option>
                    <option value="bare">No arrowheads</option>
                  </select>
                </label>
                <label>
                  Arrowhead size (%)
                  <input
                    type="number"
                    required
                    min="1"
                    max="100"
                    step="any"
                    disabled={!mapArrowheads.visible}
                    value={arrowheadSizeDraft ?? mapArrowheads.sizePercent}
                    onChange={({ currentTarget }) => {
                      // Retain unfinished edits locally; only valid sizes become a saved preference.
                      setArrowheadSizeDraft(currentTarget.value);
                      if (currentTarget.validity.valid)
                        setMapArrowheads({ sizePercent: currentTarget.valueAsNumber });
                    }}
                  />
                </label>
              </div>
            </fieldset>
          ) : (
            <PdfSettingsFields pdf={pdf} setPdf={setPdf} />
          )}
        </div>
        <footer>
          <button type="button" onClick={dismiss}>
            Cancel
          </button>
          <button type="submit">{kind === 'zip' ? 'Export ZIP' : 'Export PDF'}</button>
        </footer>
      </form>
    </dialog>
  );
}
