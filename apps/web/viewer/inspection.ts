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
// Reverse paint order for topmost-first cycling; operands remain distinct from resolved artwork hits.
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
// Bounds overlap is a broad-phase provenance query, not attribution of Boolean material contributions.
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
  // A transferred contour may originate in a different layer.
  const span = pick.sourceIndex === null ? undefined : pick.metadata?.span;
  return span ? source.slice(span.startOffset, span.endOffset) : '';
}
export type RelatedCriterion = 'dcode' | 'net' | 'component';
export function relatedValue(pick: InspectPick, criterion: RelatedCriterion): string | null {
  const metadata = pick.metadata;
  if (!metadata) return null;
  if (criterion === 'dcode')
    return pick.sourceIndex === null || metadata.aperture === null
      ? null
      : String(metadata.aperture);
  return (
    (criterion === 'net'
      ? metadata.objectAttributes['.N']?.find(Boolean)
      : (metadata.objectAttributes['.C']?.[0] ?? metadata.objectAttributes['.P']?.[0])) || null
  );
}
// D-codes are file-local; net/component comparisons use supplied metadata across visible layers.
export function relatedSources(
  pick: InspectPick,
  layers: readonly InspectionLayer[],
  criterion: RelatedCriterion,
): readonly InspectPick[] {
  const value = relatedValue(pick, criterion);
  if (value === null) return [];
  const candidates = layers.flatMap(({ sources, artwork }) => (sources.length ? sources : artwork));
  if (criterion === 'net') {
    const nets = new Set(pick.metadata?.objectAttributes['.N']?.filter(Boolean));
    const pin = pick.metadata?.objectAttributes['.P'];
    return candidates.filter((source) =>
      source.metadata?.objectAttributes['.N']?.some((net) => {
        if (!nets.has(net)) return false;
        if (net !== 'N/C' || source.key === pick.key) return true;
        const other = source.metadata?.objectAttributes['.P'];
        return !!pin?.[1] && pin[0] === other?.[0] && pin[1] === other?.[1];
      }),
    );
  }
  return candidates.filter(
    (source) =>
      (criterion !== 'dcode' || source.layer.id === pick.layer.id) &&
      relatedValue(source, criterion) === value,
  );
}
export function apertureDescription(metadata: ObjectAttributeSnapshot): string {
  const definition = metadata.definition;
  if (!definition) return metadata.aperture === null ? 'Region' : 'Definition unavailable';
  const values = definition.modifiers.map(Number),
    scale = definition.units === 'in' ? 25.4 : 1;
  const mm = (index: number) => ((values[index] ?? 0) * scale).toFixed(6);
  const template = definition.template;
  if (!['C', 'R', 'O', 'P'].includes(template)) return `${template} · macro/block parameters`;
  let result =
    template === 'C'
      ? `Circle · diameter ${mm(0)} mm`
      : template === 'P'
        ? `Polygon · diameter ${mm(0)} mm · ${values[1]} sides · ${values[2] ?? 0}°`
        : `${template === 'R' ? 'Rectangle' : 'Obround'} · ${mm(0)} × ${mm(1)} mm`;
  const holeStart = template === 'C' ? 1 : template === 'P' ? 3 : 2;
  if (values[holeStart])
    result +=
      values.length > holeStart + 1
        ? ` · aperture hole ${mm(holeStart)} × ${mm(holeStart + 1)} mm`
        : ` · circular aperture hole ${mm(holeStart)} mm`;
  return result;
}
export function sourceContext(pick: InspectPick): string {
  const source =
    typeof pick.layer.source === 'string'
      ? pick.layer.source
      : new TextDecoder().decode(pick.layer.source);
  // A transferred contour may originate in a different layer.
  const span = pick.sourceIndex === null ? undefined : pick.metadata?.span;
  if (!span) return '';
  const start = Math.max(0, span.startLine - 3),
    end = span.endLine + 2;
  return source
    .split(/\r?\n/)
    .slice(start, end)
    .map((line, index) => `${start + index + 1}: ${line}`)
    .join('\n');
}
