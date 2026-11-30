import type { PointMm } from '@gerber-studio/shared';
import type { Contour } from './core.js';
import { MatchingIndex } from './matching-index.js';
import {
  type BoundaryEdge,
  boundaryEdges,
  distanceToEdge,
  edgeLength,
  edgePoint,
  GEOMETRY_GRID_MM,
  type SelectionItem,
} from './selection.js';

// Angle is counter-clockwise radians in the world-mm Y-up plane; translation is in millimetres. Matching
// permits rigid rotation and translation only.
export interface RigidTransform {
  readonly angle: number;
  readonly translation: PointMm;
}
// itemIds is the sorted set identity; correspondence stays in source-pattern order for coordinate and
// transform interpretation.
export interface PatternMatch {
  readonly itemIds: readonly string[];
  readonly correspondence: readonly string[];
  readonly transform: RigidTransform;
  readonly residualMm: number;
  readonly ambiguous: boolean;
}
export interface MatchingResult {
  readonly status: 'complete' | 'incomplete';
  readonly matches: readonly PatternMatch[];
  readonly uncertain: number;
  readonly hypotheses: number;
  readonly reason: string | null;
}
// Tolerance is in millimetres; cancellation and work/time caps can stop a search, in which case the result is
// explicitly incomplete.
export interface MatchingOptions {
  readonly toleranceMm: number;
  readonly maxWork?: number;
  readonly maxTimeMs?: number;
  readonly onProgress?: (fraction: number) => void;
  readonly cancelled?: () => boolean;
}
export function transformPoint(point: PointMm, transform: RigidTransform): PointMm {
  const c = Math.cos(transform.angle),
    s = Math.sin(transform.angle);
  return {
    x: c * point.x - s * point.y + transform.translation.x,
    y: s * point.x + c * point.y + transform.translation.y,
  };
}
function transformContour(contour: Contour, transform: RigidTransform): Contour {
  if (contour.kind === 'circle')
    return { ...contour, centre: transformPoint(contour.centre, transform) };
  return {
    ...contour,
    vertices: contour.vertices.map(([x, y, bulge]) => {
      const p = transformPoint({ x, y }, transform);
      return [p.x, p.y, bulge];
    }),
  };
}
function distance(a: PointMm, b: PointMm): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
// This area/perimeter bound only prunes impossible candidates; verifyItem still checks every boundary and the
// hole assignment.
function compatible(a: SelectionItem, b: SelectionItem, tolerance: number): boolean {
  return (
    a.geometry.holes === b.geometry.holes &&
    Math.abs(a.geometry.areaMm2 - b.geometry.areaMm2) <=
      tolerance * (a.perimeter + b.perimeter) + Math.PI * tolerance ** 2
  );
}
/** Least-squares rigid refinement uses centred coordinates and never introduces scaling/reflection. */
function fit(
  template: readonly SelectionItem[],
  candidates: readonly SelectionItem[],
): RigidTransform {
  const centre = (items: readonly SelectionItem[]) => ({
    x: items.reduce((s, i) => s + i.centre.x, 0) / items.length,
    y: items.reduce((s, i) => s + i.centre.y, 0) / items.length,
  });
  const a = centre(template),
    b = centre(candidates);
  let dot = 0,
    cross = 0;
  for (let i = 0; i < template.length; i++) {
    const p = template[i]?.centre,
      q = candidates[i]?.centre;
    if (!p || !q) throw new Error('Incomplete correspondence.');
    dot += (p.x - a.x) * (q.x - b.x) + (p.y - a.y) * (q.y - b.y);
    cross += (p.x - a.x) * (q.y - b.y) - (p.y - a.y) * (q.x - b.x);
  }
  const angle = Math.atan2(cross, dot),
    moved = transformPoint(a, { angle, translation: { x: 0, y: 0 } });
  return { angle, translation: { x: b.x - moved.x, y: b.y - moved.y } };
}

