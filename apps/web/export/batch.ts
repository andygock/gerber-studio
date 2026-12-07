import { type DxfOptions, exportDxfLayers } from '@gerber-studio/exporter-dxf';
import type { PdfOptions } from '@gerber-studio/exporter-pdf';
import { exportSvgLayers, type SvgOptions } from '@gerber-studio/exporter-svg';
import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { strToU8, zipSync } from 'fflate';
import { exportGerberLayers } from './gerber';
import { hasGerberArtwork } from './gerber-eligibility';
export interface BatchOptions {
  format: 'svg' | 'dxf' | 'pdf' | 'gbr';
  arrangement: 'individual' | 'grouped';
  svg: SvgOptions;
  dxf: DxfOptions;
  pdf?: PdfOptions;
  gerberProfile?: 'x1' | 'x2';
}
export const batchLimits = { entryBytes: 8_000_000, totalBytes: 32_000_000, layers: 32 } as const;
// Package canonical visible artwork plus a report accounting for hidden/rejected inputs.
export async function exportBatch(
  layers: readonly BoardLayer<GeometryDocument>[],
  requestedOptions: BatchOptions,
  progress: (message: string) => void = () => {},
  checkSvg?: (source: string) => Promise<void>,
): Promise<Uint8Array> {
  // Application PDFs are always opaque black, regardless of imported display colours or caller preferences.
  const options =
    requestedOptions.format === 'pdf'
      ? { ...requestedOptions, pdf: { ...requestedOptions.pdf, appearance: 'black' as const } }
      : requestedOptions;
  if (layers.length > batchLimits.layers) throw new Error('Batch export exceeds 32 layers.');
  const files: Record<string, Uint8Array> = {};
  let total = 0;
  const add = (name: string, value: string | Uint8Array) => {
    // Limits apply to encoded text or binary PDF bytes, including report.json, rather than string length.
    const data = typeof value === 'string' ? strToU8(value) : value;
    total += data.length;
    if (data.length > batchLimits.entryBytes || total > batchLimits.totalBytes)
      throw new Error('Export exceeds 8 MB per file or 32 MB total.');
    files[name] = data;
  };
  const warnings: string[] = [];
  const render = async (selected: readonly BoardLayer<GeometryDocument>[]) => {
    if (options.format === 'gbr')
      return exportGerberLayers(selected, options.gerberProfile, (message) =>
        warnings.push((selected.length === 1 ? selected[0]?.displayName + ' — ' : '') + message),
      );
    if (options.format === 'svg') {
      const source = exportSvgLayers(selected, options.svg);
      await checkSvg?.(source);
      return source;
    }
    if (options.format === 'dxf') return exportDxfLayers(selected, options.dxf);
    if (options.format !== 'pdf') throw new Error('Unsupported batch export format.');
    // Load the PDF dependency only for PDF exports; serial iteration bounds simultaneous document memory.
    const { exportPdfLayers } = await import('@gerber-studio/exporter-pdf');
    return exportPdfLayers(selected, options.pdf);
  };
  const records = layers.map((layer) => {
    const record = {
      source: layer.sourceName,
      archivePath: layer.archivePath,
      name: layer.displayName,
      classification: layer.classification ?? 'Unknown',
      state: !layer.visible
        ? 'hidden'
        : layer.state === 'ready' &&
            (options.format === 'gbr' ? hasGerberArtwork(layer) : layer.geometry?.boundsMm)
          ? 'selected'
          : 'rejected',
      output: null as string | null,
      diagnostics: layer.diagnostics,
    };
    return record;
  });
  for (const [index, layer] of layers.entries()) {
    const record = records[index];
    if (record?.state === 'selected' && options.arrangement === 'individual') {
      const base =
        layer.displayName
          .replace(/\.[^.]+$/, '')
          .replace(/[^a-zA-Z0-9_-]/g, '_')
          .slice(0, 80) || 'layer';
      // Source position keeps duplicate or sanitised names from overwriting ZIP entries.
      const name = `${String(index + 1).padStart(2, '0')}-${base}.${options.format}`;
      progress(`Exporting ${index + 1}/${layers.length} · ${layer.displayName}`);
      add(name, await render([layer]));
      record.output = name;
    }
  }
  if (options.arrangement === 'grouped' && records.some((record) => record.state === 'selected')) {
    progress('Exporting visible layers');
    const name = `board.${options.format}`;
    add(name, await render(layers));
    for (const record of records) if (record.state === 'selected') record.output = name;
  }
  if (!records.some((record) => record.output))
    throw new Error('No visible resolved layers to export.');
  add(
    'report.json',
    JSON.stringify(
      {
        version: 1,
        worldUnits: 'mm',
        options,
        ...(warnings.length ? { warnings } : {}),
        files: records,
      },
      null,
      2,
    ),
  );
  progress('Packing ZIP');
  // Stored output avoids compression latency and has deterministic timestamps; names are unique ASCII.
  return zipSync(files, { level: 0, mtime: new Date(1980, 0, 1) });
}
