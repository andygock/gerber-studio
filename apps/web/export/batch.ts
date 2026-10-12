import { type DxfOptions, exportDxfLayers } from '@gerber-studio/exporter-dxf';
import { exportSvgLayers, type SvgOptions } from '@gerber-studio/exporter-svg';
import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { strToU8, zipSync } from 'fflate';
export interface BatchOptions {
  format: 'svg' | 'dxf';
  arrangement: 'individual' | 'grouped';
  svg: SvgOptions;
  dxf: DxfOptions;
}
export const batchLimits = { entryBytes: 8_000_000, totalBytes: 32_000_000, layers: 32 } as const;
// Package canonical visible artwork plus a report accounting for hidden/rejected inputs.
export function exportBatch(
  layers: readonly BoardLayer<GeometryDocument>[],
  options: BatchOptions,
  progress: (message: string) => void = () => {},
): Uint8Array {
  if (layers.length > batchLimits.layers) throw new Error('Batch export exceeds 32 layers.');
  const files: Record<string, Uint8Array> = {};
  let total = 0;
  const add = (name: string, text: string) => {
    // Limits apply to encoded bytes, including report.json, rather than JavaScript string length.
    const data = strToU8(text);
    total += data.length;
    if (data.length > batchLimits.entryBytes || total > batchLimits.totalBytes)
      throw new Error('Export exceeds 8 MB per file or 32 MB total.');
    files[name] = data;
  };
  const render = (selected: readonly BoardLayer<GeometryDocument>[]) =>
    options.format === 'svg'
      ? exportSvgLayers(selected, options.svg)
      : exportDxfLayers(selected, options.dxf);
  const records = layers.map((layer, index) => {
    const record = {
      source: layer.sourceName,
      archivePath: layer.archivePath,
      name: layer.displayName,
      classification: layer.classification ?? 'Unknown',
      state: !layer.visible
        ? 'hidden'
        : layer.state === 'ready' && layer.geometry?.boundsMm
          ? 'selected'
          : 'rejected',
      output: null as string | null,
      diagnostics: layer.diagnostics,
    };
    if (record.state === 'selected' && options.arrangement === 'individual') {
      const base =
        layer.displayName
          .replace(/\.[^.]+$/, '')
          .replace(/[^a-zA-Z0-9_-]/g, '_')
          .slice(0, 80) || 'layer';
      // Source position keeps duplicate or sanitised names from overwriting ZIP entries.
      const name = `${String(index + 1).padStart(2, '0')}-${base}.${options.format}`;
      progress(`Exporting ${index + 1}/${layers.length} · ${layer.displayName}`);
      add(name, render([layer]));
      record.output = name;
    }
    return record;
  });
  if (options.arrangement === 'grouped' && records.some((record) => record.state === 'selected')) {
    progress('Exporting visible layers');
    const name = `board.${options.format}`;
    add(name, render(layers));
    for (const record of records) if (record.state === 'selected') record.output = name;
  }
  if (!records.some((record) => record.output))
    throw new Error('No visible resolved layers to export.');
  add(
    'report.json',
    JSON.stringify({ version: 1, worldUnits: 'mm', options, files: records }, null, 2),
  );
  progress('Packing ZIP');
  // Stored output avoids compression latency and has deterministic timestamps; names are unique ASCII.
  return zipSync(files, { level: 0, mtime: new Date(1980, 0, 1) });
}
