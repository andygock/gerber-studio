import { freezeGeometry, type GeometryDocument, unionBounds } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import type { BoardDocument, BoardLayer } from '@gerber-studio/shared';
import { svgInterpretation } from '../artwork/svg';
import type { ImportedSvgLayer } from '../artwork/svg-wasm';
import { layerPalette } from '../layers/colour';
import { classifyLayer } from './classification';
import { artworkBatchByteLimit, gerberOptions, importLimits, maxImportWorkers } from './config';
import type { ImportInterpretation } from './contracts';
import { hasExcellonHeader, interpretExcellon } from './excellon';
import { abortError, type GerberWorkerTiming } from './worker';

// File-like input shared by native picks and archive entries; extraction failures become diagnostic rows.
export interface ImportFile {
  readonly name: string;
  readonly size: number;
  text(): Promise<string>;
  arrayBuffer?(): Promise<ArrayBuffer>;
  readonly archivePath?: string;
  readonly failure?: string;
}

type TimedImportInterpretation = ImportInterpretation & {
  processingMs?: number;
  workerTiming?: GerberWorkerTiming;
  svgLayers?: readonly ImportedSvgLayer[];
};

async function interpretSvg(source: string): Promise<TimedImportInterpretation> {
  const { readSvgWithWasm } = await import('../artwork/svg-wasm');
  const result = await readSvgWithWasm(source, false);
  if (!result.geometry) throw new Error('SVG has no artwork.');
  return {
    ...svgInterpretation(result.geometry, result.diagnostics),
    ...(result.svgLayers && { svgLayers: result.svgLayers }),
  };
}

export const emptyBoard: BoardDocument<GeometryDocument> = {
  id: 'board',
  worldUnits: 'mm',
  layers: [],
  boundsMm: null,
};

// Admission policy lives in root gerber.config.ts and is validated by import/config.ts.
export { importLimits } from './config';

