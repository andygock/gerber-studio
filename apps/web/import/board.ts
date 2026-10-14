import { freezeGeometry, type GeometryDocument, unionBounds } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import type { BoardDocument, BoardLayer } from '@gerber-studio/shared';
import { type ImportInterpretation, interpretSvgTree, svgTree } from '../artwork/svg';
import { classifyLayer } from './classification';
import { gerberOptions, importLimits } from './config';
import { abortError } from './worker';

// File-like input shared by native picks and archive entries; extraction failures become diagnostic rows.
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

// Admission policy lives in root gerber.config.ts and is validated by import/config.ts.
export { importLimits } from './config';

// Leave a logical processor for the UI and cap simultaneous geometry jobs to bound memory use.
export function importConcurrency(logicalProcessors: number): number {
  return Number.isFinite(logicalProcessors)
    ? Math.max(1, Math.min(4, Math.floor(logicalProcessors) - 1))
    : 2;
}

// Each file gets independent source state and retains its physical coordinates. SVG uses its viewport datum.
// Results retain source order, including rejected rows; cancellation rejects the whole batch.
export async function importFiles(
  files: readonly ImportFile[],
  makeId: () => string,
  firstIndex = 0,
  options: {
    readonly signal?: AbortSignal;
    readonly process?: (
      source: string,
      file: ImportFile,
      index: number,
    ) => Promise<ImportInterpretation & { processingMs?: number }>;
    readonly concurrency?: number;
    readonly onProgress?: (completed: number, total: number, name: string, index: number) => void;
    readonly onSettled?: (completed: number, total: number, index: number) => void;
  } = {},
): Promise<readonly BoardLayer<GeometryDocument>[]> {
  let total = 0;
  const concurrency = options.concurrency ?? 1;
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 4)
    throw new Error('Import concurrency must be an integer from 1 to 4.');
  // Reserve IDs, colours, row capacity and cumulative bytes in source order before
  // any parallel reads. Completion order must not decide which files fit the limits.
  const plans = files.map((file, index) => {
    total += file.size;
    return { file, index, totalBytes: total, id: makeId() };
  });
  let completed = 0,
    next = 0;
  const layers: BoardLayer<GeometryDocument>[] = new Array(files.length);
  const read = async ({
    file,
    index,
    totalBytes,
    id,
  }: (typeof plans)[number]): Promise<BoardLayer<GeometryDocument>> => {
    if (options.signal?.aborted) throw abortError();
    options.onProgress?.(completed, files.length, file.name, index);
    const base = {
      id,
      sourceName: file.name,
      ...(file.archivePath ? { archivePath: file.archivePath } : {}),
      displayName: file.name,
      visible: true,
      opacity: 1,
      colour: colours[(firstIndex + index) % colours.length] ?? '#8ee1bf',
      attributes: {},
      ...classifyLayer(file.name, {}),
      source: '',
      ...(file.name.toLowerCase().endsWith('.svg') ? { sourceFormat: 'svg' as const } : {}),
      sourceUnits: null,
      interpretationOptions: { ...gerberOptions },
      parseResult: null,
      geometry: null,
      boundsMm: null,
    };
    const reject = (code: string, message: string): BoardLayer<GeometryDocument> => ({
      ...base,
      state: 'error',
      diagnostics: [{ severity: 'error', code, message }],
    });
    if (file.failure) return reject('ARCHIVE_FAILED', file.failure);
    else if (
      firstIndex + index >= importLimits.files ||
      file.size > importLimits.bytes ||
      totalBytes > importLimits.totalBytes
    )
      return reject(
        'RESOURCE_LIMIT',
        `Limit: ${importLimits.files} layers, ${importLimits.bytes} bytes per file, ${importLimits.totalBytes} bytes per batch.`,
      );
    else if (/\.(zip|drl|xln|pdf|png|jpg)$/i.test(file.name))
      return reject(
        'UNSUPPORTED_FILE',
        /\.zip$/i.test(file.name)
          ? 'Expand ZIP archives before Gerber interpretation.'
          : 'This file type is not supported.',
      );
    else {
      try {
        const source = await file.text();
        if (options.signal?.aborted) throw abortError();
        // Recheck actual content after reading: declared file size and extension are insufficient validation.
        if (source.length > importLimits.bytes || source.startsWith('PK\x03\x04')) {
          return reject('UNSUPPORTED_FILE', 'Oversized input or ZIP archive.');
        }
        const interpreted = options.process
          ? await options.process(source, file, index)
          : file.name.toLowerCase().endsWith('.svg')
            ? interpretSvgTree(svgTree(source))
            : interpretGerber(source, gerberOptions);
        const { parseResult, diagnostics, geometry, sourceUnits } = interpreted;
        return {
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
        };
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') throw error;
        return reject(
          'READ_FAILED',
          error instanceof Error ? error.message : 'Unable to read this file.',
        );
      }
    }
  };
  // Claim a slot before awaiting; consumers share one cursor but write separate reserved result slots.
  const consume = async () => {
    while (next < plans.length) {
      if (options.signal?.aborted) throw abortError();
      const plan = plans[next++];
      if (!plan) throw new Error('Missing import reservation.');
      layers[plan.index] = await read(plan);
      if (options.signal?.aborted) throw abortError();
      completed++;
      options.onSettled?.(completed, files.length, plan.index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, consume));
  return layers;
}
// Bounds include hidden layers so changing visibility does not redefine the board extent.
export function withLayers(
  layers: readonly BoardLayer<GeometryDocument>[],
): BoardDocument<GeometryDocument> {
  return { ...emptyBoard, layers, boundsMm: unionBounds(layers.map((layer) => layer.boundsMm)) };
}
/** Drop and picker both use this conversion, retaining repeated names and ordering. */
export function selectedFiles(files: ArrayLike<ImportFile>): readonly ImportFile[] {
  return Array.from(files);
}
