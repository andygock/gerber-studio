import { contourBounds, type GeometryDocument, unionBounds } from '@gerber-studio/geometry';
import type { BoardLayer, BoundsMm, PointMm } from '@gerber-studio/shared';

export type LeaderLine = readonly [PointMm, PointMm];
type MapLayer = Pick<BoardLayer<GeometryDocument>, 'geometry' | 'opacity' | 'visible'>;
type Obstacle = { bounds: BoundsMm; guide?: LeaderLine };
interface RouteNode {
  bounds: BoundsMm;
  children?: readonly [RouteNode, RouteNode];
  obstacles?: readonly Obstacle[];
}

const contains = (box: BoundsMm, p: PointMm) =>
  p.x >= box.min.x && p.x <= box.max.x && p.y >= box.min.y && p.y <= box.max.y;

// Slab clipping counts contact with padded artwork bounds or screen-space label boxes.
function clippedFraction([a, b]: LeaderLine, box: BoundsMm, pad: number): number {
  let from = 0;
  let to = 1;
  for (const axis of ['x', 'y'] as const) {
    const low = box.min[axis] - pad;
    const high = box.max[axis] + pad;
    const delta = b[axis] - a[axis];
    if (delta === 0) {
      if (a[axis] < low || a[axis] > high) return -1;
      continue;
    }
    const enter = (low - a[axis]) / delta;
    const exit = (high - a[axis]) / delta;
    from = Math.max(from, Math.min(enter, exit));
    to = Math.min(to, Math.max(enter, exit));
    if (from > to) return -1;
  }
  return to - from;
}

export function leaderCrossesBounds(line: LeaderLine, box: BoundsMm, pad = 0): boolean {
  return clippedFraction(line, box, pad) >= 0;
}

export function leadersCross([a, b]: LeaderLine, [c, d]: LeaderLine): boolean {
  // Separate collinear segments need a bounds test. Coincident centroid tips are unavoidable.
  if (a.x === c.x && a.y === c.y) {
    // A shared tip is harmless unless the shafts continue along the same ray.
    return (
      (b.x - a.x) * (d.y - a.y) === (b.y - a.y) * (d.x - a.x) &&
      (b.x - a.x) * (d.x - a.x) + (b.y - a.y) * (d.y - a.y) > 0
    );
  }
  if (
    Math.max(a.x, b.x) < Math.min(c.x, d.x) ||
    Math.max(c.x, d.x) < Math.min(a.x, b.x) ||
    Math.max(a.y, b.y) < Math.min(c.y, d.y) ||
    Math.max(c.y, d.y) < Math.min(a.y, b.y)
  )
    return false;
  const side = (p: PointMm, q: PointMm, r: PointMm) =>
    Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0;
}

// Match the visible artwork in the map, including guide-only layers with no material bounds.
export function mapArtworkBounds(layers: readonly MapLayer[]): BoundsMm | null {
  return unionBounds(
    layers.flatMap(({ geometry, opacity, visible }) => {
      if (!geometry || !visible || opacity <= 0) return [];
      return [
        geometry.boundsMm,
        ...(geometry.previewHairlines?.map(({ start, end }) => ({
          min: { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) },
          max: { x: Math.max(start.x, end.x), y: Math.max(start.y, end.y) },
        })) ?? []),
      ];
    }),
  );
}

export function mapRouteObstacles(layers: readonly MapLayer[]): RouteNode | null {
  const obstacles: Obstacle[] = [];
  for (const { geometry, opacity, visible } of layers) {
    if (!geometry || !visible || opacity <= 0) continue;
    for (const contour of geometry.contours)
      if (contour.depth % 2 === 0) obstacles.push({ bounds: contourBounds(contour) });
    for (const { start, end } of geometry.previewHairlines ?? [])
      obstacles.push({
        guide: [start, end],
        bounds: {
          min: { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) },
          max: { x: Math.max(start.x, end.x), y: Math.max(start.y, end.y) },
        },
      });
  }
  const build = (entries: Obstacle[]): RouteNode | null => {
    const bounds = unionBounds(entries.map((entry) => entry.bounds));
    if (!bounds) return null;
    if (entries.length <= 8) return { bounds, obstacles: entries };
    const axis = bounds.max.x - bounds.min.x >= bounds.max.y - bounds.min.y ? 'x' : 'y';
    entries.sort(
      (a, b) => a.bounds.min[axis] + a.bounds.max[axis] - (b.bounds.min[axis] + b.bounds.max[axis]),
    );
    const middle = Math.floor(entries.length / 2);
    const lower = build(entries.slice(0, middle));
    const upper = build(entries.slice(middle));
    return lower && upper ? { bounds, children: [lower, upper] } : (lower ?? upper);
  };
  return build(obstacles);
}

export function routeArtworkCrossings(
  root: RouteNode | null,
  line: LeaderLine,
  clearance: number,
  // Optional witnesses guide local detours. A leg may exit the target pad while its start remains inside.
  blockers?: BoundsMm[],
  target = line[0],
  pixelsPerMm = 0,
): number {
  const pixelLength = pixelsPerMm * Math.hypot(line[1].x - line[0].x, line[1].y - line[0].y);
  let visits = 0;
  let count = 0;
  const visit = (node: RouteNode) => {
    // Bound scoring on dense artwork. Saturate rather than prefer a partly scored route.
    if (++visits > 1024 || count >= 32 || !leaderCrossesBounds(line, node.bounds, clearance))
      return;
    for (const child of node.children ?? []) visit(child);
    for (const obstacle of node.obstacles ?? []) {
      if (
        obstacle.guide
          ? leadersCross(line, obstacle.guide)
          : // The leader must be able to exit the pad or board boundary containing its own tip.
            !(contains(obstacle.bounds, target) && contains(obstacle.bounds, line[0])) &&
            leaderCrossesBounds(line, obstacle.bounds, clearance)
      ) {
        // A long stripe across a component obscures more artwork than grazing its
        // clearance margin. Keep this penalty in display units at every zoom level.
        count +=
          1 +
          (pixelLength && !obstacle.guide
            ? (pixelLength * Math.max(0, clippedFraction(line, obstacle.bounds, 0))) / 5
            : 0);
        if (blockers && blockers.length < 4) blockers.push(obstacle.bounds);
      }
    }
  };
  if (root) visit(root);
  return visits > 1024 ? 32 : Math.min(count, 32);
}
