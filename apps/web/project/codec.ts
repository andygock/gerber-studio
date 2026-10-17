import type { GeometryDocument } from '@gerber-studio/geometry';
import {
  type InterpretationOptions,
  validateInterpretationOptions,
} from '@gerber-studio/gerber-interpreter';
import { parseGerber } from '@gerber-studio/gerber-parser';
import type { ArtworkReplacement, BoardDocument, BoardLayer, PointMm } from '@gerber-studio/shared';
import { strToU8, zipSync } from 'fflate';
import { freezeDrawings } from '../artwork/drawing';
import { validateStencilModification } from '../artwork/stencil-modifications';
import { validateStencilBatch } from '../artwork/stencil-rules';
import type { PdfPrintSettings } from '../export/PdfSettingsFields';
import { withLayers } from '../import/board';
import { gerberOptions, importLimits, projectLimits } from '../import/config';
import { extractZip } from '../import/zip';
import { type DcodeSettings, dcodeTargets } from '../library/dcodes';
import type { Camera } from '../viewer/camera';
import type { ClearanceResult } from '../viewer/clearance';
import { inspectionLayers } from '../viewer/inspection';
import type { MeasurementKind } from '../viewer/MeasurementPanel';
import type { PinnedMeasurement } from '../viewer/pinned-measurements';
import { validateDocument } from './geometry-admission';

export { validateDocument } from './geometry-admission';

import { validManifest, validRecipe } from './schema';

// Expanded byte/node budgets, rather than compression ratio alone, bound highly repetitive artwork.
// Limits apply symmetrically so every successfully saved project can be opened by this codec.
// Archive policy is configured in gerber.config.ts; original sources share import admission limits.
export { projectLimits } from '../import/config';

