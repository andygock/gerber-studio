import type { DrawingPrimitive, PointMm } from '@gerber-studio/shared';
import { primitiveVertices } from './drawing';

type Path = Extract<DrawingPrimitive, { kind: 'line' | 'polyline' }>;
const cross = (a: PointMm, b: PointMm) => a.x * b.y - a.y * b.x;
const minus = (a: PointMm, b: PointMm) => ({ x: a.x - b.x, y: a.y - b.y });
const along = (a: PointMm, b: PointMm, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const at = (points: readonly PointMm[], i: number): PointMm => {
  const point = points[i];
  if (!point) throw new Error('Missing path vertex.');
  return point;
};

// Parameters stay on exact centrelines; physical stroke width is regenerated after the edit.
// Circle intersections are analytic, and all other supported boundaries are finite straight edges.
function intersections(a: PointMm, b: PointMm, boundary: DrawingPrimitive): number[] {
  const d = minus(b, a);
  if (boundary.kind === 'circle') {
    const v = minus(a, boundary.centre),
      aa = d.x * d.x + d.y * d.y;
    const bb = 2 * (v.x * d.x + v.y * d.y),
      cc = v.x * v.x + v.y * v.y - boundary.radius ** 2;
    const discriminant = bb * bb - 4 * aa * cc;
    if (aa <= 1e-18 || discriminant < 0) return [];
    return [(-bb - Math.sqrt(discriminant)) / (2 * aa), (-bb + Math.sqrt(discriminant)) / (2 * aa)];
  }
  const vertices = primitiveVertices(boundary);
  const closed = (boundary.kind !== 'line' && boundary.kind !== 'polyline') || boundary.closed;
  const result: number[] = [];
  for (let i = 0; i < vertices.length - (closed ? 0 : 1); i++) {
    const c = at(vertices, i),
      e = minus(at(vertices, (i + 1) % vertices.length), c);
    const denominator = cross(d, e);
    if (Math.abs(denominator) < 1e-12) continue;
    const v = minus(c, a),
      t = cross(v, e) / denominator,
      u = cross(v, d) / denominator;
    if (u >= -1e-9 && u <= 1 + 1e-9) result.push(t);
  }
  return result;
}
function path(p: DrawingPrimitive): Path {
  if ((p.kind !== 'line' && p.kind !== 'polyline') || p.closed)
    throw new Error('Choose an open line or polyline.');
  return p;
}
function nearest(points: readonly PointMm[], pick: PointMm): number {
  let distance = Infinity,
    position = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = at(points, i),
      b = at(points, i + 1),
      d = minus(b, a);
    const t = Math.max(
      0,
      Math.min(1, ((pick.x - a.x) * d.x + (pick.y - a.y) * d.y) / (d.x * d.x + d.y * d.y)),
    );
    const point = along(a, b, t),
      delta = Math.hypot(point.x - pick.x, point.y - pick.y);
    if (delta < distance) {
      distance = delta;
      position = i + t;
    }
  }
  return position;
}
function slice(p: Path, from: number, to: number): Path | null {
  if (to - from < 1e-9) return null;
  const point = (t: number) =>
    t >= p.points.length - 1
      ? at(p.points, p.points.length - 1)
      : along(at(p.points, Math.floor(t)), at(p.points, Math.floor(t) + 1), t % 1);
  const points = [point(from), ...p.points.filter((_, i) => i > from && i < to), point(to)];
  return { ...p, kind: points.length === 2 ? 'line' : 'polyline', points };
}
export function trimPath(
  primitive: DrawingPrimitive,
  boundary: DrawingPrimitive,
  pick: PointMm,
): readonly DrawingPrimitive[] {
  const p = path(primitive),
    end = p.points.length - 1,
    hit = nearest(p.points, pick);
  const cuts = p.points.slice(0, -1).flatMap((a, i) =>
    intersections(a, at(p.points, i + 1), boundary)
      .filter((t) => t >= -1e-9 && t <= 1 + 1e-9)
      .map((t) => i + Math.max(0, Math.min(1, t)))
      .filter((t) => t > 1e-9 && t < end - 1e-9),
  );
  if (!cuts.length) throw new Error('Boundary does not cross the path.');
  const lower = Math.max(0, ...cuts.filter((t) => t < hit)),
    upper = Math.min(end, ...cuts.filter((t) => t >= hit));
  return [slice(p, 0, lower), slice(p, upper, end)].filter(
    (value): value is Path => value !== null,
  );
}
export function extendPath(
  primitive: DrawingPrimitive,
  boundary: DrawingPrimitive,
  pick: PointMm,
): DrawingPrimitive {
  const p = path(primitive),
    last = p.points.length - 1;
  const start =
    Math.hypot(pick.x - at(p.points, 0).x, pick.y - at(p.points, 0).y) <
    Math.hypot(pick.x - at(p.points, last).x, pick.y - at(p.points, last).y);
  const index = start ? 0 : last,
    endpoint = at(p.points, index),
    neighbour = at(p.points, start ? 1 : last - 1);
  const next = along(neighbour, endpoint, 2);
  const ts = intersections(endpoint, next, boundary).filter((t) => t > 1e-9);
  if (!ts.length) throw new Error('No forward boundary intersection.');
  const point = along(endpoint, next, Math.min(...ts));
  return { ...p, points: p.points.map((value, i) => (i === index ? point : value)) };
}

