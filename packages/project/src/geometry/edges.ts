import { type BoundaryEdge, boundaryEdges, type GeometryDocument } from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';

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
