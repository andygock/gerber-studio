import type { BoundsMm, PointMm } from '@gerber-studio/shared';

// Viewport sizes and pointer positions use CSS pixels, independent of the canvas backing resolution.
export interface Viewport {
  readonly width: number;
  readonly height: number;
}
// Camera centre is world millimetres; scale converts millimetres to CSS pixels.
export interface Camera {
  readonly centre: PointMm;
  readonly pixelsPerMm: number;
}
export const initialCamera: Camera = { centre: { x: 0, y: 0 }, pixelsPerMm: 1 };
export function fitCamera(bounds: BoundsMm | null, viewport: Viewport, padding = 24): Camera {
  if (!bounds) return initialCamera;
  // Reserve padding in CSS pixels on each side, protect empty extents and clamp extreme zoom scales.
  const width = Math.max(bounds.max.x - bounds.min.x, 0.000001),
    height = Math.max(bounds.max.y - bounds.min.y, 0.000001);
  return {
    centre: { x: (bounds.min.x + bounds.max.x) / 2, y: (bounds.min.y + bounds.max.y) / 2 },
    pixelsPerMm: Math.max(
      1e-6,
      Math.min(
        1e6,
        (viewport.width - 2 * padding) / width,
        (viewport.height - 2 * padding) / height,
      ),
    ),
  };
}
// Gerber is Y-up; screen coordinates are Y-down. Apply that reversal only at the view boundary.
export function worldToScreen(point: PointMm, camera: Camera, viewport: Viewport): PointMm {
  return {
    x: viewport.width / 2 + (point.x - camera.centre.x) * camera.pixelsPerMm,
    y: viewport.height / 2 - (point.y - camera.centre.y) * camera.pixelsPerMm,
  };
}
export function screenToWorld(point: PointMm, camera: Camera, viewport: Viewport): PointMm {
  return {
    x: camera.centre.x + (point.x - viewport.width / 2) / camera.pixelsPerMm,
    y: camera.centre.y - (point.y - viewport.height / 2) / camera.pixelsPerMm,
  };
}
export function zoomCamera(
  camera: Camera,
  viewport: Viewport,
  anchor: PointMm,
  factor: number,
): Camera {
  // Solve the new centre so the world point under the pointer stays fixed while zooming.
  const world = screenToWorld(anchor, camera, viewport);
  const pixelsPerMm = Math.max(1e-6, Math.min(1e6, camera.pixelsPerMm * factor));
  return {
    pixelsPerMm,
    centre: {
      x: world.x - (anchor.x - viewport.width / 2) / pixelsPerMm,
      y: world.y + (anchor.y - viewport.height / 2) / pixelsPerMm,
    },
  };
}
// Deltas are screen-pixel motion; move the camera oppositely so artwork follows the drag.
export function panCamera(camera: Camera, dx: number, dy: number): Camera {
  return {
    ...camera,
    centre: {
      x: camera.centre.x - dx / camera.pixelsPerMm,
      y: camera.centre.y + dy / camera.pixelsPerMm,
    },
  };
}
export function measurement(a: PointMm, b: PointMm) {
  return { dx: b.x - a.x, dy: b.y - a.y, distance: Math.hypot(b.x - a.x, b.y - a.y) };
}
