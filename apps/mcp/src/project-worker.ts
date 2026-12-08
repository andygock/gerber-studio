import { randomUUID } from 'node:crypto';
import { parentPort, workerData } from 'node:worker_threads';
import { resolveExposures } from '@gerber-studio/geometry';
import { freezeDrawings, replayDrawings } from '@gerber-studio/project/artwork/drawing';
import { newArtworkLayer } from '@gerber-studio/project/artwork/new-layer';
import { importLimits } from '@gerber-studio/project/import/config';
import {
  decodeProject,
  encodeProject,
  type ProjectSnapshot,
} from '@gerber-studio/project/project/codec';
import type { DrawingPrimitive } from '@gerber-studio/shared';
import { previewApertureEdit } from './aperture-edit.js';
import { findApertures, inspectApertures } from './apertures.js';
import { findLibraryEntries } from './library.js';
import { type Layer, measurements } from './measurements.js';
import type { ApertureEdit, ApertureFilters, DrawingEdit, LibrarySearch } from './schema.js';

function previewDrawing(layers: readonly Pick<Layer, 'colour'>[], edit: DrawingEdit) {
  if (layers.length >= importLimits.files)
    throw new Error('The project layer limit has been reached.');
  const base = resolveExposures([]);
  const primitive: DrawingPrimitive =
    edit.kind === 'create_rectangle'
      ? {
          kind: 'rectangle',
          origin: edit.originMm,
          width: edit.widthMm,
          height: edit.heightMm,
          angle: 0,
        }
      : { kind: 'circle', centre: edit.centreMm, radius: edit.radiusMm };
  const drawingId = randomUUID();
  const drawings = freezeDrawings([{ id: drawingId, enabled: true, polarity: 'dark', primitive }]);
  const geometry = replayDrawings(base, drawings);
  if (!geometry.components || geometry.areaMm2 <= 0)
    throw new Error('The drawing is too small to resolve positive artwork.');
  const layer = {
    ...newArtworkLayer(
      randomUUID(),
      edit.layerName ?? (edit.kind === 'create_rectangle' ? 'Rectangle' : 'Circle'),
      geometry,
      layers,
    ),
    drawingBase: base,
    drawings,
  };
  return {
    layer,
    summary: {
      affected: { layerId: layer.id, drawingId },
      before: measurements(null),
      after: measurements(geometry),
      warnings: [],
    },
  };
}

export type Jobs = {
  decode: { input: Uint8Array<ArrayBuffer>; output: ProjectSnapshot };
  encode: { input: ProjectSnapshot; output: Uint8Array<ArrayBuffer> };
  apertures: {
    input: { layer: Layer; offset: number };
    output: ReturnType<typeof inspectApertures>;
  };
  drawing: {
    input: {
      layers: readonly Pick<Layer, 'colour'>[];
      edit: DrawingEdit;
    };
    output: ReturnType<typeof previewDrawing>;
  };
  'find-apertures': {
    input: { layer: Layer; filters: ApertureFilters; offset: number };
    output: ReturnType<typeof findApertures>;
  };
  'search-library': {
    input: { bytes: Uint8Array<ArrayBuffer>; search: Omit<LibrarySearch, 'path'> };
    output: Awaited<ReturnType<typeof findLibraryEntries>>;
  };
  'aperture-edit': {
    input: { layer: Layer; edit: ApertureEdit; bytes?: Uint8Array<ArrayBuffer> };
    output: Awaited<ReturnType<typeof previewApertureEdit>>;
  };
};
export type Job = { [K in keyof Jobs]: { kind: K; input: Jobs[K]['input'] } }[keyof Jobs];
export type Reply<T> = { result: T } | { error: string };

async function run(job: Job) {
  switch (job.kind) {
    case 'decode':
      return decodeProject(job.input);
    case 'encode': {
      const bytes = await encodeProject(job.input);
      // Check the finished archive with the same admission path used by both project readers.
      await decodeProject(bytes);
      return bytes;
    }
    case 'apertures':
      return inspectApertures(job.input.layer, job.input.offset);
    case 'drawing':
      return previewDrawing(job.input.layers, job.input.edit);
    case 'find-apertures':
      return findApertures(job.input.layer, job.input.filters, job.input.offset);
    case 'search-library':
      return findLibraryEntries(job.input.bytes, job.input.search);
    case 'aperture-edit':
      return previewApertureEdit(job.input.layer, job.input.edit, job.input.bytes);
  }
}

const port = parentPort;
if (!port) throw new Error('The project worker requires a parent port.');
try {
  const result = await run(workerData as Job);
  port.postMessage({ result }, result instanceof Uint8Array ? [result.buffer] : []);
} catch (error) {
  port.postMessage({ error: error instanceof Error ? error.message : 'Project operation failed.' });
}
