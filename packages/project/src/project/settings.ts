import type { PdfOptions } from '@gerber-studio/exporter-pdf';
import { DEFAULT_PDF_OUTLINE_WIDTH_MM } from '@gerber-studio/exporter-pdf/outline';

// The app prints opaque black only; colour/opacity remain a standalone exporter capability, not a UI setting.
export type PdfPrintSettings = Required<Omit<PdfOptions, 'appearance'>>;

export interface ProjectSettings {
  svgMode: 'artwork' | 'outlines';
  svgUnits: 'mm' | 'in';
  dxfMode: 'outlines' | 'filled';
  dxfUnits: 'mm' | 'in';
  pdf: PdfPrintSettings;
  batchFormat: 'svg' | 'dxf' | 'pdf' | 'gbr';
  arrangement: 'individual' | 'grouped';
}

export const defaultExportSettings: ProjectSettings = {
  svgMode: 'artwork',
  svgUnits: 'mm',
  dxfMode: 'outlines',
  dxfUnits: 'mm',
  batchFormat: 'svg',
  arrangement: 'individual',
  pdf: {
    mode: 'outlines',
    pageSize: 'artwork',
    orientation: 'portrait',
    scale: 'actual',
    marginMm: 0,
    strokeWidthMm: DEFAULT_PDF_OUTLINE_WIDTH_MM,
  },
};