type Comparison = { readonly status: 'pass' | 'fail' | 'uncertain'; readonly residual: number };
// A search owns this weak cache, including temporary transformed contours. No
// data survives a call, so subsequent mutable input cannot reuse stale edges.
type EdgeLookup = (contour: Contour) => readonly BoundaryEdge[];
function searchEdges(): EdgeLookup {
  const cache = new WeakMap<Contour, readonly BoundaryEdge[]>();
  return (contour) => {
    let edges = cache.get(contour);
    if (!edges) {
      edges = boundaryEdges(contour);
      cache.set(contour, edges);
    }
    return edges;
  };
}

// Check both directed boundary distances; adaptive subdivision either proves the whole interval is within
// tolerance or returns uncertain at its depth cap.
function boundaryComparison(
  a: Contour,
  b: Contour,
  tolerance: number,
  work: () => void,
  edges: EdgeLookup,
): Comparison {
  if (a.kind === 'circle' && b.kind === 'circle') {
    const residual = distance(a.centre, b.centre) + Math.abs(a.radius - b.radius);
    return { status: residual <= tolerance ? 'pass' : 'fail', residual };
  }
  let residual = 0;
  for (const [source, target] of [
    [a, b],
    [b, a],
  ] as const) {
    const targetEdges = edges(target);
    const pointDistance = (p: PointMm) => {
      work();
      let best = Infinity;
      for (const edge of targetEdges) {
        work();
        best = Math.min(best, distanceToEdge(p, edge));
      }
      return best;
    };
    for (const edge of edges(source)) {
      if (!edge.arc) {
        const covering = targetEdges.find((other) => {
          work();
          return (
            !other.arc &&
            Math.max(distanceToEdge(edge.start, other), distanceToEdge(edge.end, other)) <=
              tolerance
          );
        });
        // Distance to a convex segment is convex along a straight source edge.
        if (covering) {
          residual = Math.max(
            residual,
            distanceToEdge(edge.start, covering),
            distanceToEdge(edge.end, covering),
          );
          continue;
        }
      }
      const length = edgeLength(edge);
      const pending: [number, number, number, number, number][] = [
        [0, 1, pointDistance(edge.start), pointDistance(edge.end), 0],
      ];
      while (pending.length) {
        const next = pending.pop();
        if (!next) break;
        const [lo, hi, dl, dh, depth] = next;
        residual = Math.max(residual, dl, dh);
        if (residual > tolerance) return { status: 'fail', residual };
        // Distance to a closed boundary is 1-Lipschitz; this upper bound covers the entire edge interval.
        if (Math.max(dl, dh) + (length * (hi - lo)) / 2 <= tolerance) continue;
        if (depth >= 24) return { status: 'uncertain', residual };
        const mid = (lo + hi) / 2,
          dm = pointDistance(edgePoint(edge, mid));
        pending.push([lo, mid, dl, dm, depth + 1], [mid, hi, dm, dh, depth + 1]);
      }
    }
  }
  return { status: 'pass', residual };
}
function verifyItem(
  a: SelectionItem,
  b: SelectionItem,
  transform: RigidTransform,
  tolerance: number,
  work: () => void,
  edges: EdgeLookup,
): Comparison {
  const budget = tolerance - a.uncertaintyMm - b.uncertaintyMm;
  if (!(budget > 0)) return { status: 'uncertain', residual: 0 };
  const transformed = a.geometry.contours.map((c) => transformContour(c, transform));
  const target = b.geometry.contours;
  const compareBoundary = (source: Contour, candidate: Contour): Comparison => {
    const comparison = boundaryComparison(source, candidate, budget, work, edges);
    return comparison.status === 'fail' &&
      comparison.residual <= tolerance + a.uncertaintyMm + b.uncertaintyMm
      ? { ...comparison, status: 'uncertain' }
      : comparison;
  };
  const outer = compareBoundary(transformed[0] as Contour, target[0] as Contour);
  if (outer.status !== 'pass') return outer;
  // Hole correspondence is a complete assignment: equal counts do not establish equal topology.
  const choices = transformed.slice(1).map((hole) =>
    target
      .slice(1)
      .map((other, index) => ({ index, comparison: compareBoundary(hole, other) }))
      .filter((c) => c.comparison.status !== 'fail'),
  );
  let residual = outer.residual,
    uncertain = false;
  const assign = (i: number, used: Set<number>, allowUncertainty: boolean): boolean => {
    work();
    if (i === choices.length) return true;
    for (const choice of choices[i] ?? [])
      if (!used.has(choice.index) && (allowUncertainty || choice.comparison.status === 'pass')) {
        used.add(choice.index);
        if (assign(i + 1, used, allowUncertainty)) {
          residual = Math.max(residual, choice.comparison.residual);
          uncertain ||= choice.comparison.status === 'uncertain';
          return true;
        }
        used.delete(choice.index);
      }
    return false;
  };
  const assigned = assign(0, new Set(), false) || assign(0, new Set(), true);
  return { status: assigned ? (uncertain ? 'uncertain' : 'pass') : 'fail', residual };
}
class SearchLimit extends Error {}

