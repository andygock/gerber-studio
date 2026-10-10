import { bulgeArc, type GeometryDocument } from '@gerber-studio/geometry';

/** Caller supplies the shared world-to-canvas transform; all contours remain in mm. */
export function drawGeometry(
  context: CanvasRenderingContext2D,
  geometry: GeometryDocument,
  colour: string,
): void {
  context.fillStyle = colour;
  context.beginPath();
  for (const contour of geometry.contours) {
    if (contour.kind === 'circle') {
      context.moveTo(contour.centre.x + contour.radius, contour.centre.y);
      context.arc(contour.centre.x, contour.centre.y, contour.radius, 0, 2 * Math.PI);
    } else {
      const first = contour.vertices[0];
      if (!first) continue;
      context.moveTo(first[0], first[1]);
      for (const [i, a] of contour.vertices.entries()) {
        const b = contour.vertices[(i + 1) % contour.vertices.length];
        if (!b) continue;
        if (a[2]) {
          const arc = bulgeArc(a, b);
          context.arc(
            arc.centre.x,
            arc.centre.y,
            arc.radius,
            arc.startAngle,
            arc.startAngle + arc.sweep,
            arc.sweep < 0,
          );
        } else context.lineTo(b[0], b[1]);
      }
    }
    context.closePath();
  }
  context.fill('evenodd');
}
