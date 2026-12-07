import type { GeometryDocument } from '@gerber-studio/geometry';
import {
  type InterpretationOptions,
  validateInterpretationOptions,
} from '@gerber-studio/gerber-interpreter';
import { parseGerber } from '@gerber-studio/gerber-parser';
import type { ArtworkReplacement, BoardDocument, BoardLayer } from '@gerber-studio/shared';
import { strToU8, zipSync } from 'fflate';
import { freezeDrawings } from '../artwork/drawing';
import {
  isDirectionalShape,
  radiusInvertedHomePlateShape,
  radiusInvertedHomePlateThreeArcShape,
} from '../artwork/stencil-directional';
import { validateStencilModification } from '../artwork/stencil-modifications';
import { validateStencilBatch } from '../artwork/stencil-rules';
import type { ApertureEdit } from '../artwork/stencil-shapes';
import type { PdfPrintSettings } from '../export/PdfSettingsFields';
import { withLayers } from '../import/board';
import { gerberOptions, importLimits, projectLimits } from '../import/config';
import { extractZip, inspectZip } from '../import/zip';
import { type DcodeSettings, dcodeTargets } from '../library/dcodes';
import type { CentroidSet } from '../pick-and-place/model';
import { validManifest, validRecipe } from './dist/validators.cjs';
import { validateDocument } from './geometry-admission';
import { type ProjectView, restorePins } from './pins';

// Expanded byte/node budgets, rather than compression ratio alone, bound highly repetitive artwork.
// Limits apply symmetrically so every successfully saved project can be opened by this codec.
// Archive policy is configured in gerber.config.ts; original sources share import admission limits.
export { projectLimits } from '../import/config';
export { validateDocument } from './geometry-admission';
export type { ProjectPin, ProjectView } from './pins';

const projectArchiveLimits = {
  ...projectLimits,
  // An original SVG has its own interchange limit. Other project members retain their entry cap.
  entry: (name: string) =>
    /^sources\/[a-f0-9]{64}\.svg$/.test(name) ? importLimits.svgBytes : projectLimits.entry,
};

const features = [
  'canonical-geometry-v1',
  'replacement-recipes-v1',
  'vector-replacement-sources-v1',
  'vector-layer-sources-v1',
  'excellon-layer-sources-v1',
  'editable-drawings-v1',
  'rectangular-arrays-v1',
  'polar-arrays-v1',
  'drawing-booleans-v1',
  'library-pattern-snapshots-v1',
  'dcode-flash-replay-v1',
  'dxf-boundary-selection-v1',
  'dxf-header-units-v1',
  'stencil-modifications-v1',
  'stencil-shapes-v1',
  'stencil-proportions-v1',
  'stencil-mixed-units-v1',
  'stencil-pairs-v1',
  'stencil-directional-v1',
  'stencil-radius-inverted-home-plate-v1',
  'stencil-radius-inverted-home-plate-3-arcs-v1',
  'stencil-radius-inverted-parameters-v1',
  'stencil-shape-reduction-first-v1',
  'stencil-shape-target-coverage-v1',
  'stencil-pane-coverage-lock-v1',
  'stencil-grid-coverage-solve-v1',
  'stencil-grids-v1',
  'stencil-analysis-profiles-v1',
  'stencil-template-snapshots-v1',
  'stencil-rule-batches-v1',
  'stencil-manufacturing-notes-v1',
  'pick-and-place-centroids-v1',
];
type Layer = BoardLayer<GeometryDocument>;
export interface ProjectSettings {
  svgMode: 'artwork' | 'outlines';
  svgUnits: 'mm' | 'in';
  dxfMode: 'outlines' | 'filled';
  dxfUnits: 'mm' | 'in';
  pdf: PdfPrintSettings;
  batchFormat: 'svg' | 'dxf' | 'pdf' | 'gbr';
  arrangement: 'individual' | 'grouped';
}
export interface ProjectSnapshot {
  board: BoardDocument<GeometryDocument>;
  selected: string | null;
  settings: ProjectSettings;
  viewer: ProjectView;
  centroidSets?: readonly CentroidSet[];
  interpretationOptions: InterpretationOptions;
  // Retain extension fields from an opened v1 manifest on subsequent saves, without using them as state.
  extras?: Record<string, unknown>;
}
type StoredReplacement = Omit<
  ArtworkReplacement<GeometryDocument>,
  'removalMask' | 'inserted' | 'inputGeometry'
