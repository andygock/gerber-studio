import {
  boundaryEdges,
  distanceToEdge,
  findPatternMatches,
  itemContains,
  type SelectionIndex,
  type SelectionItem,
} from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';
import { mirrorTransform } from '../artwork/mirror';
import { type Centroid, normaliseHeading, validCentroidCoordinate, validPadRadius } from './model';

// A transform maps both the point and its heading, including the reversal under reflection.
export type CentroidTransform = {
  angle: number;
  flipped?: boolean;
  origin: PointMm;
  destination: PointMm;
};

export function transformCentroids(
  points: readonly Centroid[],
  { angle, flipped, origin, destination }: CentroidTransform,
): Centroid[] {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return points.map((point) => {
    const x = (point.position.x - origin.x) * (flipped ? -1 : 1);
    const y = point.position.y - origin.y;
    const position = { x: destination.x + x * c - y * s, y: destination.y + x * s + y * c };
    if (!validCentroidCoordinate(position.x) || !validCentroidCoordinate(position.y))
      throw new Error('Transformed centroids exceed the world coordinate limit.');
    const heading =
      point.angle === null
        ? null
        : normaliseHeading((flipped ? 180 - point.angle : point.angle) + (angle * 180) / Math.PI);
    return { ...point, position, angle: heading };
  });
}

export function centroidMirror(first: PointMm, second: PointMm): CentroidTransform {
  const transform = mirrorTransform([first, second]);
  if (!transform) throw new Error('Mirror line needs two distinct points.');
  // Use the same rotation as artwork mirroring, expressed around a fixed point on the axis.
  return { angle: transform.angle, flipped: true, origin: first, destination: first };
}

// A disk intersects filled material if its centre is in material or reaches any boundary.
// Hole edges count as contact, while a disk wholly inside a hole does not. Use analytic arcs.
function diskHits(item: SelectionItem, position: PointMm, radius: number): boolean {
  return (
    itemContains(item, position) ||
    item.geometry.contours.some((contour) =>
      boundaryEdges(contour).some((edge) => distanceToEdge(position, edge) <= radius),
    )
  );
}

// Each layer contributes one ordered hit list per placement, including empty lists.
export function centroidSelection(
  indexes: readonly SelectionIndex[],
  positions: readonly PointMm[],
  radius: number,
) {
  if (!validPadRadius(radius))
    throw new Error('Enter a positive pad selection radius in millimetres.');
  let work = 0;
  return indexes.map((index) => {
    const unique = new Set<SelectionItem>();
    const shared = new Set<string>();
    const groups = positions.map(({ x, y }) => {
      const hits: SelectionItem[] = [];
      for (const item of index.query({
        min: { x: x - radius, y: y - radius },
        max: { x: x + radius, y: y + radius },
      })) {
        work++;
        for (const contour of item.geometry.contours)
          work += contour.kind === 'circle' ? 1 : contour.vertices.length;
        // Bound repeated broad-phase hits and exact boundary work before replacing the selection.
        if (work > 2_000_000)
          throw new Error(
            'Pad selection exceeds the search limit. Use fewer designators or a smaller radius.',
          );
        // Earlier hits still need an exact contact check to detect shared pads.
        if (!diskHits(item, { x, y }, radius)) continue;
        if (unique.has(item)) shared.add(item.id);
        unique.add(item);
        hits.push(item);
      }
      return hits;
    });
    return { items: [...unique], groups, shared };
  });
}

// Compare whole groups against representatives using Matching's rigid boundary and hole checks.
// A tolerance match can be non-transitive, so only direct matches to a representative share a class.
export function countCentroidGroupShapes(
  groups: readonly (readonly SelectionItem[])[],
  toleranceMm: number,
): number | null {
  const representatives = new Map<number, SelectionItem[][]>();
  // Keep the synchronous selection responsive. Any unverified comparison makes the count unknown.
  const deadline = Date.now() + 150;
  let comparisons = 0;
  let count = 0;
  for (const group of groups) {
    const choices = representatives.get(group.length) ?? [];
    if (group.length > 64) return null;
    const target = group.map((item, index) => ({ ...item, id: `target-${index}` }));
    const targetKey = target
      .map(({ id }) => id)
      .sort()
      .join(',');
    let matched = false;
    for (const source of choices) {
      if (++comparisons > 2048 || Date.now() >= deadline) return null;
      try {
        const result = findPatternMatches(
          [...source, ...target],
          source.map(({ id }) => id),
          { toleranceMm, maxWork: 100_000, maxTimeMs: deadline - Date.now() },
        );
        if (result.matches.some(({ itemIds }) => itemIds.join(',') === targetKey)) {
          matched = true;
          break;
        }
        if (result.status !== 'complete' || result.uncertain) return null;
      } catch {
        // Matching can decline an ill-conditioned pattern, such as coincident cross-layer centres.
        return null;
      }
    }
    if (matched) continue;
    choices.push(group.map((item, index) => ({ ...item, id: `source-${index}` })));
    representatives.set(group.length, choices);
    count++;
  }
  return count;
}
