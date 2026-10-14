import type { GeometryDocument, RigidTransform } from '@gerber-studio/geometry';
import type { DrawingArray } from '@gerber-studio/shared';
import { gerberOptions } from '../import/config';
import { combineArtwork, transformGeometry } from './replacement';

// This cap bounds transforms and Boolean operands independently of the geometry engine's vertex budget.
export const arrayLimit = 512;
export function validateArray(array: DrawingArray): void {
  const count = (value: number) => Number.isInteger(value) && value >= 1 && value <= arrayLimit;
  if (
    array.kind !== 'rectangular' ||
    !count(array.rows) ||
    !count(array.columns) ||
    array.rows * array.columns > arrayLimit ||
    ![array.rowPitch, array.columnPitch, array.angle].every(Number.isFinite) ||
    (array.rows > 1 && array.rowPitch === 0) ||
    (array.columns > 1 && array.columnPitch === 0) ||
    Math.max(Math.abs(array.rowPitch), Math.abs(array.columnPitch)) > 1_000_000
  )
    throw new Error(
      `Rectangular arrays need finite non-zero pitches and at most ${arrayLimit} items.`,
    );
}
// Counts include transform zero; rotated pitches are vectors and must never include UCS origin translation.
export function arrayTransforms(array: DrawingArray): readonly RigidTransform[] {
  validateArray(array);
  const result: RigidTransform[] = [],
    a = (array.angle * Math.PI) / 180;
  for (let row = 0; row < array.rows; row++)
    for (let column = 0; column < array.columns; column++) {
      const x = column * array.columnPitch,
        y = row * array.rowPitch;
      result.push({
        angle: 0,
        translation: { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) },
      });
    }
  return result;
}

// Resolved seed snapshots retain holes. Union all instances before applying a clear drawing array to its layer.
export function arrayGeometry(
  seed: GeometryDocument,
  array: DrawingArray,
  includeSeed = true,
): GeometryDocument {
  // Material arrays already contain the seed in their target. Skipping it avoids a redundant clipping pass.
  const transforms = arrayTransforms(array).filter((_, index) => includeSeed || index !== 0);
  const vertices = seed.contours.reduce(
    (sum, c) => sum + (c.kind === 'circle' ? 4 : c.vertices.length),
    0,
  );
  if (vertices * transforms.length > gerberOptions.maxGeometryVertices)
    throw new Error('Array exceeds the configured geometry vertex budget.');
  const copies = transforms.map((transform) => {
    const geometry = transformGeometry(seed, transform),
      bounds = geometry.boundsMm;
    if (
      bounds &&
      Math.max(
        Math.abs(bounds.min.x),
        Math.abs(bounds.min.y),
        Math.abs(bounds.max.x),
        Math.abs(bounds.max.y),
      ) > 1_000_000
    )
      throw new Error('Array exceeds the world-mm coordinate envelope.');
    return { geometry, polarity: 'dark' as const };
  });
  return combineArtwork(copies);
}
