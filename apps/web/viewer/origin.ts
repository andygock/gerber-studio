import type { Camera, Viewport } from './camera';
import { worldToScreen } from './camera';
import { type CoordinateFrame, worldFrame } from './coordinates';

// The actual world datum never moves with artwork bounds. Only the off-screen orientation glyph docks.
export function originPlacement(camera: Camera, viewport: Viewport) {
  const point = worldToScreen({ x: 0, y: 0 }, camera, viewport);
  const visible =
    point.x >= 0 && point.x <= viewport.width && point.y >= 0 && point.y <= viewport.height;
  return { point, visible, glyph: visible ? point : { x: 18, y: viewport.height - 22 } };
}
export function drawOrigin(
  context: CanvasRenderingContext2D,
  camera: Camera,
  viewport: Viewport,
  frame: CoordinateFrame = worldFrame,
): void {
  const placement = originPlacement(
    {
      ...camera,
      centre: { x: camera.centre.x - frame.origin.x, y: camera.centre.y - frame.origin.y },
    },
    viewport,
  );
  const { point, visible, glyph } = placement;
  // Rotate screen-sized axes with the UCS; WCS stays immutable underneath the drafting frame.
  if (frame.angle !== 0) {
    const angle = (frame.angle * Math.PI) / 180;
    context.strokeStyle = '#81c995';
    context.beginPath();
    context.moveTo(glyph.x, glyph.y);
    context.lineTo(glyph.x + 28 * Math.cos(angle), glyph.y - 28 * Math.sin(angle));
    context.moveTo(glyph.x, glyph.y);
    context.lineTo(glyph.x - 28 * Math.sin(angle), glyph.y - 28 * Math.cos(angle));
    context.stroke();
    context.fillStyle = '#c4cdd5';
    context.fillText?.('UCS X', glyph.x + 30 * Math.cos(angle), glyph.y - 30 * Math.sin(angle));
    context.fillText?.('Y', glyph.x - 30 * Math.sin(angle), glyph.y - 30 * Math.cos(angle));
    return;
  }
  context.lineWidth = 1;
  context.setLineDash?.([]);
  // Faint full axes retain the physical X=0/Y=0 positions; coloured positive-axis arrows are screen-sized.
  context.globalAlpha = 0.4;
  if (point.y >= 0 && point.y <= viewport.height) {
    context.strokeStyle = '#f28b82';
    context.beginPath();
    context.moveTo(0, point.y);
    context.lineTo(viewport.width, point.y);
    context.stroke();
  }
  if (point.x >= 0 && point.x <= viewport.width) {
    context.strokeStyle = '#81c995';
    context.beginPath();
    context.moveTo(point.x, 0);
    context.lineTo(point.x, viewport.height);
    context.stroke();
  }
  context.globalAlpha = 1;
  context.font = '11px monospace';
  for (const axis of ['x', 'y'] as const) {
    const x = glyph.x + (axis === 'x' ? 28 : 0),
      y = glyph.y - (axis === 'y' ? 28 : 0);
    context.strokeStyle = axis === 'x' ? '#f28b82' : '#81c995';
    context.fillStyle = context.strokeStyle;
    context.beginPath();
    context.moveTo(glyph.x, glyph.y);
    context.lineTo(x, y);
    if (axis === 'x') {
      context.moveTo(x - 4, y - 3);
      context.lineTo(x, y);
      context.lineTo(x - 4, y + 3);
    } else {
      context.moveTo(x - 3, y + 4);
      context.lineTo(x, y);
      context.lineTo(x + 3, y + 4);
    }
    context.stroke();
    context.fillText?.(axis.toUpperCase(), x + 3, y - 3);
  }
  context.fillStyle = '#c4cdd5';
  context.fillText?.(visible ? '(0,0)' : 'WCS · origin off-screen', glyph.x + 5, glyph.y + 14);
}
