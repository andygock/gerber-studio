import { type GeometryDocument, resolveExposures, selectionItems } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { importLimits } from '../import/config';
import { availableLayerColour } from '../layers/colour';
import { artworkSubset, pasteArtwork } from './geometry';
import { mergeArtworkSubsets } from './move';
import { bakeReplacements } from './operations';
import type { ArtworkSelection } from './types';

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
  layers: readonly BoardLayer<GeometryDocument>[] = [],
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
    viewMode: 'filled',
    colour: availableLayerColour(layers),
    opacity: 1,
    artworkEdited: true,
  };
}

// Prepare all affected layers together. Referenced transfers can supply the Worker-resolved destination.
export function transferToNewLayer(
  layers: readonly BoardLayer<GeometryDocument>[],
  targets: readonly ArtworkSelection[],
  newId: string,
  move: boolean,
  maxLayers = importLimits.files,
  placed?: GeometryDocument,
): readonly BoardLayer<GeometryDocument>[] {
  if (layers.length >= maxLayers)
    throw new Error(`${maxLayers} layer limit reached; remove layers before creating a layer.`);
  if (layers.some((layer) => layer.id === newId)) throw new Error('New layer ID already exists.');
  const source = layers.find((layer) => layer.id === targets[0]?.layerId);
  if (
    !source ||
    targets.some(
      ({ layerId, geometry }) =>
        !layers.some(
          (layer) => layer.id === layerId && layer.state === 'ready' && layer.geometry === geometry,
        ),
    )
  )
    throw new Error('Selected artwork is no longer available.');
  const copied = placed ?? mergeArtworkSubsets(targets);
  if (!copied.contours.length) throw new Error('Select artwork before transferring it.');
  const selected = new Map(targets.map(({ layerId, ids }) => [layerId, new Set(ids)]));
  // Transfers create an independent resolved snapshot; moved source geometry bakes any enabled replacements.
  const destination = {
    ...newArtworkLayer(newId, nextArtworkLayerName(layers), copied, layers),
    viewMode: source.viewMode ?? 'filled',
  };
  return [
    ...layers.map((layer) => {
      const ids = selected.get(layer.id);
      if (!move || !ids || !layer.geometry) return layer;
      const remaining = artworkSubset(
        layer.geometry,
        selectionItems(layer.geometry)
          .filter((item) => !ids.has(item.id))
          .map((item) => item.id),
      );
      return {
        ...bakeReplacements(layer),
        geometry: remaining,
        boundsMm: remaining.boundsMm,
        artworkEdited: true,
        objectMetadata: [],
      };
    }),
    destination,
  ];
}

// Copy current resolved material in world millimetres, irrespective of layer visibility/opacity.
// Originals retain source/history; copies deliberately have no invented Gerber provenance.
export function copySelectedLayers(
  layers: readonly BoardLayer<GeometryDocument>[],
  ids: readonly string[],
  merge: boolean,
  makeId: () => string,
  maxLayers = importLimits.files,
): readonly BoardLayer<GeometryDocument>[] {
  const selected = layers.filter((layer) => ids.includes(layer.id));
  if (!selected.length || new Set(ids).size !== selected.length)
    throw new Error('Select available layers before copying.');
  if (selected.some((layer) => layer.state !== 'ready' || !layer.geometry))
    throw new Error('Only ready layers can be copied or merged.');
  if (layers.length + (merge ? 1 : selected.length) > maxLayers)
    throw new Error(`${maxLayers} layer limit reached; remove layers before copying.`);
  const result = [...layers];
  let combined = resolveExposures([]);
  for (const layer of selected) {
    const geometry = layer.geometry as GeometryDocument;
    // Empty artwork is valid; paste rejects empty clipboards, so skip it in a union.
    if (merge) {
      if (geometry.contours.length) combined = pasteArtwork(combined, geometry);
    } else {
      const id = makeId();
      if (result.some((existing) => existing.id === id))
        throw new Error('New layer ID already exists.');
      const base = `${layer.displayName} copy`;
      let name = base;
      for (let number = 2; result.some((existing) => existing.displayName === name); number++)
        name = `${base} ${number}`;
      result.push({
        ...newArtworkLayer(id, name, geometry, result),
        viewMode: layer.viewMode ?? 'filled',
        opacity: layer.opacity,
      });
    }
  }
  if (merge) {
    const id = makeId();
    if (result.some((existing) => existing.id === id))
      throw new Error('New layer ID already exists.');
    result.push(newArtworkLayer(id, nextArtworkLayerName(result), combined, result));
  }
  return result;
}
