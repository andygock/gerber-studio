import {
  contourArea,
  contourBounds,
  type GeometryDocument,
  type SelectionItem,
  selectionItems,
  shapeContours,
  unionBounds,
} from '@gerber-studio/geometry';
import type { BoardDocument, BoardLayer, ObjectAttributeSnapshot } from '@gerber-studio/shared';

// Resolved material picks have an item; source operand picks instead carry explicit command metadata.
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
        const retained = new Map<string, ObjectAttributeSnapshot>();
        for (const anchor of geometry.gerberAnchors ?? []) {
          if (anchor.provenance)
            retained.set(`item-${anchor.contour}`, {
              span: anchor.provenance.span,
              aperture: anchor.provenance.aperture,
              polarity: 'dark',
              apertureAttributes: anchor.apertureAttributes ?? {},
              objectAttributes: anchor.objectAttributes ?? {},
            });
        }
        artwork = selectionItems(geometry).map((item) => ({
          key: `${layer.id}:${item.id}`,
          layer,
          item,
          geometry: item.geometry,
          metadata: retained.get(item.id) ?? null,
          sourceIndex: null,
          label: `${layer.displayName} · ${item.id}`,
        }));
      } catch (cause) {
        error = cause instanceof Error ? cause.message : 'Item inspection unavailable.';
      }
      // Reconstruct operands only for provenance inspection; they may be clear or covered by later commands.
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
