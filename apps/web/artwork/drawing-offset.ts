import type { DrawingPrimitive, PointMm } from '@gerber-studio/shared';
import { drawingGeometry } from './drawing';
// Positive distances mean outside closed boundaries and left of open paths in world Y-up coordinates.
// Mitre offsets retain straight editable edges; self-crossing/collapsed results fail admission.
export function offsetDrawing(p: DrawingPrimitive, distance: number): DrawingPrimitive {
  if (!Number.isFinite(distance) || !distance || Math.abs(distance) > 1_000_000)
    throw new Error('Enter a non-zero finite offset in mm.');
  let result: DrawingPrimitive;
  if (p.kind === 'circle') result = { ...p, radius: p.radius + distance };
  else if (p.kind === 'polygon')
    result = { ...p, radius: p.radius + distance / Math.cos(Math.PI / p.sides) };
  else if (p.kind === 'rectangle') {
    const a = (p.angle * Math.PI) / 180;
    result = {
      ...p,
      origin: {
        x: p.origin.x - distance * Math.cos(a) + distance * Math.sin(a),
        y: p.origin.y - distance * Math.sin(a) - distance * Math.cos(a),
      },
      width: p.width + 2 * distance,
      height: p.height + 2 * distance,
    };
  } else {
    const points = p.points;
    const vertex = (i: number): PointMm => {
      const point = points[(i + points.length) % points.length];
      if (!point) throw new Error('Missing offset vertex.');
      return point;
    };
    // Translate the orientation sum so small outlines retain their handedness far from the datum.
    const datum = vertex(0);
    const area = points.reduce((sum, a, i) => {
      const b = vertex(i + 1);
      return sum + (a.x - datum.x) * (b.y - datum.y) - (a.y - datum.y) * (b.x - datum.x);
    }, 0);
    const amount = p.closed ? (area > 0 ? -distance : distance) : distance;
    const edge = (i: number) => {
      const a = vertex(i),
        b = vertex(i + 1),
        dx = b.x - a.x,
        dy = b.y - a.y,
        length = Math.hypot(dx, dy);
      if (length < 1e-9) throw new Error('Offset needs distinct vertices.');
      return {
        a: { x: a.x - (dy / length) * amount, y: a.y + (dx / length) * amount },
        d: { x: dx, y: dy },
      };
    };
    const shifted = points.map((_, i) => {
      if (!p.closed && i === 0) return edge(0).a;
      if (!p.closed && i === points.length - 1) {
        const e = edge(i - 1);
        return { x: e.a.x + e.d.x, y: e.a.y + e.d.y };
      }
      const before = edge(i - 1),
        after = edge(i),
        denominator = before.d.x * after.d.y - before.d.y * after.d.x;
      if (p.closed && denominator * area < -1e-9)
        throw new Error(
          'Concave closed offsets require topology-aware inset handling; choose convex geometry.',
        );
      if (Math.abs(denominator) < 1e-12) {
        if (before.d.x * after.d.x + before.d.y * after.d.y <= 0)
          throw new Error('Cannot offset a reversing corner.');
        return after.a;
      }
      const dx = after.a.x - before.a.x,
        dy = after.a.y - before.a.y;
      const t = (dx * after.d.y - dy * after.d.x) / denominator;
      return { x: before.a.x + t * before.d.x, y: before.a.y + t * before.d.y };
    });
    for (let i = 0; i < points.length - (p.closed ? 0 : 1); i++) {
      const a = shifted[i],
        b = shifted[(i + 1) % points.length],
        d = edge(i).d;
      if (!a || !b || (b.x - a.x) * d.x + (b.y - a.y) * d.y <= 1e-9)
        throw new Error('Offset collapses or reverses an edge.');
    }
    result = { ...p, points: shifted };
  }
  drawingGeometry({ id: 'offset-admission', enabled: true, polarity: 'dark', primitive: result });
  return result;
}
