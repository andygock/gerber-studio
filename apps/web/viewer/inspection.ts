import { containsPoint, contourContains, itemContains } from '@gerber-studio/geometry';
import type { InspectionLayer, InspectPick } from '@gerber-studio/project/geometry/inspection';
import type { ObjectAttributeSnapshot, PointMm } from '@gerber-studio/shared';

export {
  type InspectionLayer,
  type InspectPick,
  inspectionLayers,
} from '@gerber-studio/project/geometry/inspection';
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
