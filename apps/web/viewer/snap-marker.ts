import type { PointMm } from '@gerber-studio/shared';
import type { SnapMode } from './snap-geometry';

// All marker dimensions are CSS pixels, independent of zoom and UCS rotation. Shapes distinguish
// geometric constraints visually; the accompanying label remains the accessible feature description.
export function drawSnapMarker(context: CanvasRenderingContext2D, p: PointMm, mode: SnapMode) {
  const line = (x1: number, y1: number, x2: number, y2: number) => {
    context.moveTo(p.x + x1, p.y + y1);
    context.lineTo(p.x + x2, p.y + y2);
  };
  context.beginPath();
  switch (mode) {
    case 'endpoint':
      context.rect(p.x - 5, p.y - 5, 10, 10);
      break;
    case 'midpoint':
      line(-6, 5, 0, -6);
      line(0, -6, 6, 5);
      line(6, 5, -6, 5);
      break;
    case 'center':
      context.arc(p.x, p.y, 5, 0, 2 * Math.PI);
      break;
    case 'geometric-center':
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5,
          b = a + (2 * Math.PI) / 5;
        line(6 * Math.cos(a), 6 * Math.sin(a), 6 * Math.cos(b), 6 * Math.sin(b));
      }
      break;
    case 'quadrant':
      line(0, -6, 6, 0);
      line(6, 0, 0, 6);
      line(0, 6, -6, 0);
      line(-6, 0, 0, -6);
      break;
    case 'node':
      context.arc(p.x, p.y, 5, 0, 2 * Math.PI);
      line(-6, -6, 6, 6);
      line(-6, 6, 6, -6);
      break;
    case 'insertion':
      line(-5, -5, -5, 5);
      line(-5, 5, 5, 5);
      line(-2, -2, -2, 2);
      line(-2, 2, 2, 2);
      break;
    case 'perpendicular':
      line(-5, -5, -5, 5);
      line(-5, 5, 5, 5);
      line(-5, 0, 0, 0);
      line(0, 0, 0, 5);
      break;
    case 'tangent':
      context.arc(p.x, p.y + 2, 4, 0, 2 * Math.PI);
      line(-6, -2, 6, -2);
      break;
    case 'nearest':
      line(-5, -5, 5, -5);
      line(5, -5, -5, 5);
      line(-5, 5, 5, 5);
      line(5, 5, -5, -5);
      break;
    case 'extension':
      context.setLineDash([2, 2]);
      line(-8, 0, 8, 0);
      break;
    case 'parallel':
      line(-6, 2, 2, -6);
      line(-2, 6, 6, -2);
      break;
    case 'apparent-intersection':
      context.rect(p.x - 5, p.y - 5, 10, 10);
      line(-5, -5, 5, 5);
      line(-5, 5, 5, -5);
      break;
    case 'intersection':
      line(-5, -5, 5, 5);
      line(-5, 5, 5, -5);
      break;
  }
  context.stroke();
  context.setLineDash([]);
}
