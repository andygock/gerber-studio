import type { DrawingPrimitive } from '@gerber-studio/shared';
import { drawingGeometry, primitiveVertices } from './drawing';
// Distances are measured from the chosen corner along its two adjacent straight edges.
// Angle mode is the triangle angle at the first cut point, measured towards the original corner.
export function chamferDrawing(
  p: DrawingPrimitive,
  corner: number,
  first: number,
  second: number,
  angleMode = false,
): DrawingPrimitive {
  if (p.kind === 'circle') throw new Error('Circles have no straight corners.');
  const points = primitiveVertices(p),
    closed = p.kind === 'rectangle' || p.kind === 'polygon' || p.closed;
  if (
    !Number.isInteger(corner) ||
    corner < (closed ? 0 : 1) ||
    corner >= points.length - (closed ? 0 : 1)
  )
    throw new Error('Choose an interior corner.');
  const centre = points[corner],
    before = points[(corner - 1 + points.length) % points.length],
    after = points[(corner + 1) % points.length];
  if (!centre || !before || !after) throw new Error('Missing corner vertices.');
  const a = { x: before.x - centre.x, y: before.y - centre.y },
    b = { x: after.x - centre.x, y: after.y - centre.y },
    al = Math.hypot(a.x, a.y),
    bl = Math.hypot(b.x, b.y);
  const theta = Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y) / (al * bl))));
  if (theta < 1e-9 || Math.PI - theta < 1e-9)
    throw new Error('Chamfer requires a non-collinear corner.');
  let distance = second;
  if (angleMode) {
    const angle = (second * Math.PI) / 180;
    if (!(angle > 0 && angle < Math.PI - theta))
      throw new Error('Chamfer angle exceeds this corner triangle.');
    distance = (first * Math.sin(angle)) / Math.sin(theta + angle);
  }
  if (
    ![first, distance].every(Number.isFinite) ||
    first <= 0 ||
    distance <= 0 ||
    first >= al - 1e-9 ||
    distance >= bl - 1e-9
  )
    throw new Error('Chamfer distances must fit within adjacent edges.');
  const cutA = { x: centre.x + (a.x * first) / al, y: centre.y + (a.y * first) / al },
    cutB = { x: centre.x + (b.x * distance) / bl, y: centre.y + (b.y * distance) / bl };
  const result: DrawingPrimitive = {
    kind: 'polyline',
    width: p.kind === 'line' || p.kind === 'polyline' ? p.width : 1,
    closed,
    points: [...points.slice(0, corner), cutA, cutB, ...points.slice(corner + 1)],
  };
  drawingGeometry({ id: 'chamfer-admission', enabled: true, polarity: 'dark', primitive: result });
  return result;
}
