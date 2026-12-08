import type { PointMm } from '@gerber-studio/shared';

// Camera centre is world millimetres; scale converts millimetres to CSS pixels.
export interface Camera {
  readonly centre: PointMm;
  readonly pixelsPerMm: number;
}
export const initialCamera: Camera = { centre: { x: 0, y: 0 }, pixelsPerMm: 1 };
