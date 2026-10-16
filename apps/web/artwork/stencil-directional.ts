import { type GeometryDocument, resolveExposures, type Vertex } from '@gerber-studio/geometry';
import { combineArtwork } from './replacement';

// These explicit presets are defined by STENCIL_MODIFICATIONS_REFERENCE.md, not a universal naming standard.
export type DirectionalShape = 'home' | 'crown' | 'v' | 'u';
export function directionalVertices(
  shape: DirectionalShape,
  w: number,
  h: number,
  d: number,
  n: number,
): readonly Vertex[] {
  const x = w / 2,
    y = h / 2;
  const points =
    shape === 'home'
      ? [
          [-x, -y],
          [x - d, -y],
          [x, -n / 2],
          [x, n / 2],
          [x - d, y],
          [-x, y],
        ]
      : shape === 'crown'
        ? [
            [-x, -y],
            [x, -y],
            [x - d, 0],
            [x, y],
            [-x, y],
          ]
        : shape === 'v'
          ? [
              [-x, -y],
              [x, -y],
              [x, -n / 2],
              [x - d, 0],
              [x, n / 2],
              [x, y],
              [-x, y],
            ]
          : [
              [-x, -y],
              [x, -y],
              [x, -n / 2],
              [x - d, -n / 2],
              [x - d, n / 2],
              [x, n / 2],
              [x, y],
              [-x, y],
            ];
  return points.map((p) => [p[0] as number, p[1] as number, 0]);
}
// Each tangent setback is r*tan(|turn|/2); outgoing bulge encodes the signed circular turn.
// Adjacent setbacks cannot consume an edge. Conservative preset feature limits prevent remote contacts.
function fillets(vertices: readonly Vertex[], r: number): readonly Vertex[] {
  if (!r) return vertices;
  const corners = vertices.map((p, i) => {
    const prev = vertices[(i + vertices.length - 1) % vertices.length] as Vertex,
      next = vertices[(i + 1) % vertices.length] as Vertex;
    const before = Math.hypot(p[0] - prev[0], p[1] - prev[1]),
      after = Math.hypot(next[0] - p[0], next[1] - p[1]);
    const u = [(p[0] - prev[0]) / before, (p[1] - prev[1]) / before] as const,
      v = [(next[0] - p[0]) / after, (next[1] - p[1]) / after] as const;
    const turn = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]),
      t = r * Math.tan(Math.abs(turn) / 2);
    return { p, u, v, turn, t, after };
  });
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i],
      b = corners[(i + 1) % corners.length];
    if (!a || !b || !Number.isFinite(a.t) || a.t + b.t >= a.after - 1e-6)
      throw new Error('Corner radius does not fit adjacent shoulders or notch edges.');
  }
  return corners.flatMap(({ p, u, v, turn, t }): Vertex[] => [
    [p[0] - u[0] * t, p[1] - u[1] * t, Math.tan(turn / 4)],
    [p[0] + v[0] * t, p[1] + v[1] * t, 0],
  ]);
}
export function directionalAperture(
  shape: DirectionalShape,
  w: number,
  h: number,
  d: number,
  n: number,
  r: number,
  gap: number,
): GeometryDocument {
  if (
    ![w, h, d, n, r, gap].every(Number.isFinite) ||
    w <= 0 ||
    h <= 0 ||
    d <= 0 ||
    d >= w ||
    n <= 0 ||
    n >= h ||
    r < 0 ||
    gap < 0 ||
    gap >= w
  )
    throw new Error(
      'Use positive dimensions, depth below width, mouth below height and split gap below width.',
    );
  // A restrictive, explicit radius domain is preferable to hidden notch collapse or topology repair.
  const limit = Math.min(
    w / 4,
    h / 4,
    d / 2,
    (w - d) / 2,
    n / 2,
    ...(shape === 'home' || shape === 'crown' ? [] : [(h - n) / 4]),
  );
  if (r > limit)
    throw new Error(`Corner radius exceeds the conservative feature limit ${limit.toFixed(4)} mm.`);
  let output = resolveExposures([
    {
      polarity: 'dark',
      shape: { kind: 'region', contours: [fillets(directionalVertices(shape, w, h, d, n), r)] },
    },
  ]);
  if (gap) {
    const mask = resolveExposures([
      {
        polarity: 'dark',
        shape: { kind: 'rectangle', centre: { x: 0, y: 0 }, width: gap, height: 2 * h },
      },
    ]);
    output = combineArtwork([
      { geometry: output, polarity: 'dark' },
      { geometry: mask, polarity: 'clear' },
    ]);
    if (output.components !== 2)
      throw new Error(
        'Split gap must produce exactly two non-empty openings; reduce depth/gap or radius.',
      );
  }
  return output;
}
