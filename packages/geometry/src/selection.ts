import type { BoundsMm, PointMm } from '@gerber-studio/shared';
import {
  bulgeArc,
  type Contour,
  contourArea,
  contourBounds,
  type GeometryDocument,
  INTEGER_SCALE,
  unionBounds,
  validateContourParents,
} from './core.js';

// Analytic world-mm edge; a full-circle arc uses coincident start/end points plus a 2π sweep.
export interface BoundaryEdge {
  readonly start: PointMm;
  readonly end: PointMm;
  readonly arc: ReturnType<typeof bulgeArc> | null;
}
export interface SelectionItem {
  readonly id: string;
  readonly geometry: GeometryDocument;
  readonly centre: PointMm;
  readonly bounds: BoundsMm;
  readonly perimeter: number;
  readonly radius: number;
  readonly uncertaintyMm: number;
}
export const GEOMETRY_GRID_MM = 1 / INTEGER_SCALE;
const TAU = 2 * Math.PI;

export function boundaryEdges(contour: Contour): BoundaryEdge[] {
  if (contour.kind === 'circle') {
    const start = { x: contour.centre.x + contour.radius, y: contour.centre.y };
    return [
      {
        start,
        end: start,
        arc: { centre: contour.centre, radius: contour.radius, startAngle: 0, sweep: TAU },
      },
    ];
  }
  return contour.vertices.map((a, i) => {
    const b = contour.vertices[(i + 1) % contour.vertices.length];
    if (!b) throw new Error('Empty selection contour.');
    return {
      start: { x: a[0], y: a[1] },
      end: { x: b[0], y: b[1] },
      arc: a[2] ? bulgeArc(a, b) : null,
    };
  });
}
// Evaluate an edge at its normalised parameter t, where 0 and 1 are the endpoints and arcs follow their
// signed sweep.
export function edgePoint(edge: BoundaryEdge, t: number): PointMm {
  // Exact shared vertices keep half-open arc ray crossings consistent at either winding.
  if (t === 0) return edge.start;
  if (t === 1) return edge.end;
  if (!edge.arc)
    return {
      x: edge.start.x + (edge.end.x - edge.start.x) * t,
      y: edge.start.y + (edge.end.y - edge.start.y) * t,
    };
  const { centre, radius, startAngle, sweep } = edge.arc,
    angle = startAngle + sweep * t;
  return { x: centre.x + radius * Math.cos(angle), y: centre.y + radius * Math.sin(angle) };
}
export function edgeLength(edge: BoundaryEdge): number {
  return edge.arc
    ? edge.arc.radius * Math.abs(edge.arc.sweep)
    : Math.hypot(edge.end.x - edge.start.x, edge.end.y - edge.start.y);
}
// Minimum analytic distance in millimetres to a finite line or directed arc, without tessellation.
export function distanceToEdge(point: PointMm, edge: BoundaryEdge): number {
  if (edge.arc) {
    const a = edge.arc,
      angle = Math.atan2(point.y - a.centre.y, point.x - a.centre.x);
    const travel =
      (((a.sweep > 0 ? angle - a.startAngle : a.startAngle - angle) % TAU) + TAU) % TAU;
    if (travel <= Math.abs(a.sweep) + 1e-12)
      return Math.abs(Math.hypot(point.x - a.centre.x, point.y - a.centre.y) - a.radius);
    return Math.min(
      Math.hypot(point.x - edge.start.x, point.y - edge.start.y),
      Math.hypot(point.x - edge.end.x, point.y - edge.end.y),
    );
  }
  const dx = edge.end.x - edge.start.x,
    dy = edge.end.y - edge.start.y,
    length2 = dx * dx + dy * dy;
  const t = length2
    ? Math.max(
        0,
        Math.min(1, ((point.x - edge.start.x) * dx + (point.y - edge.start.y) * dy) / length2),
      )
    : 0;
  return Math.hypot(point.x - edge.start.x - dx * t, point.y - edge.start.y - dy * t);
}
/** Horizontal-ray intersections use monotone arc intervals, preserving holes without display tessellation. */
// Path-boundary points within one quarter of the Boolean grid count as contained before ray crossings.
export function contourContains(contour: Contour, point: PointMm): boolean {
  if (contour.kind === 'circle')
    return Math.hypot(point.x - contour.centre.x, point.y - contour.centre.y) <= contour.radius;
  let inside = false;
  for (const edge of boundaryEdges(contour)) {
    if (distanceToEdge(point, edge) <= GEOMETRY_GRID_MM / 4) return true;
    if (!edge.arc) {
      const { start: a, end: b } = edge;
      if (
        a.y > point.y !== b.y > point.y &&
        point.x < a.x + ((point.y - a.y) * (b.x - a.x)) / (b.y - a.y)
      )
        inside = !inside;
      continue;
    }
    const arc = edge.arc,
      cuts = [0, 1];
    for (let k = -6; k <= 6; k++) {
      const t = (Math.PI / 2 + k * Math.PI - arc.startAngle) / arc.sweep;
      if (t > 0 && t < 1) cuts.push(t);
    }
    cuts.sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) {
      const lo = cuts[i - 1] ?? 0,
        hi = cuts[i] ?? 1,
        a = edgePoint(edge, lo),
        b = edgePoint(edge, hi);
      if (a.y > point.y === b.y > point.y) continue;
      const sign = Math.cos(arc.startAngle + (arc.sweep * (lo + hi)) / 2) >= 0 ? 1 : -1;
      const x =
        arc.centre.x +
        sign * Math.sqrt(Math.max(0, arc.radius ** 2 - (point.y - arc.centre.y) ** 2));
      if (point.x < x) inside = !inside;
    }
  }
  return inside;
}