> & { removalMask: string; inserted: string; inputGeometry: string };
type StoredLayer = Omit<
  Layer,
  | 'source'
  | 'geometry'
  | 'artworkReplacementBase'
  | 'drawingBase'
  | 'artworkReplacements'
  | 'parseResult'
  | 'boundsMm'
  | 'loadTiming'
  | 'processingMs'
> & {
  source: string;
  geometry: string | null;
  artworkReplacementBase?: string | null;
  drawingBase?: string | null;
  artworkReplacements: readonly StoredReplacement[];
};
interface Manifest {
  format: string;
  version: number;
  worldUnits: string;
  axis: string;
  requiredFeatures: string[];
  layers: StoredLayer[];
  selected: string | null;
  settings: ProjectSettings;
  viewer: ProjectView;
  centroidSets?: readonly CentroidSet[];
  interpretationOptions: InterpretationOptions;
  extensions: Record<string, unknown>;
}
const decoder = new TextDecoder('utf-8', { fatal: true });
function fail(message: string): never {
  throw new Error(message);
}
type JsonContext =
  | 'manifest'
  | 'layers'
  | 'layer'
  | 'records'
  | 'record'
  | 'attributes'
  | 'geometry'
  | 'operations'
  | 'operation';
function childContext(context: JsonContext | undefined, key: string): JsonContext | undefined {
  if (context === 'manifest' && key === 'layers') return 'layers';
  if (context === 'layers') return 'layer';
  if (context === 'layer' && key === 'attributes') return 'attributes';
  if (context === 'layer' && key === 'objectMetadata') return 'records';
  if (context === 'geometry' && key === 'gerberAnchors') return 'records';
  if (context === 'geometry' && key === 'sourceOperations') return 'operations';
  if (context === 'operations') return 'operation';
  if (context === 'operation' && key === 'metadata') return 'record';
  if (context === 'records') return 'record';
  if (context === 'record' && key === 'contained') return 'records';
  if (context === 'record' && ['apertureAttributes', 'objectAttributes'].includes(key))
    return 'attributes';
}