function searchBudget(options: MatchingOptions): () => void {
  let steps = 0;
  const start = Date.now();
  return () => {
    steps++;
    if ((steps === 1 || steps % 256 === 0) && options.cancelled?.())
      throw new SearchLimit('Cancelled');
    if (steps > (options.maxWork ?? 5_000_000)) throw new SearchLimit('Search work limit reached');
    if (steps % 256 === 0 && Date.now() - start > (options.maxTimeMs ?? 15_000))
      throw new SearchLimit('Search time limit reached');
  };
}

interface OrientationVector extends PointMm {
  readonly kind: 'line' | 'centre' | 'vertex';
}
function orientationVectors(item: SelectionItem, work: () => void): OrientationVector[] {
  const vectors: OrientationVector[] = [];
  const add = (kind: OrientationVector['kind'], x: number, y: number) => {
    work();
    if (Math.hypot(x, y) > GEOMETRY_GRID_MM) vectors.push({ kind, x, y });
  };
  for (const contour of item.geometry.contours) {
    if (contour.kind === 'circle')
      add('centre', contour.centre.x - item.centre.x, contour.centre.y - item.centre.y);
    else
      for (const edge of boundaryEdges(contour)) {
        if (!edge.arc) add('line', edge.end.x - edge.start.x, edge.end.y - edge.start.y);
        else add('centre', edge.arc.centre.x - item.centre.x, edge.arc.centre.y - item.centre.y);
        add('vertex', edge.start.x - item.centre.x, edge.start.y - item.centre.y);
      }
  }
  return vectors;
}

