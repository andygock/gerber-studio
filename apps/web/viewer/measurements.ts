import {
  type BoundaryEdge,
  boundaryEdges,
  containsPoint,
  edgePoint,
  type GeometryDocument,
} from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';
import type { InspectionLayer, InspectPick } from './inspection';

const TAU = 2 * Math.PI;
export const distance = (a: PointMm, b: PointMm) => Math.hypot(a.x - b.x, a.y - b.y);
// Check directed angular membership; callers supply points on the circle, so radius is not tested here.
export function onArc(edge: BoundaryEdge, point: PointMm): boolean {
  const arc = edge.arc;
  if (!arc) return false;
  const angle = Math.atan2(point.y - arc.centre.y, point.x - arc.centre.x);
  const travel =
    (((arc.sweep > 0 ? angle - arc.startAngle : arc.startAngle - angle) % TAU) + TAU) % TAU;
  return travel <= Math.abs(arc.sweep) + 1e-10 || TAU - travel <= 1e-10;
}
// Project onto the finite boundary: a radial arc projection outside its sweep falls back to endpoints.
export function nearestPoint(point: PointMm, edge: BoundaryEdge): PointMm {
  if (edge.arc) {
    const arc = edge.arc,
      length = distance(point, arc.centre);
    const candidate = length
      ? {
          x: arc.centre.x + ((point.x - arc.centre.x) * arc.radius) / length,
          y: arc.centre.y + ((point.y - arc.centre.y) * arc.radius) / length,
        }
      : edge.start;
    if (onArc(edge, candidate)) return candidate;
    return distance(point, edge.start) <= distance(point, edge.end) ? edge.start : edge.end;
  }
  const dx = edge.end.x - edge.start.x,
    dy = edge.end.y - edge.start.y;
  const t =
    dx || dy
      ? Math.max(
          0,
          Math.min(
            1,
            ((point.x - edge.start.x) * dx + (point.y - edge.start.y) * dy) / (dx * dx + dy * dy),
          ),
        )
      : 0;
  return { x: edge.start.x + dx * t, y: edge.start.y + dy * t };
}
export const geometryEdges = (geometry: GeometryDocument) =>
  geometry.contours.flatMap(boundaryEdges);
export interface SnapTarget {
  readonly point: PointMm;
  readonly label: string;
  readonly pick: InspectPick | null;
}
// The caller converts a screen-sized snap radius into millimetres; centres outrank endpoints and boundaries.
export function snapPoint(
  layers: readonly InspectionLayer[],
  point: PointMm,
  radius: number,
): SnapTarget {
  const candidates: { target: SnapTarget; distance: number; priority: number }[] = [];
  let work = 0;
  const add = (position: PointMm, label: string, pick: InspectPick, priority: number) => {
    const d = distance(position, point);
    if (d <= radius)
      candidates.push({
        target: { point: position, label: `${label} · ${pick.layer.displayName}`, pick },
        distance: d,
        priority,
      });
  };
  for (const { artwork } of [...layers].reverse())
    for (const pick of artwork) {
      const item = pick.item;
      if (
        !item ||
        item.bounds.min.x > point.x + radius ||
        item.bounds.max.x < point.x - radius ||
        item.bounds.min.y > point.y + radius ||
        item.bounds.max.y < point.y - radius
      )
        continue;
      add(item.centre, 'Centroid', pick, 0);
      for (const edge of geometryEdges(pick.geometry)) {
        // Exhaustion returns the original free point; a partial candidate list must not look like a verified snap.
        if (++work > 20_000) return { point, label: 'Snap limit — free point', pick: null };
        if (edge.arc) add(edge.arc.centre, 'Arc centre', pick, 0);
        if (!edge.arc || Math.abs(edge.arc.sweep) < TAU - 1e-10) {
          add(edge.start, 'Endpoint', pick, 1);
          add(edge.end, 'Endpoint', pick, 1);
        }
        add(nearestPoint(point, edge), 'Boundary', pick, 2);
      }
    }
  candidates.sort((a, b) => a.priority - b.priority || a.distance - b.distance);
  return candidates[0]?.target ?? { point, label: 'Free point', pick: null };
}
export function centreHit(
  layers: readonly InspectionLayer[],
  point: PointMm,
  radius: number,
): SnapTarget | null {
  // Contour bounds include hole centres, allowing annular pads to be measured without filling holes.
  for (const { artwork } of [...layers].reverse()) {
    const candidates = artwork.filter(
      (pick) =>
        pick.item &&
        (containsPoint(pick.geometry, point) || distance(pick.item.centre, point) <= radius),
    );
    candidates.sort(
      (a, b) => distance(a.item?.centre ?? point, point) - distance(b.item?.centre ?? point, point),
    );
    const pick = candidates[0];
    if (pick?.item)
      return {
        point: pick.item.centre,
        label: `Centroid · ${pick.layer.displayName} · ${pick.item.id}`,
        pick,
      };
  }
  return null;
}
export function distanceSummary(a: PointMm, b: PointMm) {
  return {
    distance: distance(a, b),
    dx: b.x - a.x,
    dy: b.y - a.y,
    angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
  };
}
export function arcDetails(geometry: GeometryDocument) {
  return geometryEdges(geometry)
    .filter((edge) => edge.arc)
    .map((edge) => ({
      point: edgePoint(edge, 0.5),
      radius: edge.arc?.radius ?? 0,
      sweep: ((edge.arc?.sweep ?? 0) * 180) / Math.PI,
    }));
}
