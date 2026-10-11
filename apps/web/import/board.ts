import { freezeGeometry, type GeometryDocument, unionBounds } from '@gerber-studio/geometry';
import { type Interpretation, interpretGerber } from '@gerber-studio/gerber-interpreter';
import type { BoardDocument, BoardLayer } from '@gerber-studio/shared';
import { classifyLayer } from './classification';
import { gerberOptions } from './config';
import { abortError } from './worker';

export interface ImportFile {
  readonly name: string;
  readonly size: number;
  text(): Promise<string>;
  arrayBuffer?(): Promise<ArrayBuffer>;
  readonly archivePath?: string;
  readonly failure?: string;
}
export const emptyBoard: BoardDocument<GeometryDocument> = {
  id: 'board',
  worldUnits: 'mm',
  layers: [],
  boundsMm: null,
};
const colours = ['#8ee1bf', '#e5bc74', '#8ab6ed', '#e49bc8', '#c6b7ed'];
export const importLimits = { files: 32, bytes: 1_000_000, totalBytes: 8_000_000 } as const;

export async function importFiles(
  files: readonly ImportFile[],
  makeId: () => string,
  firstIndex = 0,
  options: {
    readonly signal?: AbortSignal;
    readonly process?: (source: string) => Promise<Interpretation & { processingMs?: number }>;
    readonly onProgress?: (completed: number, total: number, name: string) => void;
  } = {},
): Promise<readonly BoardLayer<GeometryDocument>[]> {
  let total = 0;
  const layers: BoardLayer<GeometryDocument>[] = [];
  for (const file of files) {
    if (options.signal?.aborted) throw abortError();
    options.onProgress?.(layers.length, files.length, file.name);
    const id = makeId();
    const base = {
      id,
      sourceName: file.name,
      ...(file.archivePath ? { archivePath: file.archivePath } : {}),
      displayName: file.name,
      visible: true,
      opacity: 1,
      colour: colours[(firstIndex + layers.length) % colours.length] ?? '#8ee1bf',
      attributes: {},
      ...classifyLayer(file.name, {}),
      source: '',
      sourceUnits: null,
      parseResult: null,
      geometry: null,
      boundsMm: null,
    };
    total += file.size;
    const reject = (code: string, message: string): BoardLayer<GeometryDocument> => ({
      ...base,
      state: 'error',
      diagnostics: [{ severity: 'error', code, message }],
    });
    if (file.failure) layers.push(reject('ARCHIVE_FAILED', file.failure));
    else if (
      firstIndex + layers.length >= importLimits.files ||
      file.size > importLimits.bytes ||
      total > importLimits.totalBytes
    )
      layers.push(reject('RESOURCE_LIMIT', 'Limit: 32 layers, 1 MB per file, 8 MB per batch.'));
    else if (/\.(zip|drl|xln|pdf|png|jpg)$/i.test(file.name))
      layers.push(
        reject(
          'UNSUPPORTED_FILE',
          /\.zip$/i.test(file.name)
            ? 'Expand ZIP archives before Gerber interpretation.'
            : 'This file type is not supported.',
        ),
      );
    else {
      try {
        const source = await file.text();
        if (options.signal?.aborted) throw abortError();
        if (source.length > importLimits.bytes || source.startsWith('PK\x03\x04')) {
          layers.push(reject('UNSUPPORTED_FILE', 'Oversized input or ZIP archive.'));
          continue;
        }
        const interpreted = options.process
          ? await options.process(source)
          : interpretGerber(source, gerberOptions);
        const { parseResult, diagnostics, geometry, sourceUnits } = interpreted;
        layers.push({
          ...base,
          source,
          sourceUnits,
          parseResult,
          diagnostics,
          attributes: Object.freeze(
            Object.fromEntries(
              Object.entries(interpreted.fileAttributes).map(([name, fields]) => [
                name,
                Object.freeze([...fields]),
              ]),
            ),
          ),
          ...classifyLayer(file.name, interpreted.fileAttributes),
          objectMetadata: interpreted.objects,
          geometry: geometry ? freezeGeometry(geometry) : null,
          boundsMm: geometry?.boundsMm ?? null,
          state: geometry ? 'ready' : 'error',
          ...('processingMs' in interpreted && typeof interpreted.processingMs === 'number'
            ? { processingMs: interpreted.processingMs }
            : {}),
        });
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') throw error;
        layers.push(reject('READ_FAILED', 'Unable to read this file.'));
      }
    }
  }
  return layers;
}
export function withLayers(
  layers: readonly BoardLayer<GeometryDocument>[],
): BoardDocument<GeometryDocument> {
  return { ...emptyBoard, layers, boundsMm: unionBounds(layers.map((layer) => layer.boundsMm)) };
}
/** Drop and picker both use this conversion, retaining repeated names and ordering. */
export function selectedFiles(files: ArrayLike<ImportFile>): readonly ImportFile[] {
  return Array.from(files);
}