function findSingleMatches(
  items: readonly SelectionItem[],
  source: SelectionItem,
  options: MatchingOptions,
): MatchingResult {
  const work = searchBudget(options),
    edges = searchEdges(),
    matches: PatternMatch[] = [];
  let uncertain = 0,
    hypotheses = 0,
    reason: string | null = null;
  try {
    const vectors = orientationVectors(source, work);
    // Straight directions survive collinear segmentation changes; analytic centres
    // anchor circular artwork with offset holes, where a pad pair cannot supply rotation.
    const kind = vectors.some((v) => v.kind === 'line')
      ? 'line'
      : vectors.some((v) => v.kind === 'centre')
        ? 'centre'
        : 'vertex';
    const preferred = vectors.filter((vector) => vector.kind === kind);
    const anchor = preferred.reduce<OrientationVector | null>(
      (best, vector) =>
        !best || Math.hypot(vector.x, vector.y) > Math.hypot(best.x, best.y) ? vector : best,
      null,
    );
    for (const [index, candidate] of items.entries()) {
      work();
      options.onProgress?.(index / Math.max(1, items.length));
      if (
        candidate.id === source.id ||
        !compatible(
          source,
          candidate,
          options.toleranceMm + source.uncertaintyMm + candidate.uncertaintyMm,
        )
      )
        continue;
      const angles = new Map<string, number>();
      const addAngle = (angle: number) => {
        const normalised = Math.atan2(Math.sin(angle), Math.cos(angle));
        angles.set(normalised.toFixed(12), normalised);
        if (angles.size > 4096) throw new SearchLimit('Geometry refinement limit reached');
      };
      addAngle(0);
      addAngle(Math.PI);
      if (anchor)
        for (const vector of orientationVectors(candidate, work)) {
          if (vector.kind !== anchor.kind) continue;
          const angle = Math.atan2(vector.y, vector.x) - Math.atan2(anchor.y, anchor.x);
          addAngle(angle);
          addAngle(angle + Math.PI);
        }
      const verified: PatternMatch[] = [];
      let unverified = false,
        ambiguous = false;
      for (const angle of angles.values()) {
        work();
        hypotheses++;
        const rotated = transformPoint(source.centre, { angle, translation: { x: 0, y: 0 } });
        const transform = {
          angle,
          translation: {
            x: candidate.centre.x - rotated.x,
            y: candidate.centre.y - rotated.y,
          },
        };
        const comparison = verifyItem(
          source,
          candidate,
          transform,
          options.toleranceMm,
          work,
          edges,
        );
        if (comparison.status === 'uncertain') unverified = true;
        if (comparison.status !== 'pass') continue;
        const previous = verified[0];
        if (!previous)
          verified.push({
            itemIds: [candidate.id],
            correspondence: [candidate.id],
            transform,
            residualMm: comparison.residual,
            ambiguous: false,
          });
        else if (
          Math.abs(
            Math.atan2(
              Math.sin(previous.transform.angle - angle),
              Math.cos(previous.transform.angle - angle),
            ),
          ) > 1e-5
        )
          ambiguous = true;
      }
      const match = verified[0];
      if (match) matches.push({ ...match, ambiguous });
      else if (unverified) uncertain++;
      if (matches.length > 10_000) throw new SearchLimit('Result limit reached');
    }
    options.onProgress?.(1);
  } catch (error) {
    if (!(error instanceof SearchLimit)) throw error;
    reason = error.message;
  }
  return {
    status: reason ? 'incomplete' : 'complete',
    matches: matches.sort((a, b) => a.itemIds[0]?.localeCompare(b.itemIds[0] ?? '') ?? 0),
    uncertain,
    hypotheses,
    reason,
  };
}

// Yield in the original verification order, stopping allocation and feasibility
// work as soon as the caller accepts a transform. Angle limits remain eager.
function* refinedTransforms(
  template: readonly SelectionItem[],
  candidates: readonly SelectionItem[],
  seed: RigidTransform,
  tolerance: number,
  work: () => void,
): Generator<RigidTransform> {
  // Translation discs use the boundary precision budget, with a tiny inward
  // margin to keep floating-point intersection points inside that budget.
  const translationBudget =
    Math.min(
      ...template.map(
        (item, i) =>
          tolerance - item.uncertaintyMm - (candidates[i] as SelectionItem).uncertaintyMm,
      ),
    ) *
    (1 - 1e-8);
  if (!(translationBudget > 0)) return;
  const angles = new Set([seed.angle]);
  const i = template.findIndex((item) => item.geometry.contours[0]?.kind === 'path');
  if (i >= 0) {
    const a = boundaryEdges((template[i] as SelectionItem).geometry.contours[0] as Contour),
      b = boundaryEdges((candidates[i] as SelectionItem).geometry.contours[0] as Contour);
    for (const left of a)
      for (const right of b) {
        work();
        const angle =
          Math.atan2(right.end.y - right.start.y, right.end.x - right.start.x) -
          Math.atan2(left.end.y - left.start.y, left.end.x - left.start.x);
        angles.add(angle);
        if (angles.size > 4096) throw new SearchLimit('Geometry refinement limit reached');
      }
  }
  for (const angle of angles) {
    const offsets = template.map((item, index) => {
      const p = transformPoint(item.centre, { angle, translation: { x: 0, y: 0 } }),
        q = (candidates[index] as SelectionItem).centre;
      return { x: q.x - p.x, y: q.y - p.y };
    });
    // Enumerate the mean, individual offsets and disc intersections lazily.
    // Their order is unchanged, including both signs for tangent disc pairs.
    function* translations(): Generator<PointMm> {
      yield {
        x: offsets.reduce((s, p) => s + p.x, 0) / offsets.length,
        y: offsets.reduce((s, p) => s + p.y, 0) / offsets.length,
      };
      yield* offsets;
      // Feasible translations are an intersection of equal-radius centroid-error discs.
      for (let a = 0; a < offsets.length; a++)
        for (let b = a + 1; b < offsets.length; b++) {
          work();
          const p = offsets[a] as PointMm,
            q = offsets[b] as PointMm,
            d = distance(p, q);
          if (!d || d > 2 * translationBudget) continue;
          const h = Math.sqrt(Math.max(0, translationBudget ** 2 - d ** 2 / 4));
          for (const sign of [-1, 1])
            yield {
              x: (p.x + q.x) / 2 - (sign * h * (q.y - p.y)) / d,
              y: (p.y + q.y) / 2 + (sign * h * (q.x - p.x)) / d,
            };
        }
    }
    for (const translation of translations()) {
      work();
      const rounding =
        Number.EPSILON * 32 * Math.max(1, Math.abs(translation.x), Math.abs(translation.y));
      if (offsets.every((p) => distance(p, translation) <= translationBudget + rounding))
        yield { angle, translation };
    }
  }
}

