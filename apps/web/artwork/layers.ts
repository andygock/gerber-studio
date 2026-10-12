import { type GeometryDocument, resolveExposures, selectionItems } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { artworkSubset } from './geometry';
import { bakeReplacements } from './operations';

export function nextArtworkLayerName(layers: readonly BoardLayer<GeometryDocument>[]): string {
  let number = 1;
  const names = new Set(layers.map((layer) => layer.displayName));
  while (names.has(`Layer ${number}`)) number++;
  return `Layer ${number}`;
}

// Session-created layers contain resolved material only; do not fabricate Gerber source or parser provenance.
export function newArtworkLayer(
  id: string,
  name: string,
  geometry: GeometryDocument = resolveExposures([]),
): BoardLayer<GeometryDocument> {
  return {
    id,
    sourceName: name,
    displayName: name,
    source: '',
    sourceUnits: 'mm',
    attributes: {},
    diagnostics: [],
    state: 'ready',
    parseResult: null,
    geometry,
    boundsMm: geometry.boundsMm,
    visible: true,
    colour: '#8ee1bf',
    opacity: 1,
    artworkEdited: true,
  };
}

/** Prepare both sides first; callers publish this complete layer set in one state update. */
export function transferToNewLayer(
  layers: readonly BoardLayer<GeometryDocument>[],
  sourceId: string,
  expectedGeometry: GeometryDocument,
  ids: readonly string[],
  newId: string,
  move: boolean,
  maxLayers = 32,
): readonly BoardLayer<GeometryDocument>[] {
  if (layers.length >= maxLayers)
    throw new Error('32 layer limit reached; remove layers before creating a layer.');
  if (layers.some((layer) => layer.id === newId)) throw new Error('New layer ID already exists.');
  const source = layers.find((layer) => layer.id === sourceId);
  if (source?.state !== 'ready' || source.geometry !== expectedGeometry)
    throw new Error('Selected artwork is no longer available.');
  const copied = artworkSubset(expectedGeometry, ids);
  if (!copied.contours.length) throw new Error('Select artwork before transferring it.');
  const selected = new Set(ids);
  const remaining = move
    ? artworkSubset(
        expectedGeometry,
        selectionItems(expectedGeometry)
          .filter((item) => !selected.has(item.id))
          .map((item) => item.id),
      )
    : null;
  // Transfers create an independent resolved snapshot; moved source geometry bakes any enabled replacements.
  const destination = {
    ...newArtworkLayer(newId, nextArtworkLayerName(layers), copied),
    colour: source.colour,
  };
  return [
    ...layers.map((layer) =>
      layer.id === sourceId && remaining
        ? {
            ...bakeReplacements(layer),
            geometry: remaining,
            boundsMm: remaining.boundsMm,
            artworkEdited: true,
            objectMetadata: [],
          }
        : layer,
    ),
    destination,
  ];
}
