'use client';

import { useEffect, useId, useRef, useState } from 'react';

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
  gerberProfile?: 'x1' | 'x2';
  setGerberProfile?: (profile: 'x1' | 'x2') => void;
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
  gerberProfile = 'x2',
  setGerberProfile,
  arrangement,
  setArrangement,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const title = useId();
  // Scope selects which preferences are being edited; it does not silently start an export.
  const [scope, setScope] = useState<'single' | 'zip'>('single');
  const [singleFormat, setSingleFormat] = useState<Props['batchFormat']>('svg');
  const format = scope === 'zip' ? batchFormat : singleFormat;
  const summary =
    format === 'svg'
      ? `SVG · ${svgMode} · ${svgUnits}`
      : format === 'dxf'
        ? `DXF · ${dxfMode === 'filled' ? 'filled HATCH' : 'outlines'} · ${dxfUnits}`
        : format === 'gbr'
          ? 'Gerber · resolved artwork · mm'
          : `PDF · ${pdf.mode === 'artwork' ? 'filled artwork' : 'outlines'} · ${pdf.pageSize === 'artwork' ? 'artwork bounds' : pdf.pageSize.toUpperCase()} · ${pdf.scale === 'actual' ? '1:1' : 'fit to page'} · margin ${pdf.marginMm} mm`;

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
          Settings for
          <select
            aria-label="Export scope"
            value={scope}
            onChange={(event) => setScope(event.target.value as 'single' | 'zip')}
          >
            <option value="single">Single file</option>
            <option value="zip">ZIP archive</option>
          </select>
        </label>
        <label>
          Format
          <select
            aria-label="Export format"
            value={format}
            onChange={(event) => {
              const value = event.target.value as Props['batchFormat'];
              if (scope === 'zip') setBatchFormat(value);
              else setSingleFormat(value);
            }}
          >
            <option value="svg">SVG</option>
            <option value="dxf">DXF</option>
            <option value="pdf">PDF</option>
            <option value="gbr">Gerber</option>
          </select>
        </label>
        {format === 'svg' && (
          <>
            <label>
              Drawing style
              <select
                aria-label="SVG mode"
                value={svgMode}
                onChange={(event) => setSvgMode(event.target.value as Props['svgMode'])}
              >
                <option value="artwork">Artwork</option>
                <option value="outlines">Outlines</option>
              </select>
            </label>
            <label>
              Units
              <select
                aria-label="SVG units"
                value={svgUnits}
                onChange={(event) => setSvgUnits(event.target.value as Props['svgUnits'])}
              >
                <option value="mm">mm</option>
                <option value="in">in</option>
              </select>
            </label>
          </>
        )}
        {format === 'dxf' && (
          <>
            <label>
              Drawing style
              <select
                aria-label="DXF mode"
                value={dxfMode}
                onChange={(event) => setDxfMode(event.target.value as Props['dxfMode'])}
              >
                <option value="outlines">Outlines</option>
                <option value="filled">Filled HATCH</option>
              </select>
            </label>
            <label>
              Units
              <select
                aria-label="DXF units"
                value={dxfUnits}
                onChange={(event) => setDxfUnits(event.target.value as Props['dxfUnits'])}
              >
                <option value="mm">mm</option>
                <option value="in">in</option>
              </select>
            </label>
          </>
        )}
        {format === 'pdf' && <PdfSettingsFields pdf={pdf} setPdf={setPdf} />}
        {format === 'gbr' && (
          <label className={styles.destination}>
            Gerber output
            <select
              value={gerberProfile}
              onChange={(event) => setGerberProfile?.(event.target.value === 'x1' ? 'x1' : 'x2')}
            >
              <option value="x2">X2 · preserve attributes</option>
              <option value="x1">X1 · image only</option>
            </select>
            {gerberProfile === 'x1'
              ? 'All attributes will be removed.'
              : 'Regeneration retains identifiable object attributes. Split, merged or covered objects may lose attributes. Combined layers lose file attributes. Check regenerated drill paths, profiles and component markers before fabrication.'}
          </label>
        )}
        {scope === 'zip' && (
          <label className={styles.destination}>
            Layer arrangement
            <select
              aria-label="Batch arrangement"
              value={arrangement}
              onChange={(event) => setArrangement(event.target.value as Props['arrangement'])}
            >
              <option value="individual">One file per layer</option>
              <option value="grouped">Grouped layers</option>
            </select>
          </label>
        )}
      </div>
      <footer>
        <output aria-label="Output summary">
          {summary} ·{' '}
          {scope === 'zip'
            ? `ZIP, ${arrangement === 'individual' ? 'one file per layer' : 'grouped layers'}`
            : 'single file'}
        </output>
        <button type="button" onClick={dismiss}>
          Close
        </button>
      </footer>
    </dialog>
  );
}