/** Polygon moments plus signed circular-segment moments; origin translation avoids cancellation. */
export function contourCentroid(contour: Contour): PointMm {
  if (contour.kind === 'circle') return contour.centre;
  const first = contour.vertices[0];
  if (!first) throw new Error('Empty contour.');
  const origin = { x: first[0], y: first[1] };
  let area = 0,
    mx = 0,
    my = 0;
  for (const edge of boundaryEdges(contour)) {
    const ax = edge.start.x - origin.x,
      ay = edge.start.y - origin.y,
      bx = edge.end.x - origin.x,
      by = edge.end.y - origin.y;
    const cross = ax * by - bx * ay;
    area += cross / 2;
    mx += ((ax + bx) * cross) / 6;
    my += ((ay + by) * cross) / 6;
    if (edge.arc) {
      const { radius: r, sweep: theta, centre, startAngle } = edge.arc;
      const difference =
        Math.abs(theta) < 0.001
          ? theta ** 3 / 6 - theta ** 5 / 120 + theta ** 7 / 5040
          : theta - Math.sin(theta);
      const segment = (r * r * difference) / 2;
      const distance = (4 * r * Math.sin(theta / 2) ** 3) / (3 * difference),
        angle = startAngle + theta / 2;
      area += segment;
      mx += segment * (centre.x - origin.x + distance * Math.cos(angle));
      my += segment * (centre.y - origin.y + distance * Math.sin(angle));
    }
  }
  if (!area || !Number.isFinite(area)) throw new Error('Degenerate selection contour.');
  return { x: origin.x + mx / area, y: origin.y + my / area };
}

