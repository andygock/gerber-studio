import { bulgeArc, type GeometryDocument } from '@gerber-studio/geometry';

// Cache by immutable geometry identity; weak ownership allows discarded snapshots to be collected.
const paths = new WeakMap<GeometryDocument, Path2D>();

/** Caller supplies the shared world-to-canvas transform; all contours remain in mm. */
export function drawGeometry(
  context: CanvasRenderingContext2D,
  geometry: GeometryDocument,
  colour: string,
): void {
  context.fillStyle = colour;
  const path = geometryPath(context, geometry);
  // Even-odd filling preserves holes/islands independently of contour winding.
  if (path === context) context.fill('evenodd');
  else context.fill(path as Path2D, 'evenodd');
}

// Stroke the fill boundaries; the caller supplies transform and world-unit line width.
export function strokeGeometry(
  context: CanvasRenderingContext2D,
  geometry: GeometryDocument,
  colour: string,
): void {
  context.strokeStyle = colour;
  const path = geometryPath(context, geometry);
  if (path === context) context.stroke();
  else context.stroke(path as Path2D);
}

// Stroke each source segment separately within one path so D02 gaps remain open.
// The caller sets a one-CSS-pixel line width in the current world transform.
export function strokePreviewHairlines(
  context: CanvasRenderingContext2D,
  geometry: GeometryDocument,
  colour: string,
): void {
  if (!geometry.previewHairlines?.length) return;
  context.strokeStyle = colour;
  context.beginPath();
  for (const { start, end } of geometry.previewHairlines) {
    context.moveTo(start.x, start.y);
    context.lineTo(end.x, end.y);
  }
  context.stroke();
}

function geometryPath(
  context: CanvasRenderingContext2D,
  geometry: GeometryDocument,
): Path2D | CanvasRenderingContext2D {
  const cached = paths.get(geometry);
  if (cached) return cached;
  const path = typeof Path2D === 'undefined' ? context : new Path2D();
  if (path === context) context.beginPath();
  for (const contour of geometry.contours) {
    if (contour.kind === 'circle') {
      path.moveTo(contour.centre.x + contour.radius, contour.centre.y);
      path.arc(contour.centre.x, contour.centre.y, contour.radius, 0, 2 * Math.PI);
    } else {
      const first = contour.vertices[0];
      if (!first) continue;
      path.moveTo(first[0], first[1]);
      for (const [i, a] of contour.vertices.entries()) {
        const b = contour.vertices[(i + 1) % contour.vertices.length];
        if (!b) continue;
        if (a[2]) {
          const arc = bulgeArc(a, b);
          path.arc(
            arc.centre.x,
            arc.centre.y,
            arc.radius,
            arc.startAngle,
            arc.startAngle + arc.sweep,
            arc.sweep < 0,
          );
        } else path.lineTo(b[0], b[1]);
      }
    }
    path.closePath();
  }
  if (typeof Path2D !== 'undefined' && path instanceof Path2D) {
    paths.set(geometry, path);
  }
  return path;
}
