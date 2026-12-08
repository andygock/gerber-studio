import { freezeGeometry, type GeometryDocument } from '@gerber-studio/geometry';
import type { ArtworkReplacement, BoardLayer } from '@gerber-studio/shared';
import { type DcodeSettings, previewDcode } from '../library/dcodes.js';
import { combineArtwork } from './replacement.js';
import { replayStencil, type StencilModification } from './stencil-modifications.js';
import { batchRecipes, type StencilBatch } from './stencil-rules.js';

// Absolute physical masks remain meaningful even when earlier operations are disabled and item IDs change.
export function replayReplacements(
  base: GeometryDocument,
  operations: readonly ArtworkReplacement<GeometryDocument>[],
): GeometryDocument {
  if (operations.length > 32) throw new Error('At most 32 replacement operations per layer.');
  let result = base;
  let dcodeReplay = false;
  for (const operation of operations)
    if (operation.enabled) {
      // D-code overrides replace ordered source operands before material edits. Recompute the chain so
      // disabling an earlier override does not leave its geometry baked into a later whole-layer snapshot.
      const recipe = operation.recipe
        ? (JSON.parse(operation.recipe) as {
            libraryDcode?: DcodeSettings;
            libraryPattern?: GeometryDocument;
            stencil?: StencilModification;
            stencilBatch?: StencilBatch;
          })
        : null;
      if (recipe?.stencilBatch?.setup.mode === 'flashes') {
        for (const modification of batchRecipes(operation.inputGeometry, recipe.stencilBatch))
          result = replayStencil(result, operation.inputGeometry, modification);
        dcodeReplay = true;
        continue;
      }
      if (recipe?.stencil?.mode === 'flashes') {
        result = replayStencil(result, operation.inputGeometry, recipe.stencil);
        dcodeReplay = true;
        continue;
      }
      if (recipe?.libraryDcode) {
        if (!recipe.libraryPattern)
          throw new Error('D-code override is missing its saved pattern.');
        result = previewDcode(result, recipe.libraryPattern, recipe.libraryDcode, true).geometry;
        dcodeReplay = true;
        continue;
      }
      result = combineArtwork([
        { geometry: result, polarity: 'dark' },
        { geometry: operation.removalMask, polarity: 'clear' },
        { geometry: operation.inserted, polarity: 'dark' },
      ]);
    }
  if (dcodeReplay) {
    const { sourceOperations: _effectiveSource, ...material } = result;
    result = freezeGeometry(material);
  }
  return freezeGeometry(result);
}
// Keep the first unmodified baseline; later applications/adjustments must replay from that same source.
export function replacementLayer(
  layer: BoardLayer<GeometryDocument>,
  operations: readonly ArtworkReplacement<GeometryDocument>[],
  geometry: GeometryDocument,
): BoardLayer<GeometryDocument> {
  if (!layer.geometry) throw new Error('Replacement layer is unavailable.');
  return {
    ...layer,
    geometry,
    artworkReplacementBase: layer.artworkReplacementBase ?? layer.geometry,
    artworkReplacements: operations,
    // Replacement replay starts from current material and intentionally ends drawing-definition replay.
    drawingBase: null,
    drawings: [],
    boundsMm: geometry.boundsMm,
    artworkEdited: true,
    // Imported object metadata cannot describe newly clipped or inserted boundaries.
    objectMetadata: [],
  };
}

// Independent material edits bake both replacement and drawing operands, so later replay cannot erase them.
export function bakeReplacements(
  layer: BoardLayer<GeometryDocument>,
): BoardLayer<GeometryDocument> {
  return {
    ...layer,
    artworkReplacementBase: null,
    artworkReplacements: [],
    drawingBase: null,
    drawings: [],
  };
}
