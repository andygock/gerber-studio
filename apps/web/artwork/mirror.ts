import {
  type GeometryDocument,
  INTEGER_SCALE,
  type RigidTransform,
  scaledCoordinate,
} from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';
import { artworkSubset, pasteArtwork, replaceArtworkSubset } from './geometry';
import { transformGeometry } from './replacement';

// Axis points are in world millimetres, regardless of the drafting coordinate frame.
export type MirrorAxis = readonly [PointMm, PointMm];

// Compose a local X reflection (across the Y axis) with twice the rotation from that axis.
// Translate afterwards to keep the first axis point fixed.
export function mirrorTransform([first, second]: MirrorAxis): RigidTransform | null {
  const dx = second.x - first.x;
  const dy = second.y - first.y;
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length < 1 / INTEGER_SCALE) return null;
  const x = dx / length;
  const y = dy / length;
  const displacement = 2 * (first.x * y - first.y * x);
  const translation = { x: displacement * y, y: -displacement * x };
  if (![translation.x, translation.y].every(Number.isFinite)) return null;
  return { angle: 2 * Math.atan2(-dx, dy), translation };
}

export function mirrorArtwork(
  document: GeometryDocument,
  ids: readonly string[],
  axis: MirrorAxis,
  keepOriginals: boolean,
): GeometryDocument {
  const transform = mirrorTransform(axis);
  if (!transform) throw new Error('Mirror line needs two distinct, finite points.');
  const reflected = transformGeometry(artworkSubset(document, ids), transform, true);
  if (!reflected.boundsMm) throw new Error('Select objects to mirror.');
  // Even a layer with no remaining material must respect the clipping envelope for future edits.
  const { min, max } = reflected.boundsMm;
  for (const value of [min.x, min.y, max.x, max.y]) scaledCoordinate(value);
  return keepOriginals
    ? pasteArtwork(document, reflected)
    : replaceArtworkSubset(document, ids, reflected);
}
