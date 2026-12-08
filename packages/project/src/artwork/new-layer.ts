import { type GeometryDocument, resolveExposures } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { availableLayerColour } from '../layers/colour.js';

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
  layers: readonly Pick<BoardLayer<GeometryDocument>, 'colour'>[] = [],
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
