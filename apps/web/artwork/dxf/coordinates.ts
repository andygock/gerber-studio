import type { DxfTag } from '../dxf';
import { dxfNumber } from './tags';

export type Vector = readonly [number, number, number];
export type Affine = readonly [Vector, Vector, Vector, Vector];
export const identity: Affine = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [0, 0, 0],
];

export const add = (a: Vector, b: Vector): Vector => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: Vector, n: number): Vector => [a[0] * n, a[1] * n, a[2] * n];
export const vector = (m: Affine, [x, y, z]: Vector): Vector =>
  add(add(scale(m[0], x), scale(m[1], y)), scale(m[2], z));
export const point = (m: Affine, p: Vector): Vector => add(vector(m, p), m[3]);
export const compose = (a: Affine, b: Affine): Affine => [
  vector(a, b[0]),
  vector(a, b[1]),
  vector(a, b[2]),
  point(a, b[3]),
];

export function cross([x, y, z]: Vector, [a, b, c]: Vector): Vector {
  return [y * c - z * b, z * a - x * c, x * b - y * a];
}

export function objectCoordinates(tags: readonly DxfTag[]): Affine {
  const n: Vector = [dxfNumber(tags, 210, 0), dxfNumber(tags, 220, 0), dxfNumber(tags, 230, 1)];
  const length = Math.hypot(...n);
  if (!length || !Number.isFinite(length)) throw new Error('Invalid DXF extrusion direction.');
  const normal = scale(n, 1 / length);
  // The DXF arbitrary-axis algorithm makes OCS X deterministic even for a vertical normal.
  const up: Vector =
    Math.abs(normal[0]) < 1 / 64 && Math.abs(normal[1]) < 1 / 64 ? [0, 1, 0] : [0, 0, 1];
  const axis = cross(up, normal);
  const x = scale(axis, 1 / Math.hypot(...axis));
  return [x, cross(normal, x), normal, [0, 0, 0]];
}

export function boardPoint(p: Vector): readonly [number, number] {
  if (!p.every(Number.isFinite)) throw new Error('DXF transformed coordinates overflow.');
  if (Math.abs(p[2]) > 1e-10) throw new Error('DXF geometry lies outside the zero Z board plane.');
  return [p[0], p[1]];
}

export function boardAxes(m: Affine): void {
  for (const axis of [m[0], m[1]])
    if (!Math.hypot(...axis) || Math.abs(axis[2]) > 1e-12 * Math.hypot(...axis))
      throw new Error('DXF geometry is tilted relative to the board plane.');
}