const features = [
  'canonical-geometry-v1',
  'replacement-recipes-v1',
  'vector-replacement-sources-v1',
  'vector-layer-sources-v1',
  'editable-drawings-v1',
  'rectangular-arrays-v1',
  'polar-arrays-v1',
  'drawing-booleans-v1',
  'library-pattern-snapshots-v1',
  'dcode-flash-replay-v1',
  'dxf-boundary-selection-v1',
  'stencil-modifications-v1',
  'stencil-shapes-v1',
  'stencil-proportions-v1',
  'stencil-pairs-v1',
  'stencil-directional-v1',
  'stencil-grids-v1',
  'stencil-analysis-profiles-v1',
  'stencil-template-snapshots-v1',
  'stencil-rule-batches-v1',
  'stencil-manufacturing-notes-v1',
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
// Pick keys reference the saved layer/item identity, never an entire cyclic runtime pick/board graph.
export interface ProjectPin {
  id: number;
  label: string;
  kind: MeasurementKind;
  targets: readonly { point: PointMm; label: string; pickKey: string | null }[];
  clearance: ClearanceResult | null;
}
export interface ProjectView {
  camera: Camera;
  pins: readonly ProjectPin[];
}
export interface ProjectSnapshot {
  board: BoardDocument<GeometryDocument>;
  selected: string | null;
  settings: ProjectSettings;
  viewer: ProjectView;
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
  interpretationOptions: InterpretationOptions;
  extensions: Record<string, unknown>;
}
const decoder = new TextDecoder('utf-8', { fatal: true });
function fail(message: string): never {
  throw new Error(message);
}
// JSON must be finite and shallow enough for recursive consumers/freezing. Reject prototype keys even
// in unknown extensions; validation never coerces values or assigns an untrusted prototype.
function boundedJson(value: unknown): void {
  let nodes = 0;
  const visit = (item: unknown, depth: number) => {
    if (++nodes > 2_000_000 || depth > 64) fail('Project JSON exceeds structural limits.');
    if (typeof item === 'number' && !Number.isFinite(item))
      fail('Project contains a non-finite number.');
    if (item && typeof item === 'object')
      for (const [key, child] of Object.entries(item)) {
        if (['__proto__', 'constructor', 'prototype'].includes(key))
          fail('Unsafe project JSON key.');
        visit(child, depth + 1);
      }
  };
  visit(value, 0);
}
function readJson(bytes: Uint8Array): unknown {
  const value: unknown = JSON.parse(decoder.decode(bytes));
  boundedJson(value);
  return value;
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
  validateInterpretationOptions(header.interpretationOptions);
}
// Saved override indices are meaningful only against their embedded original source-operation baseline.
function validateDcodeRecipe(value: unknown, base: GeometryDocument): void {
  const settings = value as DcodeSettings;
  const target = dcodeTargets(base).find((t) => t.key === settings.key);
  if (
    base.negativeImage ||
    !target ||
    settings.indices.some((i) => !target.indices.includes(i)) ||
    new Set(settings.indices).size !== settings.indices.length ||
    (target.unsupported && !settings.flashesOnly)
  )
    fail('Invalid saved D-code occurrence references.');
}
export function serialisePins(pins: readonly PinnedMeasurement[]): readonly ProjectPin[] {
  return pins.map((pin) => ({
    ...pin,
    targets: pin.targets.map((target) => {
      const { pick, ...data } = target;
      return { ...data, pickKey: pick?.key ?? null };
    }),
  }));
}
// Rebuild pin ownership using the reopened immutable layer geometries so subsequent edits invalidate
// measurements just as they do in a newly imported session. Missing owners must never become free points.
export function restorePins(
  view: ProjectView,
  board: BoardDocument<GeometryDocument>,
): readonly PinnedMeasurement[] {
  if (!view.pins.length) return [];
  const picks = new Map(
    inspectionLayers(board)
      .flatMap((layer) => [...layer.artwork, ...layer.sources])
      .map((pick) => [pick.key, pick]),
  );
  return view.pins.map((pin) => ({
    ...pin,
    targets: pin.targets.map((target) => ({
      ...target,
      pick:
        target.pickKey === null
          ? null
          : (picks.get(target.pickKey) ?? fail('Saved measurement owner is unavailable.')),
    })),
  }));
}
// Compression and hashing run in the project Worker. Only durable data enters the manifest; runtime
// parser ASTs, timings, history, selection/search indexes and preview caches are intentionally excluded.
export async function encodeProject(snapshot: ProjectSnapshot): Promise<Uint8Array> {
  let vectorRecipes = false;
  let libraryRecipes = false;
  let dcodeRecipes = false;
  let dxfRecipes = false;
  const vectorLayers = snapshot.board.layers.some((layer) => layer.sourceFormat === 'svg');
  const files: Record<string, Uint8Array> = {};
  let total = 0;
  const add = (path: string, bytes: Uint8Array) => {
    if (files[path]) return;
    total += bytes.length;
    if (
      bytes.length > projectLimits.entry ||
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
    boundedJson(document);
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
      processingMs: _time,
      ...data
    } = layer;
    if (layer.state === 'pending') fail('Wait for imports to finish before saving.');
    freezeDrawings(layer.drawings ?? []);
    if (layer.drawings?.length && (!drawingBase || layer.artworkReplacements?.length))
      fail('Editable drawings require an exclusive saved baseline.');
    validateInterpretationOptions(layer.interpretationOptions ?? snapshot.interpretationOptions);
    if (layer.sourceFormat === 'svg' && typeof source !== 'string')
      fail('SVG sources require XML text.');
    const sourceBytes = typeof source === 'string' ? strToU8(source) : source;
    // Byte admission and parser character/byte admission are independent configured budgets.
    // Apply both on save/open so a saved source cannot exceed this installation's parser policy.
    if (
      sourceBytes.length > importLimits.bytes ||
      source.length > gerberOptions.maxSourceLength ||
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
      if (!validRecipe(recipe)) fail('Invalid saved replacement recipe.');
      if (recipe.stencilBatch) validateStencilBatch(recipe.stencilBatch, operation.inputGeometry);
      if (recipe.stencil) {
        validateStencilModification(recipe.stencil, operation.inputGeometry);
        for (const pair of recipe.stencil.copper ?? []) validateDocument(pair.geometry);
        if (recipe.stencil.edit.kind === 'shape' && recipe.stencil.edit.pattern)
          validateDocument(recipe.stencil.edit.pattern);
      }
      if ('dxfSettings' in recipe) {
        if (recipe.format !== 'dxf') fail('DXF settings require a DXF source.');
        dxfRecipes = true;
      }
      if (recipe.libraryPattern) {
        validateDocument(recipe.libraryPattern);
        libraryRecipes = true;
      }
      if (recipe.libraryDcode) {
        if (!recipe.libraryPattern) fail('D-code replacement needs its embedded pattern.');
        dcodeRecipes = true;
        validateDcodeRecipe(recipe.libraryDcode, operation.inputGeometry);
      }
      if (recipe.interpretationOptions !== undefined)
        validateInterpretationOptions(recipe.interpretationOptions);
      // Different placements commonly reuse the same vector text. Hash it independently of alignment so
      // repeated adjustment recipes do not duplicate a large source inside each compressed member.
      const textBytes = strToU8(recipe.text as string);
      if (textBytes.length > importLimits.bytes)
        fail(`Replacement source exceeds ${importLimits.bytes} bytes.`);
      const format = (recipe.format as string | undefined) ?? 'dxf';
      if (format !== 'dxf') vectorRecipes = true;
      const textReference = await asset('sources', textBytes, format);
      const recipeReference = await asset(
        'recipes',
        strToU8(JSON.stringify({ ...recipe, text: textReference })),
        'json',
      );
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
      source: await asset(
        'sources',
        sourceBytes,
        typeof source === 'string' ? (layer.sourceFormat === 'svg' ? 'svg' : 'gbr') : 'bin',
      ),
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
    // Older applications must refuse unsupported adjustment sources before publishing a project.
    requiredFeatures: features.filter(
      (feature) =>
        (snapshot.board.layers.some((layer) => layer.drawings?.some((d) => d.boolean)) ||
          feature !== 'drawing-booleans-v1') &&
        (snapshot.board.layers.some((layer) =>
          layer.artworkReplacements?.some((op) =>
            JSON.stringify(JSON.parse(op.recipe)).includes('"dimensionUnits":"percent"'),
          ),
        ) ||
          feature !== 'stencil-proportions-v1') &&
        (snapshot.board.layers.some((layer) =>
          layer.artworkReplacements?.some((op) =>
            JSON.stringify(JSON.parse(op.recipe)).includes('"pairing":'),
          ),
        ) ||
          feature !== 'stencil-pairs-v1') &&
        (vectorRecipes || feature !== 'vector-replacement-sources-v1') &&
        (libraryRecipes || feature !== 'library-pattern-snapshots-v1') &&
        (dcodeRecipes || feature !== 'dcode-flash-replay-v1') &&
        (snapshot.board.layers.some((layer) =>
          layer.artworkReplacements?.some((op) => !!JSON.parse(op.recipe).stencil),
        ) ||
          feature !== 'stencil-modifications-v1') &&
        (snapshot.board.layers.some((layer) =>
          layer.artworkReplacements?.some((op) => {
            const stencil = JSON.parse(op.recipe).stencil;
            return stencil && (stencil.frame || ['shape', 'target'].includes(stencil.edit.kind));
          }),
        ) ||
          feature !== 'stencil-shapes-v1') &&
        (snapshot.board.layers.some((layer) =>
          layer.artworkReplacements?.some((op) => {
            const stencil = JSON.parse(op.recipe).stencil;
            return (
              stencil &&
              (stencil.directions ||
                (stencil.edit.kind === 'shape' &&
                  (stencil.edit.flipX || ['home', 'crown', 'v', 'u'].includes(stencil.edit.shape))))
            );
          }),
        ) ||
          feature !== 'stencil-directional-v1') &&
        (snapshot.board.layers.some((layer) =>
          layer.artworkReplacements?.some((op) => {
            const stencil = JSON.parse(op.recipe).stencil;
            return stencil && (stencil.copper || stencil.edit.kind === 'grid');
          }),
        ) ||
          feature !== 'stencil-grids-v1') &&
        (snapshot.board.layers.some((layer) =>
          layer.artworkReplacements?.some((op) => !!JSON.parse(op.recipe).stencil?.profile),
        ) ||
          feature !== 'stencil-analysis-profiles-v1') &&
        (snapshot.board.layers.some((layer) =>
          layer.artworkReplacements?.some((op) => !!JSON.parse(op.recipe).stencil?.preset),
        ) ||
          feature !== 'stencil-template-snapshots-v1') &&
        (snapshot.board.layers.some((layer) =>
          layer.artworkReplacements?.some((op) => !!JSON.parse(op.recipe).stencilBatch),
        ) ||
          feature !== 'stencil-rule-batches-v1') &&
        (snapshot.board.layers.some((layer) =>
          layer.artworkReplacements?.some((op) => {
            const r = JSON.parse(op.recipe);
            return !!(r.stencil?.manufacturing || r.stencilBatch?.manufacturing);
          }),
        ) ||
          feature !== 'stencil-manufacturing-notes-v1') &&
        (dxfRecipes || feature !== 'dxf-boundary-selection-v1') &&
        (vectorLayers || feature !== 'vector-layer-sources-v1') &&
        (snapshot.board.layers.some((layer) => layer.drawings?.length) ||
          feature !== 'editable-drawings-v1') &&
        (snapshot.board.layers.some((layer) =>
          layer.drawings?.some((d) => d.array?.kind === 'rectangular'),
        ) ||
          feature !== 'rectangular-arrays-v1') &&
        (snapshot.board.layers.some((layer) =>
          layer.drawings?.some((d) => d.array?.kind === 'polar'),
        ) ||
          feature !== 'polar-arrays-v1'),
    ),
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
  const bytes = strToU8(JSON.stringify(manifest));
  boundedJson(manifest);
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
  add('project.json', bytes);
  const result = zipSync(files, { level: 6 });
  if (result.length > projectLimits.compressed)
    fail(`Compressed project exceeds ${projectLimits.compressed} bytes.`);
  extractZip(result, () => {}, projectLimits);
  return result;
}
export async function decodeProject(bytes: Uint8Array): Promise<ProjectSnapshot> {
  const entries = extractZip(bytes, () => {}, projectLimits);
  const files = new Map<string, Uint8Array>();
  for (const entry of entries) {
    if (files.has(entry.name)) fail('Duplicate project archive entry.');
    files.set(entry.name, entry.bytes);
    if (entry.name !== 'project.json') {
      if (
        !/^(sources\/[a-f0-9]{64}\.(gbr|bin|dxf|svg)|(geometry|recipes)\/[a-f0-9]{64}\.json)$/.test(
          entry.name,
        )
      )
        fail('Unexpected project archive entry.');
      if (entry.name.split('/')[1]?.split('.')[0] !== (await digest(entry.bytes)))
        fail('Project asset checksum mismatch.');
    }
  }
  const manifest = readJson(files.get('project.json') ?? fail('Missing project.json.'));
  validateHeader(manifest);
  const geometries = new Map<string, GeometryDocument>();
  const geometry = (reference: string | null | undefined) => {
    if (!reference) return null;
    if (!reference.startsWith('geometry/')) fail('Invalid geometry asset reference.');
    const cached = geometries.get(reference);
    if (cached) return cached;
    const result = validateDocument(
      readJson(files.get(reference) ?? fail('Missing geometry asset.')),
    );
    geometries.set(reference, result);
    return result;
  };
  const ids = new Set<string>();
  const layers = manifest.layers.map((stored): Layer => {
    if (ids.has(stored.id)) fail('Duplicate project layer ID.');
    ids.add(stored.id);
    if (stored.interpretationOptions) validateInterpretationOptions(stored.interpretationOptions);
    if (!stored.source.startsWith('sources/')) fail('Invalid source asset reference.');
    // The declared source format owns provenance reconstruction, so its asset suffix must agree.
    if ((stored.sourceFormat === 'svg') !== stored.source.endsWith('.svg'))
      fail('Source format disagrees with its asset reference.');
    const sourceBytes = files.get(stored.source) ?? fail('Missing original source.');
    if (sourceBytes.length > importLimits.bytes)
      fail(`Original source exceeds ${importLimits.bytes} bytes.`);
    const source = stored.source.endsWith('.bin') ? sourceBytes : decoder.decode(sourceBytes);
    if (source.length > gerberOptions.maxSourceLength)
      fail(
        `Original source exceeds the configured parser limit (${gerberOptions.maxSourceLength}).`,
      );
    const current = geometry(stored.geometry);
    if ((stored.state === 'ready') !== !!current)
      fail('Layer readiness disagrees with saved artwork.');
    const operations = stored.artworkReplacements.map((operation) => {
      const persisted = readJson(
        files.get(operation.recipe) ?? fail('Missing replacement recipe.'),
      );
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
      const recipe = { ...persisted, text: decoder.decode(textBytes) };
      // Refuse proportional recipes before an older reader can replay them as millimetres.
      if (
        JSON.stringify(recipe).includes('"dimensionUnits":"percent"') &&
        !manifest.requiredFeatures.includes('stencil-proportions-v1')
      )
        fail('Proportional stencil recipes require their capability flag.');
      if (
        JSON.stringify(recipe).includes('"pairing":') &&
        !manifest.requiredFeatures.includes('stencil-pairs-v1')
      )
        fail('Automatic stencil pairs require their capability flag.');
      if (!validRecipe(recipe)) fail('Invalid saved replacement recipe.');
      const notesRecipe = recipe as {
        stencil?: { manufacturing?: unknown };
        stencilBatch?: { manufacturing?: unknown };
      };
      if (
        (notesRecipe.stencil?.manufacturing || notesRecipe.stencilBatch?.manufacturing) &&
        !manifest.requiredFeatures.includes('stencil-manufacturing-notes-v1')
      )
        fail('Manufacturing notes require their capability flag.');
      if ('stencilBatch' in recipe) {
        if (!manifest.requiredFeatures.includes('stencil-rule-batches-v1'))
          fail('Stencil batch requires its capability flag.');
        validateStencilBatch(
          recipe.stencilBatch,
          geometry(operation.inputGeometry) as GeometryDocument,
        );
      }
      if ('stencil' in recipe) {
        if (!manifest.requiredFeatures.includes('stencil-modifications-v1'))
          fail('Stencil recipe requires its capability flag.');
        validateStencilModification(
          recipe.stencil,
          geometry(operation.inputGeometry) as GeometryDocument,
        );
        if (
          (recipe.stencil.frame || ['shape', 'target'].includes(recipe.stencil.edit.kind)) &&
          !manifest.requiredFeatures.includes('stencil-shapes-v1')
        )
          fail('Aperture shape recipe requires its capability flag.');
        if (
          (recipe.stencil.directions ||
            (recipe.stencil.edit.kind === 'shape' &&
              (recipe.stencil.edit.flipX ||
                ['home', 'crown', 'v', 'u'].includes(recipe.stencil.edit.shape)))) &&
          !manifest.requiredFeatures.includes('stencil-directional-v1')
        )
          fail('Directional stencil recipe requires its capability flag.');
        if (
          (recipe.stencil.copper || recipe.stencil.edit.kind === 'grid') &&
          !manifest.requiredFeatures.includes('stencil-grids-v1')
        )
          fail('Advanced stencil grid requires its capability flag.');
        if (
          recipe.stencil.profile &&
          !manifest.requiredFeatures.includes('stencil-analysis-profiles-v1')
        )
          fail('Stencil analysis profile requires its capability flag.');
        if (
          recipe.stencil.preset &&
          !manifest.requiredFeatures.includes('stencil-template-snapshots-v1')
        )
          fail('Stencil template snapshot requires its capability flag.');
        for (const pair of recipe.stencil.copper ?? []) validateDocument(pair.geometry);
        if (recipe.stencil.edit.kind === 'shape' && recipe.stencil.edit.pattern)
          validateDocument(recipe.stencil.edit.pattern);
      }
      if (
        'dxfSettings' in recipe &&
        ((recipe as Record<string, unknown>).format !== 'dxf' ||
          !manifest.requiredFeatures.includes('dxf-boundary-selection-v1'))
      )
        fail('DXF interpretation requires its source and capability flag.');
      if ('libraryPattern' in recipe) {
        if (!manifest.requiredFeatures.includes('library-pattern-snapshots-v1'))
          fail('Library replacement snapshot requires its capability flag.');
        validateDocument(recipe.libraryPattern);
      }
      if (
        'libraryDcode' in recipe &&
        (!('libraryPattern' in recipe) ||
          !manifest.requiredFeatures.includes('dcode-flash-replay-v1'))
      )
        fail('D-code replacement requires its snapshot and capability flag.');
      if ('interpretationOptions' in recipe)
        validateInterpretationOptions(recipe.interpretationOptions);
      if ('libraryDcode' in recipe)
        validateDcodeRecipe(
          recipe.libraryDcode,
          geometry(operation.inputGeometry) as GeometryDocument,
        );
      return {
        ...operation,
        recipe: JSON.stringify(recipe),
        removalMask: geometry(operation.removalMask) as GeometryDocument,
        inserted: geometry(operation.inserted) as GeometryDocument,
        inputGeometry: geometry(operation.inputGeometry) as GeometryDocument,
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
    // Retain canonical artwork, but never publish truncated syntax/provenance when the current
    // installation has lower command/diagnostic budgets than the project was saved with.
    const parseResult =
      sourceBytes.length && stored.sourceFormat !== 'svg'
        ? parseGerber(source, {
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
    interpretationOptions: manifest.interpretationOptions,
    extras: manifest as unknown as Record<string, unknown>,
  };
}
