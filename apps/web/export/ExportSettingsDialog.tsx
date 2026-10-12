'use client';

import type { PdfOptions } from '@gerber-studio/exporter-pdf';
import { useEffect, useId, useRef } from 'react';

import styles from './ExportSettingsDialog.module.css';

interface Props {
  svgMode: 'artwork' | 'outlines';
  setSvgMode: (value: 'artwork' | 'outlines') => void;
  svgUnits: 'mm' | 'in';
  setSvgUnits: (value: 'mm' | 'in') => void;
  dxfMode: 'outlines' | 'filled';
  setDxfMode: (value: 'outlines' | 'filled') => void;
  dxfUnits: 'mm' | 'in';
  setDxfUnits: (value: 'mm' | 'in') => void;
  pdf: Required<PdfOptions>;
  setPdf: (patch: Partial<PdfOptions>) => void;
  batchFormat: 'svg' | 'dxf' | 'pdf';
  setBatchFormat: (value: 'svg' | 'dxf' | 'pdf') => void;
  arrangement: 'individual' | 'grouped';
  setArrangement: (value: 'individual' | 'grouped') => void;
  onClose: () => void;
}

// Settings update session state immediately; closing the dialog is dismissal, not an apply/cancel transaction.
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
        <fieldset>
          <legend>PDF</legend>
          <div className={styles.pdfOptions}>
            <label>
              Output
              <select
                aria-label="PDF mode"
                value={pdf.mode}
                onChange={(event) => setPdf({ mode: event.target.value as 'artwork' | 'outlines' })}
              >
                <option value="artwork">Artwork</option>
                <option value="outlines">Outlines</option>
              </select>
            </label>
            <label>
              Appearance
              <select
                aria-label="PDF appearance"
                value={pdf.appearance}
                onChange={(event) =>
                  setPdf({ appearance: event.target.value as 'colours' | 'black' })
                }
              >
                <option value="colours">Layer colours / opacity</option>
                <option value="black">Black / opaque</option>
              </select>
            </label>
            <label>
              Page
              <select
                aria-label="PDF page size"
                value={pdf.pageSize}
                onChange={(event) => {
                  const pageSize = event.target.value as 'artwork' | 'a4' | 'a3';
                  // An artwork-sized page already fits at 1:1; never retain an invisible fit setting.
                  setPdf({ pageSize, ...(pageSize === 'artwork' ? { scale: 'actual' } : {}) });
                }}
              >
                <option value="artwork">Artwork bounds</option>
                <option value="a4">A4</option>
                <option value="a3">A3</option>
              </select>
            </label>
            <label>
              Orientation
              <select
                aria-label="PDF orientation"
                value={pdf.orientation}
                disabled={pdf.pageSize === 'artwork'}
                onChange={(event) =>
                  setPdf({ orientation: event.target.value as 'portrait' | 'landscape' })
                }
              >
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </label>
            <label>
              Scale
              <select
                aria-label="PDF scale"
                value={pdf.scale}
                disabled={pdf.pageSize === 'artwork'}
                onChange={(event) => setPdf({ scale: event.target.value as 'actual' | 'fit' })}
              >
                <option value="actual">Actual size / 1:1</option>
                <option value="fit">Fit to page / labelled</option>
              </select>
            </label>
            <label>
              Margin (mm)
              <input
                aria-label="PDF margin (mm)"
                type="number"
                min="0"
                step="0.1"
                value={pdf.marginMm}
                onChange={(event) => setPdf({ marginMm: Number(event.target.value) })}
              />
            </label>
            <label>
              Outline width (mm)
              <input
                aria-label="PDF outline width (mm)"
                type="number"
                min="0.001"
                step="0.01"
                value={pdf.strokeWidthMm}
                disabled={pdf.mode !== 'outlines'}
                onChange={(event) => setPdf({ strokeWidthMm: Number(event.target.value) })}
              />
            </label>
          </div>
          <p className={styles.hint}>
            For 1:1 printing, select Actual size / 100% in the PDF viewer.
          </p>
        </fieldset>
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
              <option value="pdf-artwork">PDF artwork · current page settings</option>
              <option value="pdf-outlines">PDF outlines · current page settings</option>
            </select>
          </div>
          <div className={styles.options}>
            <select
              aria-label="Batch format"
              value={batchFormat}
              onChange={(e) => setBatchFormat(e.target.value as 'svg' | 'dxf' | 'pdf')}
            >
              <option value="svg">SVG</option>
              <option value="dxf">DXF</option>
              <option value="pdf">PDF</option>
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
