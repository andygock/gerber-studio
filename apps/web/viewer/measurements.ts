import {
  type BoundaryEdge,
  boundaryEdges,
  containsPoint,
  edgePoint,
  type GeometryDocument,
} from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';
import type { InspectionLayer, InspectPick } from './inspection';
import {
  edgeIntersections,
  edgeSnapPoints,
  type SnapMode,
  type SnapOverride,
  snapLabels,
} from './snap-geometry';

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
  readonly mode?: SnapMode;
  readonly candidateCount?: number;
  readonly candidateIndex?: number;
}
// The caller converts a screen-sized radius to mm. An override replaces, rather than augments,
// running modes; exhausting the query budget discards every partial candidate.
export interface SnapOptions {
  readonly index?: number;
  readonly modes?: readonly SnapMode[];
  readonly override?: SnapOverride | null;
  readonly base?: PointMm | undefined;
  readonly nodes?: readonly PointMm[];
  readonly insertions?: readonly PointMm[];
}
export function snapPoint(
  layers: readonly InspectionLayer[],
  point: PointMm,
  radius: number,
  options: SnapOptions = {},
): SnapTarget {
  // NONE is a one-point suppression override, independent of the saved running modes.
  if (options.override === 'none')
    return { point, label: 'Snapping off for this point', pick: null };
  const modes = options.override
    ? [options.override]
    : (options.modes ?? ['geometric-center', 'center', 'endpoint', 'nearest']);
  const candidates: { target: SnapTarget; distance: number; priority: number }[] = [];
  const edges: { edge: BoundaryEdge; pick: InspectPick }[] = [];
  let work = 0;
  const seen = new Set<string>();
  const free = (limited = false): SnapTarget => ({
    point,
    label: limited ? 'Snap limit — free point' : 'Free point',
    pick: null,
  });
  const add = (
    position: PointMm,
    label: string,
    pick: InspectPick | null,
    priority: number,
    mode: SnapMode,
  ) => {
    const d = distance(position, point);
    const key = `${mode}:${Math.round(position.x * 1e9)},${Math.round(position.y * 1e9)}:${pick?.key ?? ''}`;
    // Shared segment endpoints/cardinals must not occupy multiple positions in a Tab cycle.
    if (d <= radius && Number.isFinite(d) && !seen.has(key)) {
      seen.add(key);
      candidates.push({
        target: {
          point: position,
          label: pick ? `${label} · ${pick.layer.displayName}` : label,
          pick,
          mode,
        },
        distance: d,
        priority,
      });
    }
  };
  if (modes.includes('insertion'))
    for (const p of options.insertions ?? []) add(p, 'Clipboard insertion', null, 0, 'insertion');
  if (modes.includes('node')) for (const p of options.nodes ?? []) add(p, 'Node', null, 0, 'node');
  for (const { artwork } of [...layers].reverse())
    for (const pick of artwork) {
      if (!pick.item) continue;
      if (modes.includes('geometric-center'))
        add(pick.item.centre, 'Geometric Center', pick, 0, 'geometric-center');
      for (const edge of geometryEdges(pick.geometry)) {
        if (++work > 20000) return free(true);
        for (const mode of modes)
          for (const p of edgeSnapPoints(edge, mode, point, options.base))
            add(
              p,
              snapLabels[mode],
              pick,
              mode === 'nearest' ? 2 : mode === 'center' ? 0 : 1,
              mode,
            );
        // Finite intersection candidates must be close to both boundaries. Apparent intersections
        // deliberately retain remote lines, so their separate pair budget remains essential.
        if (
          modes.includes('apparent-intersection') ||
          (modes.includes('intersection') && distance(nearestPoint(point, edge), point) <= radius)
        )
          edges.push({ edge, pick });
      }
    }
  if (modes.includes('intersection') || modes.includes('apparent-intersection')) {
    for (let i = 0; i < edges.length; i++)
      for (let j = i + 1; j < edges.length; j++) {
        if (++work > 100000) return free(true);
        const a = edges[i],
          b = edges[j];
        if (!a || !b) continue;
        const apparent = modes.includes('apparent-intersection');
        for (const p of edgeIntersections(a.edge, b.edge, apparent))
          add(
            p,
            apparent ? 'Apparent Intersection' : 'Intersection',
            a.pick,
            1,
            apparent ? 'apparent-intersection' : 'intersection',
          );
      }
  }
  candidates.sort((a, b) => a.priority - b.priority || a.distance - b.distance);
  if (!candidates.length) return free();
  const requested = Number.isFinite(options.index) ? Math.trunc(options.index ?? 0) : 0;
  const index = ((requested % candidates.length) + candidates.length) % candidates.length;
  const chosen = candidates[index];
  return chosen
    ? { ...chosen.target, candidateCount: candidates.length, candidateIndex: index }
    : free();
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
