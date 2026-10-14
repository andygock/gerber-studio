import type { PointMm } from '@gerber-studio/shared';

// A right-handed 2D UCS maps entry/display coordinates to immutable world millimetres.
export interface CoordinateFrame {
  readonly origin: PointMm;
  readonly angle: number;
}
export const worldFrame: CoordinateFrame = { origin: { x: 0, y: 0 }, angle: 0 };
export function toWorld(point: PointMm, frame: CoordinateFrame): PointMm {
  const a = (frame.angle * Math.PI) / 180;
  return {
    x: frame.origin.x + point.x * Math.cos(a) - point.y * Math.sin(a),
    y: frame.origin.y + point.x * Math.sin(a) + point.y * Math.cos(a),
  };
}
export function toLocal(point: PointMm, frame: CoordinateFrame): PointMm {
  const a = (frame.angle * Math.PI) / 180,
    x = point.x - frame.origin.x,
    y = point.y - frame.origin.y;
  return { x: x * Math.cos(a) + y * Math.sin(a), y: -x * Math.sin(a) + y * Math.cos(a) };
}
// Explicit prefixes have priority: # is absolute UCS, @ is a UCS vector from the last world point.
// Bare pairs are absolute, like command-line entry with dynamic input disabled; polar angles are degrees.
export function parseCoordinate(text: string, frame: CoordinateFrame, last: PointMm): PointMm {
  const match =
    /^([@#]?)([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*([,<])\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)$/i.exec(
      text.trim(),
    );
  if (!match) throw new Error('Enter x,y, #x,y, @dx,dy or distance<angle (mm/degrees).');
  const first = Number(match[2]),
    second = Number(match[4]);
  const local =
    match[3] === '<'
      ? {
          x: first * Math.cos((second * Math.PI) / 180),
          y: first * Math.sin((second * Math.PI) / 180),
        }
      : { x: first, y: second };
  const result = toWorld(local, match[1] === '@' ? { ...frame, origin: last } : frame);
  if (
    ![result.x, result.y].every(Number.isFinite) ||
    Math.max(Math.abs(result.x), Math.abs(result.y)) > 1000000
  )
    throw new Error('Coordinates must be finite and within 1000000 mm.');
  return result;
}