// Break projects onto the nearest centreline segment; both retained ends share the exact split point.
export function breakPath(primitive: DrawingPrimitive, pick: PointMm): readonly DrawingPrimitive[] {
  const p = path(primitive),
    position = nearest(p.points, pick);
  if (position <= 1e-9 || position >= p.points.length - 1 - 1e-9)
    throw new Error('Pick an interior break point.');
  return [slice(p, 0, position), slice(p, position, p.points.length - 1)].filter(
    (value): value is Path => value !== null,
  );
}
export function breakPathDistance(
  primitive: DrawingPrimitive,
  distance: number,
): readonly DrawingPrimitive[] {
  const p = path(primitive);
  if (!Number.isFinite(distance) || distance <= 0)
    throw new Error('Enter an interior distance from the first vertex.');
  let remaining = distance;
  for (let i = 0; i < p.points.length - 1; i++) {
    const a = at(p.points, i),
      b = at(p.points, i + 1),
      length = Math.hypot(b.x - a.x, b.y - a.y);
    if (remaining < length) {
      // Distance entry owns this ordered segment even when another segment crosses the same point.
      const position = i + remaining / length;
      return [slice(p, 0, position), slice(p, position, p.points.length - 1)].filter(
        (value): value is Path => value !== null,
      );
    }
    if (Math.abs(remaining - length) < 1e-9 && i < p.points.length - 2)
      return [slice(p, 0, i + 1), slice(p, i + 1, p.points.length - 1)].filter(
        (value): value is Path => value !== null,
      );
    remaining -= length;
  }
  throw new Error('Distance reaches or exceeds the path end.');
}
export function joinPaths(first: DrawingPrimitive, second: DrawingPrimitive): DrawingPrimitive {
  const a = path(first),
    b = path(second);
  if (Math.abs(a.width - b.width) > 1e-9)
    throw new Error('Joined paths must have the same physical width.');
  for (const left of [a.points, [...a.points].reverse()])
    for (const right of [b.points, [...b.points].reverse()]) {
      const end = at(left, left.length - 1),
        start = at(right, 0);
      // One geometry-grid unit is the only joining tolerance; never bridge a visible gap silently.
      if (Math.hypot(end.x - start.x, end.y - start.y) <= 0.000001)
        return { ...a, kind: 'polyline', points: [...left, ...right.slice(1)] };
    }
  throw new Error('Path endpoints must coincide within 0.000001 mm.');
}
