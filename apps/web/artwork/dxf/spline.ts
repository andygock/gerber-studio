import type { DxfPrimitive } from '@gerber-studio/exporter-dxf';
import { scaledCoordinate, type Vertex } from '@gerber-studio/geometry';
import type { DxfTag } from '../dxf';
import { type Affine, boardPoint, identity, point } from './coordinates';
import { DXF_CURVE_TOLERANCE_MM } from './ellipse';
import { dxfNumber } from './tags';

type Spline = Extract<DxfPrimitive, { type: 'SPLINE' }>;
type Homogeneous = readonly [number, number, number];

export function readSpline(tags: readonly DxfTag[], factor: number, m: Affine = identity): Spline {
  const flags = dxfNumber(tags, 70, 0);
  const degree = dxfNumber(tags, 71);
  const knots: number[] = [];
  const weights: number[] = [];
  const control: (readonly [number, number])[] = [];
  for (let i = 0; i < tags.length; i++) {
    const tag = tags[i];
    if (!tag) continue;
    const [code] = tag;
    if (code === 40) knots.push(dxfNumber([tag], code));
    if (code === 41) weights.push(dxfNumber([tag], code));
    if (code !== 10) continue;
    let end = i + 1;
    while (tags[end]?.[0] === 20 || tags[end]?.[0] === 30) end++;
    const fields = tags.slice(i, end);
    const [x, y] = boardPoint(
      point(m, [dxfNumber(fields, 10), dxfNumber(fields, 20), dxfNumber(fields, 30, 0)]),
    );
    scaledCoordinate(x * factor);
    scaledCoordinate(y * factor);
    control.push([x * factor, y * factor]);
  }
  if (
    !Number.isInteger(flags) ||
    flags < 0 ||
    flags > 31 ||
    !Number.isInteger(degree) ||
    degree < 1 ||
    degree > 16 ||
    control.length <= degree ||
    control.length > 10000 ||
    control.length !== dxfNumber(tags, 73) ||
    knots.length !== dxfNumber(tags, 72) ||
    knots.length !== control.length + degree + 1 ||
    knots.some((value, i) => i > 0 && value < (knots[i - 1] as number)) ||
    !((knots[degree] as number) < (knots[control.length] as number)) ||
    (weights.length > 0 && (weights.length !== control.length || weights.some((w) => w <= 0)))
  )
    throw new Error('DXF spline requires valid knots, planar control points and positive weights.');
  return {
    type: 'SPLINE',
    degree,
    knots,
    control,
    weights,
    closed: !!(flags & 1),
    periodic: !!(flags & 2),
  };
}

function derivatives(
  control: readonly Homogeneous[],
  knots: readonly number[],
  p: number,
  offset: number,
): Homogeneous[] {
  return control.slice(1).map((q, i) => {
    const r = control[i] as Homogeneous;
    const delta = (knots[i + p + 1 + offset] as number) - (knots[i + 1 + offset] as number);
    const scale = delta && p / delta;
    return [(q[0] - r[0]) * scale, (q[1] - r[1]) * scale, (q[2] - r[2]) * scale];
  });
}

export function approximateSpline(spline: Spline): Vertex[] {
  const { control, degree, knots, weights, closed } = spline;
  const origin = control[0];
  if (!origin) throw new Error('Missing DXF spline control points.');
  const maxWeight = weights.length ? Math.max(...weights) : 1;
  const homogeneous = control.map(([x, y], i): Homogeneous => {
    const weight = (weights[i] ?? 1) / maxWeight;
    if (!(weight > 0)) throw new Error('DXF spline weights exceed the supported dynamic range.');
    return [(x - origin[0]) * weight, (y - origin[1]) * weight, weight];
  });
  const first = derivatives(homogeneous, knots, degree, 0);
  const second = degree > 1 ? derivatives(first, knots, degree - 1, 1) : [];
  const vertices: Vertex[] = [];
  for (let span = degree; span < control.length; span++) {
    const start = knots[span] as number,
      end = knots[span + 1] as number;
    if (start === end) continue;
    const i = span - degree;
    const local = homogeneous.slice(i, span + 1);
    const d1 = first.slice(i, span);
    const d2 = second.slice(i, span - 1);
    const w = Math.min(...local.map((p) => p[2]));
    const radius = Math.max(
      ...control.slice(i, span + 1).map(([x, y]) => Math.hypot(x - origin[0], y - origin[1])),
    );
    const maxXY = (points: readonly Homogeneous[]) =>
      Math.max(0, ...points.map(([x, y]) => Math.hypot(x, y)));
    const maxW = (points: readonly Homogeneous[]) =>
      Math.max(0, ...points.map((p) => Math.abs(p[2])));
    // Positive weights keep the rational curve in the local control hull. Bound its derivatives
    // from X = w*C and the convex hulls of each homogeneous derivative on this knot span.
    const speed = (maxXY(d1) + maxW(d1) * radius) / w;
    const acceleration = (maxXY(d2) + maxW(d2) * radius + 2 * maxW(d1) * speed) / w;
    const steps = Math.max(
      1,
      Math.ceil((end - start) * Math.sqrt(acceleration / (8 * DXF_CURVE_TOLERANCE_MM))),
    );
    if (!Number.isFinite(steps) || steps + vertices.length >= 10000)
      throw new Error('DXF spline approximation exceeds 10000 edges.');
    for (let j = 0; j <= steps; j++) {
      const t = j === steps ? end : start + ((end - start) * j) / steps;
      const values = [...local];
      // A fixed span evaluates one-sided limits at repeated knots without joining discontinuities.
      for (let level = 1; level <= degree; level++)
        for (let k = degree; k >= level; k--) {
          const index = i + k;
          const lo = knots[index] as number;
          const hi = knots[index + degree - level + 1] as number;
          const a = hi === lo ? 0 : (t - lo) / (hi - lo);
          const p = values[k - 1] as Homogeneous,
            q = values[k] as Homogeneous;
          values[k] = [
            (1 - a) * p[0] + a * q[0],
            (1 - a) * p[1] + a * q[1],
            (1 - a) * p[2] + a * q[2],
          ];
        }
      const [x, y, divisor] = values[degree] as Homogeneous;
      const vertex: Vertex = [origin[0] + x / divisor, origin[1] + y / divisor, 0];
      const previous = vertices.at(-1);
      if (
        previous &&
        j === 0 &&
        Math.hypot(previous[0] - vertex[0], previous[1] - vertex[1]) > 1e-9
      )
        throw new Error('Discontinuous DXF spline cannot be converted to manufacturing geometry.');
      if (!previous || previous[0] !== vertex[0] || previous[1] !== vertex[1]) {
        if (j > 0 || !previous) vertices.push(vertex);
      }
    }
  }
  if (closed) {
    const a = vertices[0],
      b = vertices.at(-1);
    if (!a || !b || Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-9)
      throw new Error('Closed DXF spline endpoints do not meet.');
    vertices.pop();
  }
  if (vertices.length < (closed ? 3 : 2)) throw new Error('Degenerate DXF spline.');
  return vertices;
}
