import {
  type BoundaryEdge,
  boundaryEdges,
  boundsQuery,
  type Contour,
  contourBounds,
  distanceToEdge,
  edgeLength,
  edgePoint,
  GEOMETRY_GRID_MM,
  scaledCoordinate,
} from '@gerber-studio/geometry';
import type { BoundsMm } from '@gerber-studio/shared';

type Comparison = 'match' | 'mismatch' | 'inconclusive';
type Interval = readonly [number, number];
const turn = 2 * Math.PI;
const positiveAngle = (angle: number) => ((angle % turn) + turn) % turn;
const ccwStart = ({ startAngle, sweep }: NonNullable<BoundaryEdge['arc']>) =>
  sweep < 0 ? startAngle + sweep : startAngle;

function samePoint(a: BoundaryEdge['start'], b: BoundaryEdge['start']): boolean {
  return a.x === b.x && a.y === b.y;
}

function joinProfileEdges(a: BoundaryEdge, b: BoundaryEdge): BoundaryEdge | undefined {
  if (!samePoint(a.end, b.start)) return;
  if (!a.arc && !b.arc) {
    const dx = BigInt(scaledCoordinate(a.end.x)) - BigInt(scaledCoordinate(a.start.x));
    const dy = BigInt(scaledCoordinate(a.end.y)) - BigInt(scaledCoordinate(a.start.y));
    const ex = BigInt(scaledCoordinate(b.end.x)) - BigInt(scaledCoordinate(a.end.x));
    const ey = BigInt(scaledCoordinate(b.end.y)) - BigInt(scaledCoordinate(a.end.y));
    if (dx * ey === dy * ex && dx * ex + dy * ey > 0n)
      return { start: a.start, end: b.end, arc: null };
  }
  if (!a.arc || !b.arc) return;
  const anchor = a.arc;
  const sign = Math.sign(anchor.sweep);
  const deviation =
    Math.hypot(anchor.centre.x - b.arc.centre.x, anchor.centre.y - b.arc.centre.y) +
    Math.abs(anchor.radius - b.arc.radius);
  if (Math.sign(b.arc.sweep) !== sign || deviation > GEOMETRY_GRID_MM) return;
  const expected = Math.abs(anchor.sweep) + Math.abs(b.arc.sweep);
  const endAngle = Math.atan2(b.end.y - anchor.centre.y, b.end.x - anchor.centre.x);
  const sweep = samePoint(a.start, b.end)
    ? turn
    : positiveAngle(sign * (endAngle - anchor.startAngle));
  // Keep the original support circle as the anchor for the whole run.
  // Recomputing the angle from the final endpoint avoids accumulated sweep error.
  if (sweep === 0 || Math.abs(sweep - expected) * anchor.radius > 2 * GEOMETRY_GRID_MM) return;
  return { start: a.start, end: b.end, arc: { ...anchor, sweep: sign * sweep } };
}

/** Remove segmentation seams while preserving corners and reversals at the geometry grid. */
export function continuousProfileEdges(edges: readonly BoundaryEdge[]): BoundaryEdge[] {
  const joined: BoundaryEdge[] = [];
  for (const edge of edges) {
    const last = joined.at(-1);
    const combined = last && joinProfileEdges(last, edge);
    if (combined) joined[joined.length - 1] = combined;
    else joined.push(edge);
  }
  const first = joined[0];
  const last = joined.at(-1);
  if (first && last && first !== last) {
    const closure = joinProfileEdges(last, first);
    if (closure) {
      joined[0] = closure;
      joined.pop();
    }
  }
  return joined;
}

function edgeBounds({ start, end, arc }: BoundaryEdge): BoundsMm {
  const min = { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) };
  const max = { x: Math.max(start.x, end.x), y: Math.max(start.y, end.y) };
  if (arc) {
    const begin = ccwStart(arc);
    const sweep = Math.abs(arc.sweep);
    const { centre, radius } = arc;
    const includes = (angle: number) => positiveAngle(angle - begin) <= sweep + 1e-12;
    if (includes(0)) max.x = Math.max(max.x, centre.x + radius);
    if (includes(Math.PI / 2)) max.y = Math.max(max.y, centre.y + radius);
    if (includes(Math.PI)) min.x = Math.min(min.x, centre.x - radius);
    if (includes((3 * Math.PI) / 2)) min.y = Math.min(min.y, centre.y - radius);
  }
  return { min, max };
}

function addCoverage(
  a: BoundaryEdge,
  b: BoundaryEdge,
  length: number,
  tolerance: number,
  intervals: Interval[],
) {
  const first = a.arc,
    second = b.arc;
  if (first && second) {
    // Points at equal angles differ by at most the centre displacement plus the radius difference.
    const bound =
      Math.hypot(first.centre.x - second.centre.x, first.centre.y - second.centre.y) +
      Math.abs(first.radius - second.radius);
    if (bound > tolerance) return;
    const sweep = Math.abs(first.sweep);
    const start = positiveAngle(ccwStart(second) - ccwStart(first));
    for (const left of [start - turn, start]) {
      const lo = Math.max(left, 0);
      const hi = Math.min(left + Math.abs(second.sweep), sweep);
      if (hi > lo) intervals.push([lo / sweep, hi / sweep]);
    }
  } else if (!first && !second && length > 0) {
    // Projection along the source line maps the target segment to an interval.
    // The perpendicular distance between corresponding points is bounded by the endpoints.
    const x = (a.end.x - a.start.x) / length,
      y = (a.end.y - a.start.y) / length;
    const sx = b.start.x - a.start.x,
      sy = b.start.y - a.start.y;
    const ex = b.end.x - a.start.x,
      ey = b.end.y - a.start.y;
    if (Math.max(Math.abs(sx * y - sy * x), Math.abs(ex * y - ey * x)) > tolerance) return;
    const start = (sx * x + sy * y) / length,
      end = (ex * x + ey * y) / length;
    const lo = Math.max(0, Math.min(start, end)),
      hi = Math.min(1, Math.max(start, end));
    if (hi > lo) intervals.push([lo, hi]);
  }
}