// Leave a logical processor for the UI and cap simultaneous geometry jobs to bound memory use.
export function importConcurrency(
  logicalProcessors: number,
  workers: number = importLimits.workers,
): number {
  const available = Number.isFinite(logicalProcessors)
    ? Math.max(1, Math.min(maxImportWorkers, Math.floor(logicalProcessors) - 1))
    : 2;
  return Math.min(workers, available);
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
    ) => Promise<TimedImportInterpretation>;
    readonly batchTiming?: { readonly requestedAt: number; readonly startedAt: number };
    readonly concurrency?: number;
    readonly onProgress?: (completed: number, total: number, name: string, index: number) => void;
    readonly onSettled?: (completed: number, total: number, index: number) => void;
  } = {},
): Promise<readonly BoardLayer<GeometryDocument>[]> {
  const queuedAt = performance.now();
  let total = 0;
  const concurrency = options.concurrency ?? 1;
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > maxImportWorkers)
    throw new Error(`Import concurrency must be an integer from 1 to ${maxImportWorkers}.`);
  // Reserve IDs, colours, row capacity and cumulative bytes in source order before
  // any parallel reads. Completion order must not decide which files fit the limits.
  const batchByteLimit = artworkBatchByteLimit(files);
  const plans = files.map((file, index) => {
    total += file.size;
    return { file, index, totalBytes: total, id: makeId() };
  });
  let completed = 0,
    next = 0;
  const layers: BoardLayer<GeometryDocument>[] = new Array(files.length);
  const svgLayers: (readonly ImportedSvgLayer[] | undefined)[] = new Array(files.length);
  const read = async ({
    file,
    index,
    totalBytes,
    id,
  }: (typeof plans)[number]): Promise<BoardLayer<GeometryDocument>> => {
    if (options.signal?.aborted) throw abortError();
    const startedAt = performance.now();
    options.onProgress?.(completed, files.length, file.name, index);
    const svg = /\.svg$/i.test(file.name);
    const byteLimit = svg ? importLimits.svgBytes : importLimits.bytes;
    const base = {
      id,
      sourceName: file.name,
      ...(file.archivePath ? { archivePath: file.archivePath } : {}),
      displayName: file.name,
      visible: true,
      opacity: 1,
      colour: layerPalette[(firstIndex + index) % layerPalette.length] ?? '#8ee1bf',
      attributes: {},
      ...classifyLayer(file.name, {}),
      source: '',
      ...(svg ? { sourceFormat: 'svg' as const } : {}),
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
    if (firstIndex + index >= importLimits.files)
      return reject(
        'RESOURCE_LIMIT',
        `This file would occupy layer ${firstIndex + index + 1} (layer limit ${importLimits.files}).`,
      );
    if (file.size > byteLimit)
      return reject(
        'RESOURCE_LIMIT',
        `File size is ${file.size} bytes (per-file limit ${byteLimit} bytes).`,
      );
    if (totalBytes > batchByteLimit)
      return reject(
        'RESOURCE_LIMIT',
        `Batch size through this file is ${totalBytes} bytes (batch limit ${batchByteLimit} bytes).`,
      );
    if (/\.(zip|pdf|png|jpg)$/i.test(file.name))
      return reject(
        'UNSUPPORTED_FILE',
        /\.zip$/i.test(file.name)
          ? 'Expand ZIP archives before Gerber interpretation.'
          : 'This file type is not supported.',
      );
    else {
      try {
        let source: string;
        if (file.arrayBuffer) {
          const bytes = await file.arrayBuffer();
          if (options.signal?.aborted) throw abortError();
          if (bytes.byteLength > byteLimit)
            return reject(
              'RESOURCE_LIMIT',
              `Source length is ${bytes.byteLength} bytes (per-file limit ${byteLimit} bytes).`,
            );
          if (bytes.byteLength >= 4 && new DataView(bytes).getUint32(0) === 0x504b0304)
            return reject('UNSUPPORTED_FILE', 'Expand ZIP archives before Gerber interpretation.');
          // File.text() can silently substitute invalid UTF-8 in artwork and live SVG text.
          try {
            source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
          } catch {
            return reject('INVALID_ENCODING', 'Invalid UTF-8 source.');
          }
        } else source = await file.text();
        if (options.signal?.aborted) throw abortError();
        // Recheck actual content after reading: declared file size and extension are insufficient validation.
        if (source.length > byteLimit)
          return reject(
            'RESOURCE_LIMIT',
            `Decoded source length is ${source.length} UTF-16 code units (limit ${byteLimit}).`,
          );
        if (source.startsWith('PK\x03\x04'))
          return reject('UNSUPPORTED_FILE', 'Expand ZIP archives before Gerber interpretation.');
        const readAt = performance.now();
        const interpreted: TimedImportInterpretation = options.process
          ? await options.process(source, file, index)
          : svg
            ? await interpretSvg(source)
            : hasExcellonHeader(source)
              ? interpretExcellon(source)
              : interpretGerber(source, gerberOptions);
        const processedAt = performance.now();
        const { parseResult, diagnostics, geometry, sourceUnits } = interpreted;
        const drill = interpreted.sourceFormat === 'excellon';
        const processLabel = drill ? 'Process NC drill' : svg ? 'Process SVG' : 'Process Gerber';
        const filenameAdvisory = geometry && parseResult && !/\.gbr$/i.test(file.name);
        const layer: BoardLayer<GeometryDocument> = {
          ...base,
          source,
          sourceUnits,
          parseResult,
          diagnostics: filenameAdvisory
            ? [
                ...diagnostics,
                {
                  severity: 'info',
                  code: 'GERBER_FILENAME',
                  message: 'Use the .gbr extension for Gerber fabrication files.',
                },
              ]
            : diagnostics,
          attributes: Object.freeze(
            Object.fromEntries(
              Object.entries(interpreted.fileAttributes).map(([name, fields]) => [
                name,
                Object.freeze([...fields]),
              ]),
            ),
          ),
          ...(drill
            ? {
                sourceFormat: 'excellon',
                classification: 'NC drill',
                classificationSource: 'content',
              }
            : classifyLayer(file.name, interpreted.fileAttributes)),
          objectMetadata: interpreted.objects,
          geometry: geometry ? freezeGeometry(geometry) : null,
          boundsMm: geometry?.boundsMm ?? null,
          state: geometry ? 'ready' : 'error',
          ...(typeof interpreted.processingMs === 'number'
            ? { processingMs: interpreted.processingMs }
            : {}),
        };
        if (!geometry) return layer;
        const finishedAt = performance.now();
        svgLayers[index] = interpreted.svgLayers;
        const { batchTiming } = options;
        const requestedAt = batchTiming?.requestedAt ?? queuedAt;
        const phases = [
          ...(batchTiming
            ? [
                { label: 'Batch queue', durationMs: batchTiming.startedAt - requestedAt },
                { label: 'Batch preparation', durationMs: queuedAt - batchTiming.startedAt },
              ]
            : []),
          { label: 'File queue', durationMs: startedAt - queuedAt },
          { label: 'Read and decode', durationMs: readAt - startedAt },
        ];
        const worker = interpreted.workerTiming;
        if (worker && layer.processingMs !== undefined) {
          // Worker and page clocks can have different precision, so keep boundaries ordered.
          const readyAt = Math.min(processedAt, Math.max(readAt, worker.readyAt));
          const workerFinished = Math.min(processedAt, Math.max(readyAt, worker.finishedAt));
          const workerStarted = Math.max(readyAt, workerFinished - layer.processingMs);
          phases.push(
            { label: 'Worker startup', durationMs: readyAt - readAt },
            { label: 'Send source', durationMs: workerStarted - readyAt },
            { label: processLabel, durationMs: workerFinished - workerStarted },
            { label: 'Receive result', durationMs: processedAt - workerFinished },
          );
        } else {
          phases.push({
            label: processLabel,
            durationMs: processedAt - readAt,
          });
        }
        phases.push({ label: 'Prepare layer', durationMs: finishedAt - processedAt });
        return { ...layer, loadTiming: { totalMs: finishedAt - requestedAt, phases } };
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
  const expanded: BoardLayer<GeometryDocument>[] = [];
  for (const [index, layer] of layers.entries()) {
    const groups = svgLayers[index];
    if (!groups?.length) {
      expanded.push(layer);
      continue;
    }
    // Keep the file-order reservations for the rest of the batch. All groups from one SVG are admitted together.
    const remaining = Math.min(
      layers.length - index - 1,
      importLimits.files - firstIndex - index - 1,
    );
    if (firstIndex + expanded.length + groups.length + remaining > importLimits.files) {
      expanded.push({
        ...layer,
        geometry: null,
        boundsMm: null,
        state: 'error',
        diagnostics: [
          {
            severity: 'error',
            code: 'RESOURCE_LIMIT',
            message: 'The board SVG layer group exceeds the remaining layer capacity.',
          },
        ],
      });
      continue;
    }
    for (const [groupIndex, group] of groups.entries()) {
      expanded.push({
        ...layer,
        ...group,
        id: groupIndex ? makeId() : layer.id,
        boundsMm: group.geometry.boundsMm,
      });
    }
  }
  return expanded;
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