// Attribute names are source data in these dictionaries. Other objects, including unknown
// extensions, still reject prototype keys. Never assign an untrusted key to another object.
function boundedJson(value: unknown, root?: JsonContext): void {
  const nodeLimit = root === 'geometry' ? 4_700_000 : 2_000_000;
  let nodes = 0;
  let characters = 0;
  const charge = (length: number) => {
    characters += length;
    if (characters > projectLimits.entry) fail('Project JSON exceeds its entry size limit.');
  };
  const visit = (item: unknown, depth: number, context?: JsonContext) => {
    if (++nodes > nodeLimit || depth > 64) fail('Project JSON exceeds structural limits.');
    if (typeof item === 'number' && !Number.isFinite(item))
      fail('Project contains a non-finite number.');
    if (typeof item === 'string') charge(item.length);
    if (item && typeof item === 'object')
      for (const [key, child] of Object.entries(item)) {
        if (!Array.isArray(item)) charge(key.length);
        if (
          (key === '__proto__' || key === 'constructor' || key === 'prototype') &&
          (context !== 'attributes' ||
            !Array.isArray(child) ||
            child.length > 1000 ||
            !child.every(
              (field) => typeof field === 'string' && field.length <= importLimits.bytes,
            ))
        )
          fail('Unsafe project JSON key.');
        visit(child, depth + 1, childContext(context, key));
      }
  };
  visit(value, 0, root);
}
function readJson(bytes: Uint8Array, root?: JsonContext): unknown {
  const value: unknown = JSON.parse(decoder.decode(bytes));
  boundedJson(value, root);
  return value;
}
// A JavaScript string uses at most two bytes per UTF-16 code unit. Use the same conservative
// charge on save and open, independent of the engine's string compression and the ZIP ratio.
function chargeRecipe(previous: number, serialised: string): number {
  const total = previous + 2 * serialised.length;
  if (total > projectLimits.total)
    fail('Hydrated replacement recipes exceed the project memory limit.');
  return total;
}
async function digest(bytes: Uint8Array): Promise<string> {
  const result = await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes));
  return Array.from(new Uint8Array(result), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
function validateHeader(value: unknown): asserts value is Manifest {
  if (!value || typeof value !== 'object') fail('Missing project manifest.');
  const header = value as Partial<Manifest>;
  if (header.format !== 'gerber-studio-project')
    fail('This archive is not a Gerber Studio project.');
  // Version 1 is the first format. Add explicit old-version migrations here when introducing v2.
  if (header.version !== 1) fail(`Unsupported project format version ${String(header.version)}.`);
  if (!validManifest(value))
    fail(
      `Invalid project manifest: ${validManifest.errors?.[0]?.instancePath || '/'} ${validManifest.errors?.[0]?.message}.`,
    );
  if (header.requiredFeatures?.some((feature) => !features.includes(feature)))
    fail('Project requires features this application does not support.');
  if (header.centroidSets?.length) {
    if (!header.requiredFeatures?.includes('pick-and-place-centroids-v1'))
      fail('Pick and place files require their capability flag.');
    if (new Set(header.centroidSets.map(({ id }) => id)).size !== header.centroidSets.length)
      fail('Duplicate saved centroid file ID.');
  }
  validateInterpretationOptions(header.interpretationOptions);
}
// Saved override indices are meaningful only against their embedded original source-operation baseline.
function validateDcodeRecipe(value: unknown, base: GeometryDocument): void {
  const settings = value as DcodeSettings;
  const target = dcodeTargets(base).find((t) => t.key === settings.key);
  const available = new Set(target?.indices);
  if (
    base.negativeImage ||
    !target ||
    settings.indices.some((i) => !available.has(i)) ||
    new Set(settings.indices).size !== settings.indices.length ||
    (target.unsupported && !settings.flashesOnly)
  )
    fail('Invalid saved D-code occurrence references.');
}
// Batch templates carry the same edit parameters as single operations. Only the edit itself can
// require these flags; extension fields and embedded source text have no replay semantics.
function collectEditFeatures(edit: ApertureEdit, required: Set<string>): void {
  if ('dimensionUnits' in edit && edit.dimensionUnits === 'percent')
    required.add('stencil-proportions-v1');
  if (edit.mixedUnits) required.add('stencil-mixed-units-v1');
  if (edit.kind === 'panes' && edit.coverageLock) required.add('stencil-pane-coverage-lock-v1');
  if (edit.kind === 'grid' && edit.coverageSolve) required.add('stencil-grid-coverage-solve-v1');
  if (edit.kind !== 'shape') return;
  if (edit.shape === radiusInvertedHomePlateShape)
    required.add('stencil-radius-inverted-home-plate-v1');
  if (edit.shape === radiusInvertedHomePlateThreeArcShape)
    required.add('stencil-radius-inverted-home-plate-3-arcs-v1');
  if (edit.radiusInverted) required.add('stencil-radius-inverted-parameters-v1');
  if (edit.reductionFirstPercent !== undefined) required.add('stencil-shape-reduction-first-v1');
  if (edit.shapeCoverage) required.add('stencil-shape-target-coverage-v1');
}

// The source asset and edit parameters can be shared, but occurrence IDs belong to each operation's
// input geometry. Keep ownership validation available on cache hits without retaining the source.
function inspectRecipe(
  recipe: Record<string, unknown>,
  base: GeometryDocument,
  required: Set<string>,
) {
  if (!validRecipe(recipe)) fail('Invalid saved replacement recipe.');
  const { stencil, stencilBatch, libraryDcode } = recipe;
  if (stencil !== undefined) {
    validateStencilModification(stencil, base);
    required.add('stencil-modifications-v1');
    collectEditFeatures(stencil.edit, required);
    if (stencil.pairing) required.add('stencil-pairs-v1');
    if (stencil.frame || ['shape', 'target'].includes(stencil.edit.kind))
      required.add('stencil-shapes-v1');
    if (
      stencil.directions ||
      (stencil.edit.kind === 'shape' &&
        (stencil.edit.flipX || isDirectionalShape(stencil.edit.shape)))
    )
      required.add('stencil-directional-v1');
    if (stencil.copper || stencil.edit.kind === 'grid') required.add('stencil-grids-v1');
    if (stencil.profile) required.add('stencil-analysis-profiles-v1');
    if (stencil.preset) required.add('stencil-template-snapshots-v1');
    if (stencil.manufacturing) required.add('stencil-manufacturing-notes-v1');
    for (const pair of stencil.copper ?? []) validateDocument(pair.geometry);
    if (stencil.edit.kind === 'shape' && stencil.edit.pattern)
      validateDocument(stencil.edit.pattern);
  }
  if (stencilBatch !== undefined) {
    validateStencilBatch(stencilBatch, base);
    required.add('stencil-rule-batches-v1');
    if (stencilBatch.manufacturing) required.add('stencil-manufacturing-notes-v1');
    for (const rule of stencilBatch.setup.rules) collectEditFeatures(rule.template.edit, required);
  }
  if (recipe.format && recipe.format !== 'dxf') required.add('vector-replacement-sources-v1');
  if (recipe.dxfSettings) {
    if (recipe.format !== 'dxf') fail('DXF settings require a DXF source.');
    required.add('dxf-boundary-selection-v1');
  }
  if (recipe.units === 'header') {
    if (recipe.format !== 'dxf') fail('DXF header units require a DXF source.');
    required.add('dxf-header-units-v1');
  }
  if (recipe.libraryPattern) {
    validateDocument(recipe.libraryPattern);
    required.add('library-pattern-snapshots-v1');
  }
  if (libraryDcode) {
    if (!recipe.libraryPattern) fail('D-code replacement needs its embedded pattern.');
    validateDcodeRecipe(libraryDcode, base);
    required.add('dcode-flash-replay-v1');
  }
  if (recipe.interpretationOptions !== undefined)
    validateInterpretationOptions(recipe.interpretationOptions);
  return (other: GeometryDocument) => {
    if (stencil !== undefined) validateStencilModification(stencil, other);
    if (stencilBatch !== undefined) validateStencilBatch(stencilBatch, other);
    if (libraryDcode) validateDcodeRecipe(libraryDcode, other);
  };
}

// Compression and hashing run in the project Worker. Only durable data enters the manifest; runtime
// parser ASTs, timings, history, selection/search indexes and preview caches are intentionally excluded.
export async function encodeProject(snapshot: ProjectSnapshot): Promise<Uint8Array> {
  const required = new Set(['canonical-geometry-v1', 'replacement-recipes-v1']);
  if (snapshot.centroidSets?.length) required.add('pick-and-place-centroids-v1');
  const chargedRecipes = new Set<string>();
  let recipeBytes = 0;
  const files: Record<string, Uint8Array> = {};
  let total = 0;
  const add = (path: string, bytes: Uint8Array) => {
    if (files[path]) return;
    total += bytes.length;
    if (
      bytes.length > projectArchiveLimits.entry(path) ||
      total > projectLimits.total ||
      Object.keys(files).length >= projectLimits.entries
    )
      fail('Project exceeds save limits.');
    files[path] = bytes;
  };
  const asset = async (
    kind: 'sources' | 'geometry' | 'recipes',
    bytes: Uint8Array,
    extension: string,
  ) => {
    const path = `${kind}/${await digest(bytes)}.${extension}`;
    add(path, bytes);
    return path;
  };
  const seenGeometry = new Map<GeometryDocument, string>();
  const geometry = async (document: GeometryDocument | null | undefined) => {
    if (!document) return null;
    const cached = seenGeometry.get(document);
    if (cached) return cached;
    boundedJson(document, 'geometry');
    validateDocument(document);
    const reference = await asset('geometry', strToU8(JSON.stringify(document)), 'json');
    seenGeometry.set(document, reference);
    return reference;
  };
  const layers: StoredLayer[] = [];
  for (const layer of snapshot.board.layers) {
    const {
      source,
      geometry: current,
      artworkReplacementBase,
      drawingBase,
      artworkReplacements = [],
      parseResult: _parse,
      boundsMm: _bounds,
      loadTiming: _loadTiming,
      processingMs: _time,
      ...data
    } = layer;
    if (layer.state === 'pending') fail('Wait for imports to finish before saving.');
    freezeDrawings(layer.drawings ?? []);
    if (layer.sourceFormat === 'svg') required.add('vector-layer-sources-v1');
    if (layer.sourceFormat === 'excellon') required.add('excellon-layer-sources-v1');
    for (const drawing of layer.drawings ?? []) {
      required.add('editable-drawings-v1');
      if (drawing.boolean) required.add('drawing-booleans-v1');
      if (drawing.array)
        required.add(drawing.array.kind === 'polar' ? 'polar-arrays-v1' : 'rectangular-arrays-v1');
    }
    if (layer.drawings?.length && (!drawingBase || layer.artworkReplacements?.length))
      fail('Editable drawings require an exclusive saved baseline.');
    validateInterpretationOptions(layer.interpretationOptions ?? snapshot.interpretationOptions);
    const svg = layer.sourceFormat === 'svg';
    const drill = layer.sourceFormat === 'excellon';
    if ((svg || drill) && typeof source !== 'string')
      fail('SVG and Excellon sources require text.');
    const sourceExtension =
      typeof source !== 'string' ? 'bin' : svg ? 'svg' : drill ? 'drl' : 'gbr';
    const sourceBytes = typeof source === 'string' ? strToU8(source) : source;
    const sourceLimit = svg ? importLimits.svgBytes : importLimits.bytes;
    // Gerber source reconstruction has a separate parser budget on save and open.
    if (
      sourceBytes.length > sourceLimit ||
      (!svg && source.length > gerberOptions.maxSourceLength) ||
      (layer.state === 'ready') !== !!current
    )
      fail('Invalid source size or layer readiness.');
    if (artworkReplacements.length && !artworkReplacementBase)
      fail('Replacement operations require a saved base.');
    if (
      new Set(artworkReplacements.map((operation) => operation.id)).size !==
      artworkReplacements.length
    )
      fail('Duplicate replacement operation ID.');
    const replacements: StoredReplacement[] = [];
    for (const operation of artworkReplacements) {
      const recipe = readJson(strToU8(operation.recipe)) as Record<string, unknown>;
      inspectRecipe(recipe, operation.inputGeometry, required);
      // Different placements commonly reuse the same vector text. Hash it independently of alignment so
      // repeated adjustment recipes do not duplicate a large source inside each compressed member.
      const textBytes = strToU8(recipe.text as string);
      if (textBytes.length > importLimits.bytes)
        fail(`Replacement source exceeds ${importLimits.bytes} bytes.`);
      const format = (recipe.format as string | undefined) ?? 'dxf';
      const textReference = await asset('sources', textBytes, format);
      const recipeReference = await asset(
        'recipes',
        strToU8(JSON.stringify({ ...recipe, text: textReference })),
        'json',
      );
      if (!chargedRecipes.has(recipeReference)) {
        recipeBytes = chargeRecipe(recipeBytes, JSON.stringify(recipe));
        chargedRecipes.add(recipeReference);
      }
      replacements.push({
        ...operation,
        recipe: recipeReference,
        removalMask: (await geometry(operation.removalMask)) as string,
        inserted: (await geometry(operation.inserted)) as string,
        inputGeometry: (await geometry(operation.inputGeometry)) as string,
      });
    }
    layers.push({
      ...data,
      interpretationOptions: layer.interpretationOptions ?? { ...snapshot.interpretationOptions },
      source: await asset('sources', sourceBytes, sourceExtension),
      geometry: await geometry(current),
      artworkReplacementBase: await geometry(artworkReplacementBase),
      drawingBase: await geometry(drawingBase),
      artworkReplacements: replacements,
    });
  }
  const manifest = {
    ...snapshot.extras,
    format: 'gerber-studio-project',
    version: 1,
    worldUnits: 'mm',
    axis: 'Y-up',
    // Write over the preserved manifest field so removing all files cannot restore stale centroids.
    centroidSets: snapshot.centroidSets?.length ? snapshot.centroidSets : undefined,
    // Older applications must refuse unsupported adjustment sources before publishing a project.
    requiredFeatures: features.filter((feature) => required.has(feature)),
    layers,
    selected: snapshot.selected,
    settings: {
      ...(snapshot.extras?.settings as Record<string, unknown> | undefined),
      ...snapshot.settings,
      pdf: {
        ...(snapshot.extras?.settings as ProjectSettings | undefined)?.pdf,
        ...snapshot.settings.pdf,
      },
    },
    viewer: {
      ...(snapshot.extras?.viewer as Record<string, unknown> | undefined),
      ...snapshot.viewer,
    },
    interpretationOptions: snapshot.interpretationOptions,
    extensions: snapshot.extras?.extensions ?? {},
  };
  // Shared provenance can expand during JSON serialization. Bound it before allocating the string.
  boundedJson(manifest, 'manifest');
  validateHeader(manifest);
  if (
    new Set(layers.map((layer) => layer.id)).size !== layers.length ||
    (snapshot.selected !== null && !layers.some((layer) => layer.id === snapshot.selected))
  )
    fail('Invalid project layer identities.');
  restorePins(snapshot.viewer, snapshot.board);
  if (new Set(snapshot.viewer.pins.map((pin) => pin.id)).size !== snapshot.viewer.pins.length)
    fail('Duplicate saved measurement ID.');
  // Reuse archive admission without reparsing every source/geometry: keeping a second complete decoded
  // project alive during save would unnecessarily multiply memory for large artwork.
  add('project.json', strToU8(JSON.stringify(manifest)));
  const result = zipSync(files, { level: 6 });
  if (result.length > projectLimits.compressed)
    fail(`Compressed project exceeds ${projectLimits.compressed} bytes.`);
  inspectZip(result, projectArchiveLimits);
  return result;
}
export async function decodeProject(bytes: Uint8Array): Promise<ProjectSnapshot> {
  const entries = extractZip(bytes, () => {}, projectArchiveLimits);
  const files = new Map<string, Uint8Array>();
  for (const entry of entries) {
    if (files.has(entry.name)) fail('Duplicate project archive entry.');
    files.set(entry.name, entry.bytes);
    if (entry.name !== 'project.json') {
      if (
        !/^(sources\/[a-f0-9]{64}\.(gbr|bin|dxf|svg|drl)|(geometry|recipes)\/[a-f0-9]{64}\.json)$/.test(
          entry.name,
        )
      )
        fail('Unexpected project archive entry.');
      if (entry.name.split('/')[1]?.split('.')[0] !== (await digest(entry.bytes)))
        fail('Project asset checksum mismatch.');
    }
  }
  const manifest = readJson(files.get('project.json') ?? fail('Missing project.json.'), 'manifest');
  validateHeader(manifest);
  const geometries = new Map<string, GeometryDocument>();
  const geometry = (reference: string | null | undefined) => {
    if (!reference) return null;
    if (!reference.startsWith('geometry/')) fail('Invalid geometry asset reference.');
    const cached = geometries.get(reference);
    if (cached) return cached;
    const result = validateDocument(
      readJson(files.get(reference) ?? fail('Missing geometry asset.'), 'geometry'),
    );
    geometries.set(reference, result);
    return result;
  };
  // Geometry is cached separately. Charge the retained, fully hydrated recipe once per asset,
  // including source text shared by different recipes and JSON escaping in the final string.
  let recipeBytes = 0;
  const recipes = new Map<
    string,
    { serialised: string; checkOwner: (base: GeometryDocument) => void }
  >();
  const hydrateRecipe = (path: string, base: GeometryDocument) => {
    const cached = recipes.get(path);
    if (cached) {
      cached.checkOwner(base);
      return cached.serialised;
    }
    const persisted = readJson(files.get(path) ?? fail('Missing replacement recipe.'));
    if (!persisted || typeof persisted !== 'object' || Array.isArray(persisted))
      fail('Invalid saved replacement recipe.');
    const reference = (persisted as Record<string, unknown>).text;
    if (
      typeof reference !== 'string' ||
      !/^sources\/[a-f0-9]{64}\.(dxf|svg|gbr)$/.test(reference) ||
      !reference.endsWith(`.${(persisted as Record<string, unknown>).format ?? 'dxf'}`)
    )
      fail('Invalid replacement source reference.');
    const textBytes = files.get(reference) ?? fail('Missing replacement source.');
    if (textBytes.length > importLimits.bytes)
      fail(`Replacement source exceeds ${importLimits.bytes} bytes.`);
    const recipe: Record<string, unknown> = { ...persisted, text: decoder.decode(textBytes) };
    const serialised = JSON.stringify(recipe);
    recipeBytes = chargeRecipe(recipeBytes, serialised);
    const required = new Set<string>();
    const checkOwner = inspectRecipe(recipe, base, required);
    for (const feature of required) {
      if (!manifest.requiredFeatures.includes(feature))
        fail(`Missing recipe capability: ${feature}.`);
    }
    recipes.set(path, { serialised, checkOwner });
    return serialised;
  };
  const ids = new Set<string>();
  const layers = manifest.layers.map((stored): Layer => {
    if (ids.has(stored.id)) fail('Duplicate project layer ID.');
    ids.add(stored.id);
    if (stored.interpretationOptions) validateInterpretationOptions(stored.interpretationOptions);
    if (!stored.source.startsWith('sources/')) fail('Invalid source asset reference.');
    // The declared source format owns provenance reconstruction, so its asset suffix must agree.
    const svg = stored.sourceFormat === 'svg';
    const drill = stored.sourceFormat === 'excellon';
    if (svg !== stored.source.endsWith('.svg') || drill !== stored.source.endsWith('.drl'))
      fail('Source format disagrees with its asset reference.');
    if (drill && !manifest.requiredFeatures.includes('excellon-layer-sources-v1'))
      fail('Excellon sources require their capability flag.');
    const sourceBytes = files.get(stored.source) ?? fail('Missing original source.');
    const sourceLimit = svg ? importLimits.svgBytes : importLimits.bytes;
    if (sourceBytes.length > sourceLimit) fail(`Original source exceeds ${sourceLimit} bytes.`);
    const source = stored.source.endsWith('.bin') ? sourceBytes : decoder.decode(sourceBytes);
    if (!svg && source.length > gerberOptions.maxSourceLength)
      fail(
        `Original source exceeds the configured parser limit (${gerberOptions.maxSourceLength}).`,
      );
    const current = geometry(stored.geometry);
    if ((stored.state === 'ready') !== !!current)
      fail('Layer readiness disagrees with saved artwork.');
    const operations = stored.artworkReplacements.map((operation) => {
      const inputGeometry =
        geometry(operation.inputGeometry) ?? fail('Missing replacement input geometry.');
      const recipe = hydrateRecipe(operation.recipe, inputGeometry);
      return {
        ...operation,
        recipe,
        removalMask: geometry(operation.removalMask) as GeometryDocument,
        inserted: geometry(operation.inserted) as GeometryDocument,
        inputGeometry,
      };
    });
    if (new Set(operations.map((operation) => operation.id)).size !== operations.length)
      fail('Duplicate replacement operation ID.');
    const base = geometry(stored.artworkReplacementBase);
    const drawingBase = geometry(stored.drawingBase),
      drawings = freezeDrawings(stored.drawings ?? []);
    if (
      drawings.some((d) => d.boolean) &&
      !manifest.requiredFeatures.includes('drawing-booleans-v1')
    )
      fail('Boolean drawings require their capability flag.');
    if (
      drawings.some((d) => d.array?.kind === 'rectangular') &&
      !manifest.requiredFeatures.includes('rectangular-arrays-v1')
    )
      fail('Rectangular arrays require their capability flag.');
    if (
      drawings.some((d) => d.array?.kind === 'polar') &&
      !manifest.requiredFeatures.includes('polar-arrays-v1')
    )
      fail('Polar arrays require their capability flag.');
    if (
      drawings.length &&
      (!drawingBase ||
        operations.length ||
        !manifest.requiredFeatures.includes('editable-drawings-v1'))
    )
      fail('Editable drawings require an exclusive baseline and capability flag.');
    if (operations.length && !base) fail('Replacement operations require a saved base.');
    // Rejected layers retain their original diagnostics and have no usable provenance to rebuild.
    // Retain canonical artwork, but never publish truncated syntax/provenance when the current
    // installation has lower command/diagnostic budgets than the project was saved with.
    const parseResult =
      stored.state === 'ready' && sourceBytes.length && !svg && !drill
        ? parseGerber(source, {
            strict:
              (stored.interpretationOptions ?? manifest.interpretationOptions)
                .skipUnknownCommands === false,
            maxSourceLength: gerberOptions.maxSourceLength,
            maxCommands: gerberOptions.maxCommands,
            maxDiagnostics: gerberOptions.maxDiagnostics,
            allowLegacySyntax:
              (stored.interpretationOptions ?? manifest.interpretationOptions).allowLegacySyntax !==
              false,
          })
        : null;
    if (parseResult?.diagnostics.some((diagnostic) => diagnostic.code === 'RESOURCE_LIMIT'))
      fail('Original source exceeds the configured parser command/diagnostic budget.');
    return {
      ...stored,
      source,
      geometry: current,
      boundsMm: current?.boundsMm ?? null,
      artworkReplacementBase: base,
      drawingBase,
      drawings,
      artworkReplacements: operations,
      // Rebuild only syntax/provenance; never reinterpret and change authoritative saved artwork on open.
      parseResult,
    };
  });
  if (manifest.selected !== null && !ids.has(manifest.selected))
    fail('Saved active layer is unavailable.');
  const board = withLayers(layers);
  if (new Set(manifest.viewer.pins.map((pin) => pin.id)).size !== manifest.viewer.pins.length)
    fail('Duplicate saved measurement ID.');
  restorePins(manifest.viewer, board);
  return {
    board,
    selected: manifest.selected,
    settings: manifest.settings,
    viewer: manifest.viewer,
    ...(manifest.centroidSets?.length && { centroidSets: manifest.centroidSets }),
    interpretationOptions: manifest.interpretationOptions,
    extras: manifest as unknown as Record<string, unknown>,
  };
}
