'use client';

import { useEffect, useId, useRef } from 'react';

import styles from './ExportSettingsDialog.module.css';
import { type PdfPrintSettings, PdfSettingsFields } from './PdfSettingsFields';

interface Props {
  svgMode: 'artwork' | 'outlines';
  setSvgMode: (value: 'artwork' | 'outlines') => void;
  svgUnits: 'mm' | 'in';
  setSvgUnits: (value: 'mm' | 'in') => void;
  dxfMode: 'outlines' | 'filled';
  setDxfMode: (value: 'outlines' | 'filled') => void;
  dxfUnits: 'mm' | 'in';
  setDxfUnits: (value: 'mm' | 'in') => void;
  pdf: PdfPrintSettings;
  setPdf: (patch: Partial<PdfPrintSettings>) => void;
  batchFormat: 'svg' | 'dxf' | 'pdf' | 'gbr';
  setBatchFormat: (value: 'svg' | 'dxf' | 'pdf' | 'gbr') => void;
  arrangement: 'individual' | 'grouped';
  setArrangement: (value: 'individual' | 'grouped') => void;
  onClose: () => void;
}

// Settings update browser preferences immediately; closing is dismissal, not an apply/cancel transaction.
export function ExportSettingsDialog({
  svgMode,
  setSvgMode,
  svgUnits,
  setSvgUnits,
  dxfMode,
  setDxfMode,
  dxfUnits,
  setDxfUnits,
  pdf,
  setPdf,
  batchFormat,
  setBatchFormat,
  arrangement,
  setArrangement,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const title = useId();
  useEffect(() => {
    const element = dialog.current;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element?.showModal();
    return () => element?.close();
  }, []);
  // Restore focus for both Escape and close buttons, but only if the original control still exists.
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
      <header>
        <h2 id={title}>Export settings</h2>
        <button type="button" onClick={dismiss} aria-label="Close export settings">
          ×
        </button>
      </header>
      <div className={styles.body}>
        <label>
          SVG{' '}
          <select
            aria-label="SVG mode"
            value={svgMode}
            onChange={(e) => setSvgMode(e.target.value as 'artwork' | 'outlines')}
          >
            <option value="artwork">Artwork</option>
            <option value="outlines">Outlines</option>
          </select>
        </label>
        <label>
          Units{' '}
          <select
            aria-label="SVG units"
            value={svgUnits}
            onChange={(e) => setSvgUnits(e.target.value as 'mm' | 'in')}
          >
            <option value="mm">mm</option>
            <option value="in">in</option>
          </select>
        </label>
        <label>
          DXF{' '}
          <select
            aria-label="DXF mode"
            value={dxfMode}
            onChange={(e) => setDxfMode(e.target.value as 'outlines' | 'filled')}
          >
            <option value="outlines">Outlines</option>
            <option value="filled">Filled HATCH</option>
          </select>
        </label>
        <label>
          Units{' '}
          <select
            aria-label="DXF units"
            value={dxfUnits}
            onChange={(e) => setDxfUnits(e.target.value as 'mm' | 'in')}
          >
            <option value="mm">mm</option>
            <option value="in">in</option>
          </select>
        </label>
        <PdfSettingsFields pdf={pdf} setPdf={setPdf} />
        <fieldset>
          <legend>ZIP export</legend>
          <div className={styles.options}>
            <select
              aria-label="Export preset"
              value={
                batchFormat === 'svg' && svgUnits === 'mm'
                  ? `svg-${svgMode}`
                  : batchFormat === 'dxf' && dxfUnits === 'mm'
                    ? `dxf-${dxfMode}`
                    : batchFormat === 'pdf'
                      ? `pdf-${pdf.mode}`
                      : 'custom'
              }
              onChange={(e) => {
                if (e.target.value === 'svg-artwork') {
                  setBatchFormat('svg');
                  setSvgMode('artwork');
                  setSvgUnits('mm');
                } else if (e.target.value === 'svg-outlines') {
                  setBatchFormat('svg');
                  setSvgMode('outlines');
                  setSvgUnits('mm');
                } else if (e.target.value === 'dxf-outlines') {
                  setBatchFormat('dxf');
                  setDxfMode('outlines');
                  setDxfUnits('mm');
                } else if (e.target.value === 'dxf-filled') {
                  setBatchFormat('dxf');
                  setDxfMode('filled');
                  setDxfUnits('mm');
                } else if (e.target.value === 'pdf-artwork' || e.target.value === 'pdf-outlines') {
                  setBatchFormat('pdf');
                  setPdf({ mode: e.target.value === 'pdf-artwork' ? 'artwork' : 'outlines' });
                }
              }}
            >
              <option value="custom">Current settings</option>
              <option value="svg-artwork">SVG artwork · mm</option>
              <option value="svg-outlines">SVG outlines · mm</option>
              <option value="dxf-outlines">DXF outlines · mm</option>
              <option value="dxf-filled">DXF filled · mm</option>
              <option value="pdf-artwork">PDF filled artwork · current page settings</option>
              <option value="pdf-outlines">PDF outline only · current page settings</option>
            </select>
          </div>
          <div className={styles.options}>
            <select
              aria-label="Batch format"
              value={batchFormat}
              onChange={(e) => setBatchFormat(e.target.value as 'svg' | 'dxf' | 'pdf' | 'gbr')}
            >
              <option value="svg">SVG</option>
              <option value="dxf">DXF</option>
              <option value="pdf">PDF</option>
              <option value="gbr">Gerber · mm · resolved artwork</option>
            </select>
            <select
              aria-label="Batch arrangement"
              value={arrangement}
              onChange={(e) => setArrangement(e.target.value as 'individual' | 'grouped')}
            >
              <option value="individual">Individual</option>
              <option value="grouped">Grouped</option>
            </select>
          </div>
        </fieldset>
      </div>
      <footer>
        <button type="button" onClick={dismiss}>
          Close
        </button>
      </footer>
    </dialog>
  );
}
