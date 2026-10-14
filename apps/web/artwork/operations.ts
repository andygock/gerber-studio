import { freezeGeometry, type GeometryDocument } from '@gerber-studio/geometry';
import type { ArtworkReplacement, BoardLayer } from '@gerber-studio/shared';
import { combineArtwork } from './replacement';

// Absolute physical masks remain meaningful even when earlier operations are disabled and item IDs change.
export function replayReplacements(
  base: GeometryDocument,
  operations: readonly ArtworkReplacement<GeometryDocument>[],
): GeometryDocument {
  if (operations.length > 32) throw new Error('At most 32 replacement operations per layer.');
  let result = base;
  for (const operation of operations)
    if (operation.enabled)
      result = combineArtwork([
        { geometry: result, polarity: 'dark' },
        { geometry: operation.removalMask, polarity: 'clear' },
        { geometry: operation.inserted, polarity: 'dark' },
      ]);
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
    boundsMm: geometry.boundsMm,
    artworkEdited: true,
    // Imported object metadata cannot describe newly clipped or inserted boundaries.
    objectMetadata: [],
  };
}

/** Independent geometry edits bake the visible result; replay must not erase those later edits. */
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
