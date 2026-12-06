import type { DxfPrimitive } from '@gerber-studio/exporter-dxf';
import { scaledCoordinate, type Vertex } from '@gerber-studio/geometry';
import type { DxfTag } from '../dxf';
import { type Affine, vector } from './coordinates';
import { dxfNumber } from './tags';

type Ellipse = Extract<DxfPrimitive, { type: 'ELLIPSE' }>;
const turn = 2 * Math.PI;
export const DXF_CURVE_TOLERANCE_MM = 0.005;
export const ellipseClosed = (ellipse: Ellipse) => Math.abs(ellipse.end - ellipse.start) === turn;
const offset = (angle: number) => (angle < 0 ? (angle % turn) + turn : angle % turn);
export const ellipseSweep = (ellipse: Ellipse) =>
  ellipseClosed(ellipse) ? turn : offset(ellipse.end - ellipse.start);

// Recover the principal axes of an affine image and remap its parameter interval to world +Z.
export function affineEllipse(
  m: Affine,
  centre: Ellipse['centre'],
  radius: number,
  start: number,
  end: number,
): Ellipse {
  const [[a, b], [c, d]] = m;
  const determinant = a * d - b * c;
  const norm = Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d));
  const u = a / norm,
    v = b / norm,
    w = c / norm,
    z = d / norm;
  const xx = u * u + w * w,
    xy = u * v + w * z,
    yy = v * v + z * z;
  const theta = Math.atan2(2 * xy, xx - yy) / 2;
  const x = Math.cos(theta),
    y = Math.sin(theta);
  const major = Math.hypot(x * a + y * b, x * c + y * d);
  const ratio = Math.min(1, Math.abs(determinant / major / major));
  if (!(ratio > 0) || !Number.isFinite(radius * major))
    throw new Error('Invalid transformed DXF ellipse.');
  const parameter = (angle: number) => {
    const [dx, dy] = vector(m, [Math.cos(angle), Math.sin(angle), 0]);
    const t = Math.atan2((-y * dx + x * dy) / ratio, x * dx + y * dy);
    return t < 0 ? t + turn : t;
  };
  const closed = Math.abs(end - start) === turn;
  return {
    type: 'ELLIPSE',
    centre,
    major: [radius * major * x, radius * major * y],
    ratio,
    start: closed ? 0 : parameter(determinant < 0 ? end : start),
    end: closed ? turn : parameter(determinant < 0 ? start : end),
  };
}

export function readEllipse(tags: readonly DxfTag[], factor: number): Ellipse {
  const p = {
    type: 'ELLIPSE',
    centre: [dxfNumber(tags, 10) * factor, dxfNumber(tags, 20) * factor],
    major: [dxfNumber(tags, 11) * factor, dxfNumber(tags, 21) * factor],
    ratio: dxfNumber(tags, 40),
    start: dxfNumber(tags, 41, 0),
    end: dxfNumber(tags, 42, turn),
  } as const;
  if (
    !(p.ratio > 0 && p.ratio <= 1) ||
    !Math.hypot(...p.major) ||
    p.start < 0 ||
    p.start > turn ||
    p.end < 0 ||
    p.end > turn ||
    !ellipseSweep(p)
  )
    throw new Error('Invalid DXF ellipse axes or parameter range.');
  for (const point of [p.centre, p.major]) point.forEach(scaledCoordinate);
  return p;
}

export function ellipsePoint(p: Ellipse, t: number): readonly [number, number] {
  const [x, y] = p.major;
  return [
    p.centre[0] + x * Math.cos(t) - y * p.ratio * Math.sin(t),
    p.centre[1] + y * Math.cos(t) + x * p.ratio * Math.sin(t),
  ];
}

export function ellipseBounds(p: Ellipse) {
  const sweep = ellipseSweep(p);
  const x = Math.atan2(-p.major[1] * p.ratio, p.major[0]);
  const y = Math.atan2(p.major[0] * p.ratio, p.major[1]);
  const angles = [x, y, x + Math.PI, y + Math.PI].filter((t) => offset(t - p.start) <= sweep);
  const samples = [p.start, p.start + sweep, ...angles].map((t) => ellipsePoint(p, t));
  return {
    min: { x: Math.min(...samples.map(([px]) => px)), y: Math.min(...samples.map(([, py]) => py)) },
    max: { x: Math.max(...samples.map(([px]) => px)), y: Math.max(...samples.map(([, py]) => py)) },
  };
}

export function approximateEllipse(p: Ellipse): Vertex[] {
  const sweep = ellipseSweep(p);
  // The maximum norm of the second derivative is the semi-major radius. Linear interpolation
  // on a parameter interval h therefore stays within radius * h² / 8 of the curve.
  const step = Math.sqrt((8 * DXF_CURVE_TOLERANCE_MM) / Math.hypot(...p.major));
  const segments = Math.max(ellipseClosed(p) ? 3 : 1, Math.ceil(sweep / step));
  if (segments > 10000) throw new Error('DXF ellipse approximation exceeds 10000 edges.');
  return Array.from({ length: segments + (ellipseClosed(p) ? 0 : 1) }, (_, i) => {
    const [x, y] = ellipsePoint(p, p.start + (sweep * i) / segments);
    return [x, y, 0];
  });
}
