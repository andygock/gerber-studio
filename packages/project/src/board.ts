import { type GeometryDocument, unionBounds } from '@gerber-studio/geometry';
import type { BoardDocument, BoardLayer } from '@gerber-studio/shared';

export const emptyBoard: BoardDocument<GeometryDocument> = {
  id: 'board',
  worldUnits: 'mm',
  layers: [],
  boundsMm: null,
};

// Bounds include hidden layers so changing visibility does not redefine the board extent.
export function withLayers(
  layers: readonly BoardLayer<GeometryDocument>[],
): BoardDocument<GeometryDocument> {
  return { ...emptyBoard, layers, boundsMm: unionBounds(layers.map((layer) => layer.boundsMm)) };
}