// Find rigid copies of the selected items. A single selected item searches by full shape/topology; multiple
// items also require a one-to-one spatial correspondence.
export function findPatternMatches(
  items: readonly SelectionItem[],
  selectedIds: readonly string[],
  options: MatchingOptions,
): MatchingResult {
  const tolerance = options.toleranceMm;
  if (!Number.isFinite(tolerance) || tolerance <= 2 * GEOMETRY_GRID_MM || tolerance > 1)
    throw new Error('Matching tolerance must be greater than 0.000002 mm and at most 1 mm.');
  const template = [...new Set(selectedIds)].map((id) => {
    const item = items.find((item) => item.id === id);
    if (!item) throw new Error('Selection belongs to an earlier geometry version.');
    return item;
  });
  if (!template.length) throw new Error('Select at least one item.');
  if (template.length === 1) return findSingleMatches(items, template[0] as SelectionItem, options);
  if (template.length > 64) throw new Error('Select at most 64 items for one pattern.');
  let left = 0,
    right = 1,
    baseline = 0;
  for (let i = 0; i < template.length; i++)
    for (let j = i + 1; j < template.length; j++) {
      const d = distance(template[i]?.centre as PointMm, template[j]?.centre as PointMm);
      if (d > baseline) {
        baseline = d;
        left = i;
        right = j;
      }
    }
  if (baseline <= 4 * tolerance)
    throw new Error(
      'Include an item with a distinct centre farther than four times the tolerance.',
    );
  const a = template[left] as SelectionItem,
    b = template[right] as SelectionItem;
  const firstCandidates = items.filter((candidate) => compatible(a, candidate, tolerance));
  const secondCandidates = new Set(
    items.filter((candidate) => compatible(b, candidate, tolerance)),
  );
  const index = new MatchingIndex(items),
    sourceKey = template
      .map((item) => item.id)
      .sort()
      .join(',');
  const found = new Map<string, PatternMatch>(),
    uncertainKeys = new Set<string>(),
    tried = new Set<string>();
  let hypotheses = 0,
    reason: string | null = null;
  const work = searchBudget(options),
    edges = searchEdges();
  // These depend only on the selected baseline, never on a candidate transform.
  const radius =
    2 * tolerance +
    (4 * tolerance * Math.max(...template.map((item) => distance(a.centre, item.centre)))) /
      baseline;
  try {
    for (const [progress, first] of firstCandidates.entries()) {
      options.onProgress?.(progress / Math.max(1, firstCandidates.length));
      for (const second of index.query(
        {
          min: {
            x: first.centre.x - baseline - 2 * tolerance,
            y: first.centre.y - baseline - 2 * tolerance,
          },
          max: {
            x: first.centre.x + baseline + 2 * tolerance,
            y: first.centre.y + baseline + 2 * tolerance,
          },
        },
        work,
      )) {
        work();
        if (
          first === second ||
          !secondCandidates.has(second) ||
          Math.abs(distance(first.centre, second.centre) - baseline) > 2 * tolerance
        )
          continue;
        hypotheses++;
        const angle =
          Math.atan2(second.centre.y - first.centre.y, second.centre.x - first.centre.x) -
          Math.atan2(b.centre.y - a.centre.y, b.centre.x - a.centre.x);
        const rotated = transformPoint(a.centre, { angle, translation: { x: 0, y: 0 } });
        const seed = {
          angle,
          translation: { x: first.centre.x - rotated.x, y: first.centre.y - rotated.y },
        };
        const choices = template.map((item, i) =>
          i === left
            ? [first]
            : i === right
              ? [second]
              : index
                  .near(transformPoint(item.centre, seed), radius, work)
                  .filter((candidate) => compatible(item, candidate, tolerance)),
        );
        const assignment: SelectionItem[] = [];
        const enumerate = (i: number, used: Set<string>) => {
          work();
          if (i < template.length) {
            for (const candidate of choices[i] ?? [])
              if (!used.has(candidate.id)) {
                assignment[i] = candidate;
                used.add(candidate.id);
                enumerate(i + 1, used);
                used.delete(candidate.id);
              }
            return;
          }
          const key = assignment
            .map((item) => item.id)
            .sort()
            .join(',');
          if (key === sourceKey) return;
          const correspondenceKey = assignment.map((item) => item.id).join(',');
          if (tried.has(correspondenceKey)) return;
          tried.add(correspondenceKey);
          if (tried.size > 100_000) throw new SearchLimit('Correspondence limit reached');
          let transform = fit(template, assignment);
          const compare = (candidateTransform: RigidTransform): Comparison => {
            const positionResidual = Math.max(
              ...template.map((item, n) =>
                distance(
                  transformPoint(item.centre, candidateTransform),
                  (assignment[n] as SelectionItem).centre,
                ),
              ),
            );
            if (positionResidual > tolerance) return { status: 'fail', residual: positionResidual };
            let residual = positionResidual,
              unverified = false;
            for (let n = 0; n < template.length; n++) {
              const comparison = verifyItem(
                template[n] as SelectionItem,
                assignment[n] as SelectionItem,
                candidateTransform,
                tolerance,
                work,
                edges,
              );
              if (comparison.status === 'fail') return comparison;
              residual = Math.max(residual, comparison.residual);
              unverified ||= comparison.status === 'uncertain';
            }
            return { status: unverified ? 'uncertain' : 'pass', residual };
          };
          let comparison = compare(transform);
          if (comparison.status !== 'pass') {
            for (const refined of refinedTransforms(template, assignment, seed, tolerance, work)) {
              const candidate = compare(refined);
              if (candidate.status === 'pass') {
                comparison = candidate;
                transform = refined;
                break;
              }
              if (comparison.status === 'fail' && candidate.status === 'uncertain') {
                comparison = candidate;
                transform = refined;
              }
            }
          }
          if (comparison.status === 'fail') return;
          if (comparison.status === 'uncertain') {
            if (!found.has(key)) uncertainKeys.add(key);
            return;
          }
          uncertainKeys.delete(key);
          const previous = found.get(key),
            delta = previous
              ? Math.abs(
                  Math.atan2(
                    Math.sin(previous.transform.angle - transform.angle),
                    Math.cos(previous.transform.angle - transform.angle),
                  ),
                )
              : 0;
          if (!previous)
            found.set(key, {
              itemIds: [...assignment.map((item) => item.id)].sort(),
              correspondence: assignment.map((item) => item.id),
              transform,
              residualMm: comparison.residual,
              ambiguous: false,
            });
          else if (delta > 1e-5) found.set(key, { ...previous, ambiguous: true });
          if (found.size > 10_000 || tried.size > 100_000)
            throw new SearchLimit('Result/correspondence limit reached');
        };
        enumerate(0, new Set());
      }
    }
    options.onProgress?.(1);
  } catch (error) {
    if (!(error instanceof SearchLimit)) throw error;
    reason = error.message;
  }
  return {
    status: reason ? 'incomplete' : 'complete',
    matches: [...found.values()].sort((a, b) =>
      a.itemIds.join(',').localeCompare(b.itemIds.join(',')),
    ),
    uncertain: uncertainKeys.size,
    hypotheses,
    reason,
  };
}
