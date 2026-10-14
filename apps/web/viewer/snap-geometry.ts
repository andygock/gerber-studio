import { type BoundaryEdge, edgePoint } from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';
import { distance, nearestPoint, onArc } from './measurements';

export const snapModes = [
  'endpoint',
  'midpoint',
  'center',
  'geometric-center',
  'quadrant',
  'intersection',
  'perpendicular',
  'tangent',
  'nearest',
  'node',
  'insertion',
] as const;
export type SnapMode =
  | (typeof snapModes)[number]
  | 'extension'
  | 'parallel'
  | 'apparent-intersection';
export type SnapOverride = SnapMode | 'none';
export const snapLabels: Record<SnapOverride, string> = {
  none: 'None',
  endpoint: 'Endpoint',
  midpoint: 'Midpoint',
  center: 'Center',
  'geometric-center': 'Geometric Center',
  quadrant: 'Quadrant',
  intersection: 'Intersection',
  perpendicular: 'Perpendicular',
  tangent: 'Tangent',
  nearest: 'Nearest',
  node: 'Node',
  insertion: 'Insertion',
  extension: 'Extension',
  parallel: 'Parallel',
  'apparent-intersection': 'Apparent Intersection',
};
// Numerical membership guard is 1 nm; this is query round-off, not a geometry repair tolerance.
const epsilon = 1e-9;
const cross = (a: PointMm, b: PointMm) => a.x * b.y - a.y * b.x;
const vector = (a: PointMm, b: PointMm) => ({ x: b.x - a.x, y: b.y - a.y });
const add = (a: PointMm, b: PointMm, t: number) => ({ x: a.x + b.x * t, y: a.y + b.y * t });
function onEdge(edge: BoundaryEdge, p: PointMm, extended: boolean) {
  if (extended) return true;
  return edge.arc ? onArc(edge, p) : distance(nearestPoint(p, edge), p) <= epsilon;
}
// Analytic line/circle intersections, filtered to directed finite arcs/segments. Coincident boundaries
// have no unique intersection. Apparent intersection extends straight lines only, never circles.
export function edgeIntersections(a: BoundaryEdge, b: BoundaryEdge, apparent = false): PointMm[] {
  let points: PointMm[] = [];
  if (!a.arc && !b.arc) {
    const u = vector(a.start, a.end),
      v = vector(b.start, b.end),
      d = cross(u, v);
    if (Math.abs(d) <= 1e-12 * Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) return [];
    points = [add(a.start, u, cross(vector(a.start, b.start), v) / d)];
  } else if (a.arc && b.arc) {
    const x = a.arc,
      y = b.arc,
      d = distance(x.centre, y.centre);
    if (d <= epsilon || d > x.radius + y.radius || d < Math.abs(x.radius - y.radius)) return [];
    const along = (x.radius ** 2 - y.radius ** 2 + d * d) / (2 * d);
    const height = Math.sqrt(Math.max(0, x.radius ** 2 - along ** 2));
    const u = { x: (y.centre.x - x.centre.x) / d, y: (y.centre.y - x.centre.y) / d },
      foot = add(x.centre, u, along);
    points = [add(foot, { x: -u.y, y: u.x }, height), add(foot, { x: -u.y, y: u.x }, -height)];
  } else {
    const circle = a.arc ?? b.arc,
      line = a.arc ? b : a;
    if (!circle) return [];
    const u = vector(line.start, line.end),
      v = vector(circle.centre, line.start),
      aa = u.x ** 2 + u.y ** 2;
    if (!aa) return [];
    // Project first to avoid subtracting huge quadratic terms for a small circle far from the datum.
    const t = -(u.x * v.x + u.y * v.y) / aa,
      foot = add(line.start, u, t);
    const heightSquared = circle.radius ** 2 - distance(foot, circle.centre) ** 2;
    if (heightSquared < 0) return [];
    const offset = Math.sqrt(heightSquared / aa);
    points = [add(line.start, u, t + offset), add(line.start, u, t - offset)];
  }
  return points.filter(
    (p) =>
      Number.isFinite(p.x) &&
      Number.isFinite(p.y) &&
      onEdge(a, p, apparent && !a.arc) &&
      onEdge(b, p, apparent && !b.arc),
  );
}
// Constraint snaps use the command's accepted base point, not the moving cursor as their reference.
export function edgeSnapPoints(
  edge: BoundaryEdge,
  mode: SnapMode,
  cursor: PointMm,
  base?: PointMm,
): PointMm[] {
  const arc = edge.arc;
  switch (mode) {
    case 'endpoint':
      return arc && Math.abs(arc.sweep) >= 2 * Math.PI - 1e-10 ? [] : [edge.start, edge.end];
    case 'midpoint':
      return arc && Math.abs(arc.sweep) >= 2 * Math.PI - 1e-10 ? [] : [edgePoint(edge, 0.5)];
    case 'center':
      return arc ? [arc.centre] : [];
    case 'quadrant':
      return arc
        ? [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]
            .map((a) => ({
              x: arc.centre.x + arc.radius * Math.cos(a),
              y: arc.centre.y + arc.radius * Math.sin(a),
            }))
            .filter((p) => onArc(edge, p))
        : [];
    case 'nearest':
      return [nearestPoint(cursor, edge)];
    case 'perpendicular': {
      if (!base) return [];
      if (arc) {
        const d = distance(base, arc.centre);
        if (d <= epsilon) return [];
        const u = { x: (base.x - arc.centre.x) / d, y: (base.y - arc.centre.y) / d };
        return [add(arc.centre, u, arc.radius), add(arc.centre, u, -arc.radius)].filter((p) =>
          onArc(edge, p),
        );
      }
      const foot = projectLine(base, edge.start, edge.end);
      return onEdge(edge, foot, false) ? [foot] : [];
    }
    case 'tangent': {
      if (!base || !arc) return [];
      const d = distance(base, arc.centre);
      if (d < arc.radius || !d) return [];
      const a = Math.atan2(base.y - arc.centre.y, base.x - arc.centre.x),
        offset = Math.acos(arc.radius / d);
      return [a + offset, a - offset]
        .map((angle) => ({
          x: arc.centre.x + arc.radius * Math.cos(angle),
          y: arc.centre.y + arc.radius * Math.sin(angle),
        }))
        .filter((p) => onArc(edge, p));
    }
    case 'extension': {
      if (arc) {
        const d = distance(cursor, arc.centre);
        if (!d) return [];
        const p = add(arc.centre, vector(arc.centre, cursor), arc.radius / d);
        return onArc(edge, p) ? [] : [p];
      }
      const p = projectLine(cursor, edge.start, edge.end);
      return onEdge(edge, p, false) ? [] : [p];
    }
    case 'parallel':
      return !arc && base
        ? [projectLine(cursor, base, add(base, vector(edge.start, edge.end), 1))]
        : [];
    default:
      return [];
  }
}
function projectLine(p: PointMm, start: PointMm, end: PointMm): PointMm {
  const u = vector(start, end),
    d = u.x ** 2 + u.y ** 2;
  return d ? add(start, u, ((p.x - start.x) * u.x + (p.y - start.y) * u.y) / d) : start;
}
