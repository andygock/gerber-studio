import { boundary, type GeometryDocument } from '@gerber-studio/geometry';

/** Caller supplies the shared world-to-canvas transform; all shapes remain in mm. */
export function drawGeometry(
  context: CanvasRenderingContext2D,
  geometry: GeometryDocument,
  colour: string,
): void {
  context.fillStyle = colour;
  for (const shape of geometry.shapes) {
    context.beginPath();
    if (shape.kind === 'circle')
      context.arc(shape.centre.x, shape.centre.y, shape.radius, 0, 2 * Math.PI);
    else if (shape.kind === 'rectangle')
      context.rect(
        shape.centre.x - shape.width / 2,
        shape.centre.y - shape.height / 2,
        shape.width,
        shape.height,
      );
    else {
      const [a, b, c, d] = boundary(shape);
      if (!a || !b || !c || !d) continue;
      const angle = Math.atan2(shape.end.y - shape.start.y, shape.end.x - shape.start.x);
      context.moveTo(a[0], a[1]);
      context.lineTo(b[0], b[1]);
      context.arc(shape.end.x, shape.end.y, shape.radius, angle - Math.PI / 2, angle + Math.PI / 2);
      context.lineTo(d[0], d[1]);
      context.arc(
        shape.start.x,
        shape.start.y,
        shape.radius,
        angle + Math.PI / 2,
        angle + (3 * Math.PI) / 2,
      );
    }
    context.closePath();
    context.fill();
  }
}