function boundary(contour: Contour, tolerance: number, charge: (work: number) => void) {
  charge(contour.kind === 'circle' ? 1 : contour.vertices.length);
  const edges = boundaryEdges(contour);
  // Exceptionally shallow arcs can have centres far outside the board. A radius at
  // that scale may consume the numerical margin even though the endpoints look ordinary.
  if (
    edges.some(
      ({ arc }) =>
        arc &&
        (Math.abs(arc.centre.x) + Math.abs(arc.centre.y) + arc.radius) * Number.EPSILON * 16 >
          GEOMETRY_GRID_MM,
    )
  )
    return;
  const bounds = edges.map(edgeBounds);
  return { edges, bounds, query: boundsQuery(bounds, tolerance) };
}

function covers(
  source: NonNullable<ReturnType<typeof boundary>>,
  target: NonNullable<ReturnType<typeof boundary>>,
  accept: number,
  reject: number,
  charge: (work: number) => void,
): Comparison {
  let uncertain = false;
  for (const [index, edge] of source.edges.entries()) {
    const extent = source.bounds[index];
    if (!extent) continue;
    const candidates: BoundaryEdge[] = [];
    const intervals: Interval[] = [];
    const length = edgeLength(edge);
    target.query(extent, target.edges.length, (candidate) => {
      const other = target.edges[candidate];
      if (other) {
        charge(1);
        candidates.push(other);
        addCoverage(edge, other, length, accept, intervals);
      }
      return false;
    });
    if (!candidates.length) return 'mismatch';
    intervals.sort(([a], [b]) => a - b);
    const pending: Interval[] = [];
    let covered = 0;
    for (const [start, end] of intervals) {
      if (start > covered) pending.push([covered, start]);
      covered = Math.max(covered, end);
    }
    if (covered < 1) pending.push([covered, 1]);
    // Distance to the target boundary changes by at most the travelled distance along the source.
    // Bound each uncovered interval with its midpoint, subdividing only when needed for a decision.
    for (let interval = pending.pop(); interval; interval = pending.pop()) {
      const [lo, hi] = interval;
      const middle = (lo + hi) / 2;
      const point = edgePoint(edge, edge.arc && edge.arc.sweep < 0 ? 1 - middle : middle);
      let distance = Infinity;
      charge(candidates.length);
      for (const candidate of candidates)
        distance = Math.min(distance, distanceToEdge(point, candidate));
      if (distance > reject) return 'mismatch';
      const reach = ((hi - lo) * length) / 2;
      if (distance + reach <= accept) continue;
      if (distance >= accept || reach <= GEOMETRY_GRID_MM || middle === lo || middle === hi)
        uncertain = true;
      else pending.push([lo, middle], [middle, hi]);
    }
  }
  return uncertain ? 'inconclusive' : 'match';
}

/** Match each closed loop to one loop in the other layer, independent of winding and segment splits. */
export function compareProfileBoundaries(
  reference: readonly Contour[],
  replica: readonly Contour[],
  tolerance: number,
  uncertainty: number,
  charge: (work: number) => void,
): Comparison {
  const margin = uncertainty + GEOMETRY_GRID_MM;
  if (margin >= tolerance) return 'inconclusive';
  if (reference.length !== replica.length) return uncertainty ? 'inconclusive' : 'mismatch';
  const accept = tolerance - margin,
    reject = tolerance + margin;
  const used = new Set<number>();
  const targets = replica.map((contour) => boundary(contour, reject, charge));
  if (targets.some((target) => !target)) return 'inconclusive';
  const bounds = replica.map(contourBounds);
  const query = boundsQuery(bounds, reject);
  let uncertain = false;
  for (const contour of reference) {
    const extent = contourBounds(contour);
    const source = boundary(contour, reject, charge);
    if (!source) return 'inconclusive';
    let possible = false;
    const matched = query(extent, targets.length, (index) => {
      charge(1);
      const target = targets[index],
        box = bounds[index];
      if (
        !target ||
        !box ||
        Math.max(
          Math.abs(extent.min.x - box.min.x),
          Math.abs(extent.min.y - box.min.y),
          Math.abs(extent.max.x - box.max.x),
          Math.abs(extent.max.y - box.max.y),
        ) > reject
      )
        return false;
      const forward = covers(source, target, accept, reject, charge);
      if (forward === 'mismatch') return false;
      const backward = covers(target, source, accept, reject, charge);
      if (backward === 'mismatch') return false;
      possible = true;
      if (forward !== 'match' || backward !== 'match' || used.has(index)) return false;
      used.add(index);
      return true;
    });
    if (!matched && !possible) return 'mismatch';
    if (!matched) uncertain = true;
  }
  return uncertain ? 'inconclusive' : 'match';
}
