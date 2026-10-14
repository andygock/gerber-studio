import { type BoundaryEdge, containsPoint, type SelectionItem } from '@gerber-studio/geometry';
import type { BoundsMm, PointMm } from '@gerber-studio/shared';
import { closestEdges } from './clearance';
import { geometryEdges } from './measurements';
import type { NavigationProfileId } from './navigation';

export type SelectionOperation = 'replace' | 'add' | 'toggle' | 'remove';
export function selectionOperation(
  modifiers: {
    shiftKey: boolean;
    ctrlKey: boolean;
    metaKey?: boolean;
  },
  profile?: NavigationProfileId,
): SelectionOperation {
  if (profile === 'autocad')
    return modifiers.shiftKey
      ? 'remove'
      : modifiers.ctrlKey || modifiers.metaKey
        ? 'toggle'
        : 'add';
  if (profile === 'altium') return modifiers.shiftKey ? 'toggle' : 'replace';
  return modifiers.ctrlKey || modifiers.metaKey ? 'toggle' : modifiers.shiftKey ? 'add' : 'replace';
}
// Stable insertion order supports tables; deduplicate hits so each ID is toggled only once.
export function applySelection(
  current: readonly string[],
  hits: readonly string[],
  operation: SelectionOperation,
): string[] {
  if (operation === 'replace') return [...new Set(hits)];
  const selected = new Set(current);
  for (const id of new Set(hits)) {
    if (operation === 'remove' || (operation === 'toggle' && selected.has(id))) selected.delete(id);
    else selected.add(id);
  }
  return [...selected];
}

// Crossing means intersection with actual material (including touching its boundary), not bounding
// boxes. Rectangle corners catch enclosure; analytic boundary pairs catch lines/arcs crossing sides.
export function crossingItems(items: readonly SelectionItem[], bounds: BoundsMm): string[] {
  const corners = [
    bounds.min,
    { x: bounds.max.x, y: bounds.min.y },
    bounds.max,
    { x: bounds.min.x, y: bounds.max.y },
  ];
  const sides: BoundaryEdge[] = corners.map((start, i) => ({
    start,
    end: corners[(i + 1) % 4] as PointMm,
    arc: null,
  }));
  const inside = (p: PointMm) =>
    p.x >= bounds.min.x && p.x <= bounds.max.x && p.y >= bounds.min.y && p.y <= bounds.max.y;
  let work = 0;
  return items
    .filter((item) => {
      if (
        item.bounds.max.x < bounds.min.x ||
        item.bounds.min.x > bounds.max.x ||
        item.bounds.max.y < bounds.min.y ||
        item.bounds.min.y > bounds.max.y
      )
        return false;
      // Reserve worst-case corner-ray plus side-intersection work before allocating edge arrays. This
      // conservative budget also bounds expensive containsPoint queries on unusually complex items.
      work +=
        item.geometry.contours.reduce(
          (sum, contour) => sum + (contour.kind === 'circle' ? 1 : contour.vertices.length),
          0,
        ) * 8;
      if (work > 200000)
        throw new Error('Crossing selection exceeds 200000 boundary checks. Use a smaller area.');
      if (corners.some((p) => containsPoint(item.geometry, p))) return true;
      for (const edge of geometryEdges(item.geometry)) {
        if (inside(edge.start) || inside(edge.end)) return true;
        for (const side of sides) {
          if (closestEdges(edge, side).distance <= 1e-9) return true;
        }
      }
      return false;
    })
    .map((item) => item.id);
}
export function selectionRectangle(a: PointMm, b: PointMm): BoundsMm {
  return {
    min: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) },
    max: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) },
  };
}
