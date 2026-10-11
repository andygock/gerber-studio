import {
  containsPoint,
  contourArea,
  contourBounds,
  contourContains,
  type GeometryDocument,
  itemContains,
  type SelectionItem,
  selectionItems,
  shapeContours,
  unionBounds,
} from '@gerber-studio/geometry';
import type {
  BoardDocument,
  BoardLayer,
  ObjectAttributeSnapshot,
  PointMm,
} from '@gerber-studio/shared';

export interface InspectPick {
  readonly key: string;
  readonly layer: BoardLayer<GeometryDocument>;
  readonly item: SelectionItem | null;
  readonly geometry: GeometryDocument;
  readonly metadata: ObjectAttributeSnapshot | null;
  readonly sourceIndex: number | null;
  readonly label: string;
  readonly operandPolarity?: 'dark' | 'clear';
}
export interface InspectionLayer {
  readonly layer: BoardLayer<GeometryDocument>;
  readonly artwork: readonly InspectPick[];
  readonly sources: readonly InspectPick[];
  readonly error: string | null;
}
export function inspectionLayers(
  board: BoardDocument<GeometryDocument>,
): readonly InspectionLayer[] {
  return board.layers
    .filter(
      (layer) => layer.visible && layer.opacity > 0 && layer.state === 'ready' && layer.geometry,
    )
    .map((layer) => {
      const geometry = layer.geometry as GeometryDocument;
      let artwork: InspectPick[] = [],
        error: string | null = null;
      try {
        artwork = selectionItems(geometry).map((item) => ({
          key: `${layer.id}:${item.id}`,
          layer,
          item,
          geometry: item.geometry,
          metadata: null,
          sourceIndex: null,
          label: `${layer.displayName} · ${item.id}`,
        }));
      } catch (cause) {
        error = cause instanceof Error ? cause.message : 'Item inspection unavailable.';
      }
      const sources = (geometry.sourceOperations ?? []).map((source, index): InspectPick => {
        const contours = shapeContours(source.shape);
        const operand: GeometryDocument = {
          shapes: [source.shape],
          contours,
          boundsMm: unionBounds(contours.map(contourBounds)),
          areaMm2: contours.reduce((sum, c) => sum + (c.depth % 2 ? -1 : 1) * contourArea(c), 0),
          components: contours.filter((c) => c.depth % 2 === 0).length,
          holes: contours.filter((c) => c.depth % 2 === 1).length,
          approximated: source.shape.kind === 'compound' && !!source.shape.approximated,
          toleranceMm: geometry.toleranceMm,
        };
        return {
          key: `${layer.id}:source-${index}`,
          layer,
          item: null,
          geometry: operand,
          metadata: source.metadata,
          operandPolarity: source.polarity,
          sourceIndex: index,
          label: `${layer.displayName} · ${source.metadata.aperture === null ? 'Region' : `D${source.metadata.aperture}`} · line ${source.metadata.span.startLine} · source ${index + 1}`,
        };
      });
      return { layer, artwork, sources, error };
    });
}
export function inspectionHits(layers: readonly InspectionLayer[], point: PointMm): InspectPick[] {
  return [...layers]
    .reverse()
    .flatMap(({ artwork, sources }) => [
      ...artwork.filter((pick) => pick.item && itemContains(pick.item, point)),
      ...sources
        .filter(
          (pick) =>
            containsPoint(pick.geometry, point) ||
            pick.geometry.contours.some(
              (contour) => contour.depth % 2 === 0 && contourContains(contour, point),
            ),
        )
        .reverse(),
    ]);
}
export function sourcesInBounds(
  pick: InspectPick,
  layers: readonly InspectionLayer[],
): readonly InspectPick[] {
  const bounds = pick.geometry.boundsMm;
  if (!bounds) return [];
  return (layers.find(({ layer }) => layer.id === pick.layer.id)?.sources ?? []).filter(
    (source) => {
      const b = source.geometry.boundsMm;
      return (
        b &&
        b.min.x <= bounds.max.x &&
        b.max.x >= bounds.min.x &&
        b.min.y <= bounds.max.y &&
        b.max.y >= bounds.min.y
      );
    },
  );
}
export function sourceText(pick: InspectPick): string {
  const source =
    typeof pick.layer.source === 'string'
      ? pick.layer.source
      : new TextDecoder().decode(pick.layer.source);
  const span = pick.metadata?.span;
  return span ? source.slice(span.startOffset, span.endOffset) : '';
}