const itemCache = new WeakMap<GeometryDocument, readonly SelectionItem[]>();
// Build one selectable material item per even-depth contour, attaching only its directly owned odd-depth
// holes; nested islands remain separate items.
export function selectionItems(document: GeometryDocument): readonly SelectionItem[] {
  const cached = itemCache.get(document);
  if (cached) return cached;
  validateContourParents(document);
  const holesByParent = new Map<number, Contour[]>();
  if (document.contourParents)
    document.contours.forEach((contour, index) => {
      if (contour.depth % 2 === 0) return;
      const parent = document.contourParents?.[index];
      if (parent === null || parent === undefined) return;
      const holes = holesByParent.get(parent) ?? [];
      holes.push(contour);
      holesByParent.set(parent, holes);
    });
  const outers = document.contours
    .map((contour, index) => ({ contour, index }))
    .filter(({ contour }) => contour.depth % 2 === 0);
  if (outers.length > 10_000) throw new Error('Selection exceeds 10000 connected items.');
  const items = Object.freeze(
    outers.map(({ contour, index }) => {
      // Authoritative parent indices make hole lookup linear across the document.
      // Legacy documents without ownership metadata retain geometric containment.
      const holes = document.contourParents
        ? (holesByParent.get(index) ?? [])
        : document.contours.filter(
            (hole) =>
              hole.depth === contour.depth + 1 &&
              contourContains(
                contour,
                hole.kind === 'circle'
                  ? hole.centre
                  : { x: hole.vertices[0]?.[0] ?? 0, y: hole.vertices[0]?.[1] ?? 0 },
              ),
          );
      const contours: Contour[] = [
        { ...contour, depth: 0 },
        ...holes.map((h) => ({ ...h, depth: 1 })),
      ];
      let area = 0,
        mx = 0,
        my = 0,
        perimeter = 0;
      for (const c of contours) {
        const weight = (c.depth ? -1 : 1) * contourArea(c),
          centre = contourCentroid(c);
        area += weight;
        mx += weight * centre.x;
        my += weight * centre.y;
        perimeter += boundaryEdges(c).reduce((sum, edge) => sum + edgeLength(edge), 0);
      }
      if (!(area > 0)) throw new Error('Selection item has no filled area.');
      const bounds = contourBounds(contour),
        centre = Object.freeze({ x: mx / area, y: my / area });
      const radius = Math.max(
        ...[bounds.min.x, bounds.max.x].flatMap((x) =>
          [bounds.min.y, bounds.max.y].map((y) => Math.hypot(x - centre.x, y - centre.y)),
        ),
      );
      const geometry: GeometryDocument = Object.freeze({
        shapes: [],
        contours: Object.freeze(contours),
        contourParents: Object.freeze(contours.map((_, i) => (i === 0 ? null : 0))),
        boundsMm: bounds,
        areaMm2: area,
        holes: holes.length,
        components: 1,
        toleranceMm: document.toleranceMm,
        approximated: document.approximated,
      });
      return Object.freeze({
        id: `item-${index}`,
        geometry,
        centre,
        bounds,
        perimeter,
        radius,
        uncertaintyMm: document.approximated ? document.toleranceMm : GEOMETRY_GRID_MM,
      });
    }),
  );
  // A readonly type or shallow freeze alone cannot safely support cached queries.
  if (
    Object.isFrozen(document) &&
    Object.isFrozen(document.contours) &&
    (!document.contourParents || Object.isFrozen(document.contourParents)) &&
    document.contours.every(
      (contour) =>
        Object.isFrozen(contour) &&
        (contour.kind === 'circle'
          ? Object.isFrozen(contour.centre)
          : Object.isFrozen(contour.vertices) && contour.vertices.every(Object.isFrozen)),
    )
  )
    itemCache.set(document, items);
  return items;
}
export function itemContains(item: SelectionItem, point: PointMm): boolean {
  return (
    contourContains(item.geometry.contours[0] as Contour, point) &&
    !item.geometry.contours.slice(1).some((hole) => contourContains(hole, point))
  );
}
// Select items whose complete axis-aligned bounds fit inside the world-mm marquee; partial overlaps are
// excluded.
export function marqueeItems(items: readonly SelectionItem[], bounds: BoundsMm): string[] {
  return items
    .filter(
      (item) =>
        item.bounds.min.x >= bounds.min.x &&
        item.bounds.min.y >= bounds.min.y &&
        item.bounds.max.x <= bounds.max.x &&
        item.bounds.max.y <= bounds.max.y,
    )
    .map((item) => item.id);
}
export function itemBounds(items: readonly SelectionItem[]): BoundsMm | null {
  return unionBounds(items.map((item) => item.bounds));
}
/** Sorted bounds index keeps point and centroid queries independent of camera zoom. */
export class SelectionIndex {
  private readonly sorted: readonly SelectionItem[];
  constructor(readonly items: readonly SelectionItem[]) {
    this.sorted = [...items].sort((a, b) => a.bounds.min.x - b.bounds.min.x);
  }
  // Return inclusive bounds candidates only; callers needing a hit must refine with itemContains.
  query(bounds: BoundsMm): SelectionItem[] {
    const result: SelectionItem[] = [];
    for (const item of this.sorted) {
      if (item.bounds.min.x > bounds.max.x) break;
      if (
        item.bounds.max.x >= bounds.min.x &&
        item.bounds.min.y <= bounds.max.y &&
        item.bounds.max.y >= bounds.min.y
      )
        result.push(item);
    }
    return result;
  }
  hit(point: PointMm): SelectionItem | undefined {
    return this.query({ min: point, max: point }).find((item) => itemContains(item, point));
  }
  // Return items whose area centroid is within the world-mm radius, using bounds only as a broad-phase
  // filter.
  near(point: PointMm, radius: number): SelectionItem[] {
    return this.query({
      min: { x: point.x - radius, y: point.y - radius },
      max: { x: point.x + radius, y: point.y + radius },
    }).filter((item) => Math.hypot(item.centre.x - point.x, item.centre.y - point.y) <= radius);
  }
}
