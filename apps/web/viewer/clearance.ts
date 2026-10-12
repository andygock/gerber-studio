import {
  type BoundaryEdge,
  containsPoint,
  edgePoint,
  type GeometryDocument,
} from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';
import { distance, geometryEdges, nearestPoint, onArc } from './measurements';

// Witnesses and distance are world millimetres; contact includes overlap unresolved within boundary uncertainty.
export interface ClearanceResult {
  readonly a: PointMm;
  readonly b: PointMm;
  readonly distance: number;
  readonly relation: 'gap' | 'overlap' | 'contact';
  readonly uncertaintyMm: number;
}
// Analytic coincidence epsilon is 1e-9 mm; the larger grid/approximation budgets are reported separately.
const EPS = 1e-9;
const cross = (a: PointMm, b: PointMm) => a.x * b.y - a.y * b.x;
const subtract = (a: PointMm, b: PointMm): PointMm => ({ x: a.x - b.x, y: a.y - b.y });
const at = (a: PointMm, direction: PointMm, t: number): PointMm => ({
  x: a.x + direction.x * t,
  y: a.y + direction.y * t,
});

/** All stationary pairs and intersections of finite lines/circular arcs, without tessellation. */
export function closestEdges(a: BoundaryEdge, b: BoundaryEdge) {
  // Endpoints cover constrained minima; each branch adds interior stationary pairs and intersections.
  let best = { a: a.start, b: b.start, distance: distance(a.start, b.start) };
  const add = (left: PointMm, right: PointMm) => {
    const d = distance(left, right);
    if (d < best.distance) best = { a: left, b: right, distance: d };
  };
  for (const point of [a.start, a.end]) add(point, nearestPoint(point, b));
  for (const point of [b.start, b.end]) add(nearestPoint(point, a), point);
  if (!a.arc && !b.arc) {
    const u = subtract(a.end, a.start),
      v = subtract(b.end, b.start),
      w = subtract(b.start, a.start),
      denominator = cross(u, v);
    if (denominator) {
      const t = cross(w, v) / denominator,
        s = cross(w, u) / denominator;
      if (t >= 0 && t <= 1 && s >= 0 && s <= 1) {
        const p = at(a.start, u, t);
        add(p, p);
      }
    }
  } else if (a.arc && b.arc) {
    const left = a.arc,
      right = b.arc,
      delta = subtract(right.centre, left.centre),
      d = Math.hypot(delta.x, delta.y);
    if (d) {
      const unit = { x: delta.x / d, y: delta.y / d };
      // Interior circle-pair extrema lie on the centre line, but candidates must belong to both finite arcs.
      for (const signA of [-1, 1])
        for (const signB of [-1, 1]) {
          const p = at(left.centre, unit, signA * left.radius),
            q = at(right.centre, unit, signB * right.radius);
          if (onArc(a, p) && onArc(b, q)) add(p, q);
        }
      if (
        d <= left.radius + right.radius + EPS &&
        d >= Math.abs(left.radius - right.radius) - EPS
      ) {
        const x = (left.radius ** 2 - right.radius ** 2 + d * d) / (2 * d);
        const h = Math.sqrt(Math.max(0, left.radius ** 2 - x * x));
        const base = at(left.centre, unit, x),
          normal = { x: -unit.y, y: unit.x };
        for (const sign of [-1, 1]) {
          const p = at(base, normal, h * sign);
          if (onArc(a, p) && onArc(b, p)) add(p, p);
        }
      }
    }
  } else {
    const line = a.arc ? b : a,
      curved = a.arc ? a : b,
      arc = curved.arc;
    if (!arc) throw new Error('Missing clearance arc.');
    const u = subtract(line.end, line.start),
      length2 = u.x ** 2 + u.y ** 2;
    const pair = (p: PointMm, q: PointMm) => (a.arc ? add(q, p) : add(p, q));
    if (length2) {
      const length = Math.sqrt(length2),
        normal = { x: -u.y / length, y: u.x / length };
      for (const sign of [-1, 1]) {
        const p = at(arc.centre, normal, sign * arc.radius);
        if (onArc(curved, p)) pair(nearestPoint(p, line), p);
      }
      const v = subtract(line.start, arc.centre),
        dot = v.x * u.x + v.y * u.y;
      const discriminant = dot * dot - length2 * (v.x * v.x + v.y * v.y - arc.radius ** 2);
      if (discriminant >= 0)
        for (const sign of [-1, 1]) {
          const t = (-dot + sign * Math.sqrt(discriminant)) / length2;
          if (t >= 0 && t <= 1) {
            const p = at(line.start, u, t);
            if (onArc(curved, p)) pair(p, p);
          }
        }
    }
  }
  return best;
}
export function measureClearance(left: GeometryDocument, right: GeometryDocument): ClearanceResult {
  const a = geometryEdges(left),
    b = geometryEdges(right);
  if (!a.length || !b.length) throw new Error('Clearance requires two non-empty artwork items.');
  if (a.length * b.length > 200_000)
    throw new Error('Clearance exceeds 200000 boundary pairs. Choose smaller items.');
  let best = { a: a[0]?.start as PointMm, b: b[0]?.start as PointMm, distance: Infinity };
  let work = 0;
  const budget = (cost: number) => {
    work += cost;
    if (work > 2_000_000)
      throw new Error('Clearance exceeds 2000000 query steps. Choose smaller items.');
  };
  const contacts: PointMm[] = [];
  for (const first of a)
    for (const second of b) {
      budget(1);
      const candidate = closestEdges(first, second);
      if (candidate.distance < best.distance) best = candidate;
      if (candidate.distance <= EPS && contacts.length < 1000) contacts.push(candidate.a);
    }
  const strictlyInside = (
    point: PointMm,
    geometry: GeometryDocument,
    edges: readonly BoundaryEdge[],
  ) => {
    budget(edges.length * 3);
    return (
      containsPoint(geometry, point) &&
      edges.every((edge) => distance(point, nearestPoint(point, edge)) > EPS)
    );
  };
  let overlap = false,
    witness: PointMm | null = null;
  for (const [own, other, edges] of [
    [a, right, b],
    [b, left, a],
  ] as const) {
    for (const edge of own)
      for (const point of [edge.start, edgePoint(edge, 0.5)]) {
        if (strictlyInside(point, other, edges)) {
          overlap = true;
          witness = point;
          break;
        }
      }
  }
  // Interior witnesses establish overlap. When no witness is found at zero separation,
  // report contact/overlap together rather than assert that material only touches.
  if (!overlap && best.distance <= EPS) {
    const step = Math.max(
      EPS * 10,
      Math.min(
        0.00001,
        ...[left, right].map((g) =>
          g.boundsMm
            ? Math.min(g.boundsMm.max.x - g.boundsMm.min.x, g.boundsMm.max.y - g.boundsMm.min.y) /
              1000
            : 0.00001,
        ),
      ),
    );
    const probes = [
      ...contacts,
      ...a.map((edge) => edgePoint(edge, 0.5)),
      ...b.map((edge) => edgePoint(edge, 0.5)),
    ];
    outer: for (const point of probes)
      for (let i = 0; i < 16; i++) {
        const probe = {
          x: point.x + step * Math.cos((i * Math.PI) / 8),
          y: point.y + step * Math.sin((i * Math.PI) / 8),
        };
        if (strictlyInside(probe, left, a) && strictlyInside(probe, right, b)) {
          overlap = true;
          witness = probe;
          break outer;
        }
      }
  }
  // Add both boundary budgets; exact contours still carry the 1 nm coordinate-grid allowance.
  const uncertaintyMm =
    (left.approximated ? left.toleranceMm : 0.000001) +
    (right.approximated ? right.toleranceMm : 0.000001);
  if (overlap && witness)
    return { a: witness, b: witness, distance: 0, relation: 'overlap', uncertaintyMm };
  return { ...best, relation: best.distance <= uncertaintyMm ? 'contact' : 'gap', uncertaintyMm };
}
