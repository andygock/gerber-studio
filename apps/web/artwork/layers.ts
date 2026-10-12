import { type GeometryDocument, resolveExposures } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';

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
