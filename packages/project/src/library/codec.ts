import { strToU8, zipSync } from 'fflate';
import {
  radiusInvertedHomePlateShape,
  radiusInvertedHomePlateThreeArcShape,
} from '../artwork/stencil-directional.js';
import { extractZip } from '../import/zip.js';
import {
  type ApertureLibrary,
  boundedLibraryJson,
  libraryLimits,
  validateLibrary,
} from './model.js';

const decoder = new TextDecoder('utf-8', { fatal: true });
const capabilities = [
  'local-mm-contours-v1',
  'geometry-rules-v1',
  'dcode-rules-v1',
  'stencil-templates-v1',
  'stencil-template-facing-v1',
  'stencil-proportions-v1',
  'stencil-mixed-units-v1',
  'stencil-radius-inverted-home-plate-v1',
  'stencil-radius-inverted-home-plate-3-arcs-v1',
  'stencil-radius-inverted-parameters-v1',
  'stencil-shape-reduction-first-v1',
  'stencil-shape-target-coverage-v1',
  'stencil-pane-coverage-lock-v1',
  'stencil-grid-coverage-solve-v1',
];
// Older readers would otherwise initialise a saved outward recipe with their default facing.
function usesTemplateFacing(library: ApertureLibrary): boolean {
  return library.entries.some((entry) =>
    entry.revisions.some(({ stencil }) => stencil?.facing !== undefined),
  );
}
function usesGridCoverageSolve(library: ApertureLibrary): boolean {
  return library.entries.some((entry) =>
    entry.revisions.some(
      ({ stencil }) => stencil?.edit.kind === 'grid' && stencil.edit.coverageSolve !== undefined,
    ),
  );
}
function usesPaneCoverageLock(library: ApertureLibrary): boolean {
  return library.entries.some((entry) =>
    entry.revisions.some(
      ({ stencil }) => stencil?.edit.kind === 'panes' && stencil.edit.coverageLock !== undefined,
    ),
  );
}
function usesShapeSetting(
  library: ApertureLibrary,
  key: 'radiusInverted' | 'reductionFirstPercent' | 'shapeCoverage',
): boolean {
  return library.entries.some((entry) =>
    entry.revisions.some(
      ({ stencil }) => stencil?.edit.kind === 'shape' && stencil.edit[key] !== undefined,
    ),
  );
}
function usesShape(library: ApertureLibrary, shape: string): boolean {
  return library.entries.some((entry) =>
    entry.revisions.some(
      ({ stencil }) => stencil?.edit.kind === 'shape' && stencil.edit.shape === shape,
    ),
  );
}
async function hash(bytes: Uint8Array): Promise<string> {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes))),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
}
// Independent JSON records are the durable contract; ZIP compression and IndexedDB are replaceable adapters.
export async function encodeLibrary(library: ApertureLibrary): Promise<Uint8Array> {
  validateLibrary(library);
  const records = strToU8(JSON.stringify(library));
  if (records.length > libraryLimits.entry) throw new Error('Library exceeds backup size limit.');
  const manifest = {
    format: 'gerber-studio-aperture-library',
    major: 1,
    minor: 0,
    units: 'mm',
    axis: 'Y-up',
    required: capabilities.filter(
      (c) =>
        (c !== 'stencil-template-facing-v1' || usesTemplateFacing(library)) &&
        (c !== 'stencil-proportions-v1' ||
          JSON.stringify(library).includes('"dimensionUnits":"percent"')) &&
        (c !== 'stencil-mixed-units-v1' ||
          library.entries.some((entry) =>
            entry.revisions.some((revision) => revision.stencil?.edit.mixedUnits !== undefined),
          )) &&
        (c !== 'stencil-radius-inverted-home-plate-v1' ||
          usesShape(library, radiusInvertedHomePlateShape)) &&
        (c !== 'stencil-radius-inverted-home-plate-3-arcs-v1' ||
          usesShape(library, radiusInvertedHomePlateThreeArcShape)) &&
        (c !== 'stencil-radius-inverted-parameters-v1' ||
          usesShapeSetting(library, 'radiusInverted')) &&
        (c !== 'stencil-shape-reduction-first-v1' ||
          usesShapeSetting(library, 'reductionFirstPercent')) &&
        (c !== 'stencil-shape-target-coverage-v1' || usesShapeSetting(library, 'shapeCoverage')) &&
        (c !== 'stencil-pane-coverage-lock-v1' || usesPaneCoverageLock(library)) &&
        (c !== 'stencil-grid-coverage-solve-v1' || usesGridCoverageSolve(library)) &&
        (c !== 'dcode-rules-v1' || library.rules.some((r) => r.dcode)) &&
        (c !== 'stencil-templates-v1' ||
          library.entries.some((e) => e.revisions.some((r) => r.stencil))),
    ),
    members: { 'records.json': await hash(records) },
  };
  const bytes = zipSync({
    'manifest.json': strToU8(JSON.stringify(manifest)),
    'records.json': records,
  });
  if (bytes.length > libraryLimits.compressed)
    throw new Error('Library exceeds compressed backup limit.');
  return bytes;
}
export async function decodeLibrary(bytes: Uint8Array): Promise<ApertureLibrary> {
  const files = new Map(extractZip(bytes, undefined, libraryLimits).map((f) => [f.name, f.bytes]));
  const header = files.get('manifest.json'),
    records = files.get('records.json');
  if (!header || !records || files.size !== 2)
    throw new Error('Library backup members are missing or unsupported.');
  const manifest = JSON.parse(decoder.decode(header));
  boundedLibraryJson(manifest);
  // First release is v1. Future migrations must be explicit; do not guess at unknown geometry semantics.
  if (
    manifest.format !== 'gerber-studio-aperture-library' ||
    manifest.major !== 1 ||
    !Number.isSafeInteger(manifest.minor) ||
    manifest.minor < 0 ||
    manifest.units !== 'mm' ||
    manifest.axis !== 'Y-up' ||
    !Array.isArray(manifest.required) ||
    manifest.required.some((v: string) => !capabilities.includes(v))
  )
    throw new Error('Unsupported library format or required capability.');
  if (manifest.members?.['records.json'] !== (await hash(records)))
    throw new Error('Library checksum mismatch.');
  const library = validateLibrary(JSON.parse(decoder.decode(records)));
  if (library.rules.some((r) => r.dcode) && !manifest.required.includes('dcode-rules-v1'))
    throw new Error('D-code rules require their capability flag.');
  if (
    library.entries.some((e) => e.revisions.some((r) => r.stencil)) &&
    !manifest.required.includes('stencil-templates-v1')
  )
    throw new Error('Stencil templates require their capability flag.');
  if (
    JSON.stringify(library).includes('"dimensionUnits":"percent"') &&
    !manifest.required.includes('stencil-proportions-v1')
  )
    throw new Error('Proportional stencil recipes require their capability flag.');
  if (
    library.entries.some((entry) =>
      entry.revisions.some((revision) => revision.stencil?.edit.mixedUnits !== undefined),
    ) &&
    !manifest.required.includes('stencil-mixed-units-v1')
  )
    throw new Error('Mixed stencil recipes require their capability flag.');
  if (
    usesShape(library, radiusInvertedHomePlateShape) &&
    !manifest.required.includes('stencil-radius-inverted-home-plate-v1')
  )
    throw new Error('Radius Inverted Home Plate recipes require their capability flag.');
  if (
    usesShape(library, radiusInvertedHomePlateThreeArcShape) &&
    !manifest.required.includes('stencil-radius-inverted-home-plate-3-arcs-v1')
  )
    throw new Error('Three-arc Radius Inverted Home Plate recipes require their capability flag.');
  if (
    usesShapeSetting(library, 'radiusInverted') &&
    !manifest.required.includes('stencil-radius-inverted-parameters-v1')
  )
    throw new Error('Adjustable Radius Inverted Home Plate recipes require their capability flag.');
  if (
    usesShapeSetting(library, 'reductionFirstPercent') &&
    !manifest.required.includes('stencil-shape-reduction-first-v1')
  )
    throw new Error('Reduction-first shape recipes require their capability flag.');
  if (
    usesShapeSetting(library, 'shapeCoverage') &&
    !manifest.required.includes('stencil-shape-target-coverage-v1')
  )
    throw new Error('Target coverage shape recipes require their capability flag.');
  if (usesTemplateFacing(library) && !manifest.required.includes('stencil-template-facing-v1'))
    throw new Error('Stencil recipe facing requires its capability flag.');
  if (usesPaneCoverageLock(library) && !manifest.required.includes('stencil-pane-coverage-lock-v1'))
    throw new Error('Locked pane coverage recipes require their capability flag.');
  if (
    usesGridCoverageSolve(library) &&
    !manifest.required.includes('stencil-grid-coverage-solve-v1')
  )
    throw new Error('Automatic grid coverage recipes require their capability flag.');
  return library;
}
