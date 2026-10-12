import type { PdfOptions } from '@gerber-studio/exporter-pdf';
import styles from './ExportSettingsDialog.module.css';

// The app prints opaque black only; colour/opacity remain a standalone exporter capability, not a UI setting.
export type PdfPrintSettings = Required<Omit<PdfOptions, 'appearance'>>;

export function PdfSettingsFields({
  pdf,
  setPdf,
}: {
  pdf: PdfPrintSettings;
  setPdf: (patch: Partial<PdfPrintSettings>) => void;
}) {
  return (
    <fieldset>
      <legend>Black artwork</legend>
      <div className={styles.pdfOptions}>
        <label>
          Drawing style
          <select
            aria-label="PDF mode"
            value={pdf.mode}
            onChange={(event) => setPdf({ mode: event.target.value as 'artwork' | 'outlines' })}
          >
            <option value="outlines">Outline only (no fill)</option>
            <option value="artwork">Filled artwork</option>
          </select>
        </label>
        <label>
          Page size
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
            <option value="actual">Actual size (1:1)</option>
            <option value="fit">Fit to page (scale labelled)</option>
          </select>
        </label>
        <label>
          Margin (mm)
          <input
            aria-label="PDF margin (mm)"
            type="number"
            required
            min="0"
            step="any"
            value={pdf.marginMm}
            onChange={(event) => setPdf({ marginMm: Number(event.target.value) })}
          />
        </label>
        <label>
          Outline width (mm)
          <input
            aria-label="PDF outline width (mm)"
            type="number"
            required
            min="0.001"
            step="any"
            value={pdf.strokeWidthMm}
            disabled={pdf.mode !== 'outlines'}
            onChange={(event) => setPdf({ strokeWidthMm: Number(event.target.value) })}
          />
        </label>
      </div>
      <p className={styles.hint}>For 1:1 printing, select Actual size / 100% in the PDF viewer.</p>
    </fieldset>
  );
}
