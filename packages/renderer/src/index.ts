import { bulgeArc, type GeometryDocument } from '@gerber-studio/geometry';

const paths = new WeakMap<GeometryDocument, Path2D>();

/** Caller supplies the shared world-to-canvas transform; all contours remain in mm. */
export function drawGeometry(
  context: CanvasRenderingContext2D,
  geometry: GeometryDocument,
  colour: string,
): void {
  context.fillStyle = colour;
  const cached = paths.get(geometry);
  if (cached) {
    context.fill(cached, 'evenodd');
    return;
  }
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
    context.fill(path, 'evenodd');
  } else context.fill('evenodd');
}
