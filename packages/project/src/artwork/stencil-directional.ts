import { type GeometryDocument, resolveExposures, type Vertex } from '@gerber-studio/geometry';
import { combineArtwork } from './replacement.js';

// These explicit presets are defined by STENCIL_MODIFICATIONS_REFERENCE.md, not a universal naming standard.
export type DirectionalShape = 'home' | 'crown' | 'v' | 'u';
// Keep the original four-arc recipe key so saved projects replay the same profile.
export const radiusInvertedHomePlateShape = 'radius-inverted-home-plate';
export const radiusInvertedHomePlateThreeArcShape = 'radius-inverted-home-plate-3-arcs';

// Dimensions are percentages of the original pad in the facing frame: face along Y, inset along X.
export interface RadiusInvertedParameters {
  readonly firstShoulderPercent: number;
  readonly notchWidthPercent: number;
  readonly secondShoulderPercent: number;
  readonly insetPercent: number;
}

export const defaultRadiusInvertedParameters: RadiusInvertedParameters = {
  firstShoulderPercent: 20,
  notchWidthPercent: 60,
  secondShoulderPercent: 20,
  insetPercent: 33,
};

export function radiusInvertedParameterError(params: RadiusInvertedParameters): string | undefined {
  const face = [
    params?.firstShoulderPercent,
    params?.notchWidthPercent,
    params?.secondShoulderPercent,
  ];
  if (
    !face.every((v) => Number.isFinite(v) && v > 0 && v < 100) ||
    Math.abs(face.reduce((sum, v) => sum + v, 0) - 100) > 1e-8
  )
    return 'Enter positive face proportions that total 100%.';
  if (
    !Number.isFinite(params.insetPercent) ||
    params.insetPercent <= 0 ||
    params.insetPercent >= 100
  )
    return 'Enter a notch inset above 0% and below 100%.';
}

export function isRadiusInvertedHomePlateShape(
  shape: string,
): shape is typeof radiusInvertedHomePlateShape | typeof radiusInvertedHomePlateThreeArcShape {
  return shape === radiusInvertedHomePlateShape || shape === radiusInvertedHomePlateThreeArcShape;
}

export function isDirectionalShape(shape: string): boolean {
  return isRadiusInvertedHomePlateShape(shape) || ['home', 'crown', 'v', 'u'].includes(shape);
}

// Snap pair facing to a principal pad edge. A clipped pad also supplies an inscribed
// rectangle so the profile can keep its analytic arcs without growing into the corners.
export function radiusInvertedPadFrame(input: GeometryDocument, directionDegrees: number) {
  const contour = input.contours[0];
  const message =
    'Radius Inverted Home Plate requires solid rectangular or near-rectangular pads with four straight sides.';
  if (input.contours.length !== 1 || contour?.kind !== 'path') throw new Error(message);
  const corners = contour.vertices;
  const edges = corners.map(([x, y, bulge], i) => {
    const [nextX, nextY] = corners[(i + 1) % corners.length] as Vertex;
    const length = Math.hypot(nextX - x, nextY - y);
    if (!length) throw new Error(message);
    return { dx: nextX - x, dy: nextY - y, length, angle: Math.atan2(nextY - y, nextX - x), bulge };
  });
  const firstEdge = edges[0];
  if (!firstEdge) throw new Error(message);
  const face = (radians: number) => {
    const degrees = (radians * 180) / Math.PI;
    return degrees + 90 * Math.round((directionDegrees - degrees) / 90);
  };
  // Preserve the original facing and coverage behaviour for exact rectangles.
  if (
    !input.approximated &&
    edges.length === 4 &&
    edges.every(
      ({ angle, bulge }, i) =>
        bulge === 0 && Math.abs(Math.cos(angle - (edges[(i + 1) % 4]?.angle ?? angle))) <= 1e-8,
    )
  )
    return { angle: face(firstEdge.angle) };

  // Accept small rounding drift in straight runs. Retain every original chord for
  // the containment calculation, even when several segments establish one side.
  const turnTolerance = 1e-4;
  const continues = (a: (typeof edges)[number], b: (typeof edges)[number]) =>
    a.bulge === 0 &&
    b.bulge === 0 &&
    Math.abs(Math.sin(a.angle - b.angle)) <= turnTolerance &&
    Math.cos(a.angle - b.angle) > 0;
  // Start at a corner so a run spanning the stored start vertex stays together.
  const start = edges.findIndex(
    (edge, i) => !continues(edges[(i + edges.length - 1) % edges.length] as typeof edge, edge),
  );
  if (start < 0) throw new Error(message);
  let longest = { dx: 0, dy: 0, length: 0 };
  let run = longest;
  let firstInRun: (typeof edges)[number] | undefined;
  for (let offset = 0; offset < edges.length; offset++) {
    const edge = edges[(start + offset) % edges.length] as (typeof edges)[number];
    if (edge.bulge !== 0) {
      firstInRun = undefined;
      continue;
    }
    if (!firstInRun || !continues(firstInRun, edge)) {
      firstInRun = edge;
      run = edge;
    } else {
      const dx = run.dx + edge.dx,
        dy = run.dy + edge.dy;
      run = { dx, dy, length: Math.hypot(dx, dy) };
    }
    if (run.length > longest.length) longest = run;
  }
  if (!longest.length || corners.length < 4) throw new Error(message);
  const angle = face(Math.atan2(longest.dy, longest.dx));
  const radians = (angle * Math.PI) / 180;
  const c = Math.cos(radians),
    s = Math.sin(radians);
  const [originX, originY] = corners[0] as Vertex;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const points = corners.map(([x, y]) => {
    const dx = x - originX,
      dy = y - originY;
    const u = c * dx + s * dy,
      v = -s * dx + c * dy;
    minX = Math.min(minX, u);
    minY = Math.min(minY, v);
    maxX = Math.max(maxX, u);
    maxY = Math.max(maxY, v);
    return { x: u, y: v };
  });
  const hx = (maxX - minX) / 2,
    hy = (maxY - minY) / 2;
  const cx = minX + hx,
    cy = minY + hy;
  const tolerance = 1e-6 + turnTolerance * Math.max(hx, hy);
  const twiceArea = points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length] as typeof p;
    return sum + p.x * q.y - p.y * q.x;
  }, 0);
  const winding = Math.sign(twiceArea);
  if (!winding || hx <= tolerance || hy <= tolerance) throw new Error(message);

  let scale = 1;
  const extents = [minX, maxX, minY, maxY];
  const sides = [0, 0, 0, 0];
  // Approximation metadata can describe another opening on the layer. Reserve its
  // reported millimetre tolerance without rejecting this pad solely for that flag.
  const allowance = input.approximated ? input.toleranceMm : 0;
  for (const [i, p] of points.entries()) {
    const q = points[(i + 1) % points.length] as typeof p;
    const r = points[(i + 2) % points.length] as typeof p;
    const dx = q.x - p.x,
      dy = q.y - p.y;
    const edge = edges[i] as (typeof edges)[number];
    // Convex chords lie within outward corner arcs. Inward arcs, reflex corners
    // and long sweeps have no supported near-rectangle fit.
    if (
      winding * (dx * (r.y - q.y) - dy * (r.x - q.x)) < -tolerance * edge.length ||
      winding * edge.bulge < 0 ||
      Math.abs(edge.bulge) > Math.SQRT2 - 1 + 1e-9
    )
      throw new Error(
        'Radius Inverted Home Plate needs a convex pad with outward corner arcs of up to 90 degrees.',
      );
    if (edge.bulge === 0) {
      for (const [side, extent] of extents.entries()) {
        const vertical = side < 2;
        const a = vertical ? p.x : p.y,
          b = vertical ? q.x : q.y;
        if (Math.abs(a - extent) <= tolerance && Math.abs(b - extent) <= tolerance)
          sides[side] = (sides[side] ?? 0) + Math.abs(vertical ? dy : dx);
      }
    }
    // The rectangle's support along this outward normal is |dy|hx + |dx|hy.
    // The tightest half-plane gives the largest centred rectangle of this aspect ratio.
    const margin = winding * (dx * (cy - p.y) - dy * (cx - p.x)) - allowance * edge.length;
    scale = Math.min(scale, margin / (Math.abs(dy) * hx + Math.abs(dx) * hy));
  }
  if (sides.some((length, side) => length < (side < 2 ? hy : hx)))
    throw new Error(
      'Radius Inverted Home Plate could not find four long, perpendicular or parallel pad sides.',
    );
  if (!(scale > 0))
    throw new Error(
      'Radius Inverted Home Plate could not fit inside this pad at the artwork tolerance.',
    );
  return {
    angle,
    fit: {
      width: 2 * hx * scale,
      height: 2 * hy * scale,
      centre: { x: originX + c * cx - s * cy, y: originY + s * cx + c * cy },
    },
  };
}

// Local X is the recess/depth axis and local Y runs across the face bands.
// Circular bulges keep tangent transitions analytic in the shared preview and export geometry.
export function radiusInvertedHomePlate(
  width: number,
  height: number,
  params = defaultRadiusInvertedParameters,
): GeometryDocument {
  const x = width / 2,
    y = height / 2,
    halfMouth = (params.notchWidthPercent / 200) * height,
    first = (params.firstShoulderPercent / 200) * height,
    second = (params.secondShoulderPercent / 200) * height,
    lower = -y + 2 * first,
    upper = y - 2 * second,
    depth = (params.insetPercent / 100) * width,
    firstRadius = Math.min(first, depth / 2),
    secondRadius = Math.min(second, depth / 2),
    // Reserve a straight tangent lead-in at each notch wall. Adjacent opposite arcs can
    // otherwise lose their join when the clipping grid merges collinear sampled points.
    notchRadius = Math.min(halfMouth, 0.75 * (depth - Math.max(firstRadius, secondRadius))),
    quarter = Math.SQRT2 - 1;

  // Use a semicircle when a shoulder fits. Shallow openings retain the same width split
  // with two quarter arcs and a straight face, keeping the notch deeper than the shoulders.
  const lobe = (start: number, end: number, shoulder: number, r: number): Vertex[] =>
    r === shoulder
      ? [[x - r, start, 1]]
      : [
          [x - r, start, quarter],
          [x, start + r, 0],
          [x, end - r, quarter],
        ];
  const notchStart = x - depth + notchRadius;
  const vertices: Vertex[] = [
    [-x, -y, 0],
    ...lobe(-y, lower, first, firstRadius),
    [x - firstRadius, lower, 0],
    [notchStart, lower, -quarter],
  ];
  if (notchRadius < halfMouth) vertices.push([x - depth, lower + notchRadius, 0]);
  vertices.push(
    [x - depth, upper - notchRadius, -quarter],
    [notchStart, upper, 0],
    ...lobe(upper, y, second, secondRadius),
    [x - secondRadius, y, 0],
    [-x, y, 0],
  );
  return resolveExposures([{ polarity: 'dark', shape: { kind: 'region', contours: [vertices] } }]);
}

// The three-arc profile uses a common tangent between each convex shoulder and the concave notch.
// Its half-angle follows from the centre offsets and tangent length (see the independent reference).
export function radiusInvertedHomePlateThreeArcs(
  width: number,
  height: number,
  params = defaultRadiusInvertedParameters,
): GeometryDocument {
  const x = width / 2;
  const y = height / 2;
  const depth = (params.insetPercent / 100) * width;
  const firstRadius = Math.min((params.firstShoulderPercent / 200) * height, depth / 2);
  const secondRadius = Math.min((params.secondShoulderPercent / 200) * height, depth / 2);
  const halfMouth = (params.notchWidthPercent / 200) * height;
  // A positive tangent segment keeps the opposite arcs independently recoverable on the clipping grid.
  const leadFor = (radius: number) =>
    Math.max(depth - radius - halfMouth, Math.min(0.05 * height, 0.1 * depth));
  const firstLead = leadFor(firstRadius);
  const secondLead = leadFor(secondRadius);
  const span = height - firstRadius - secondRadius;
  // The two squared centre distances eliminate the common notch radius. Their vertical
  // components sum to the shoulder-centre span, so the asymmetric centre is determined directly.
  const difference =
    ((firstLead - secondLead) * (firstLead + secondLead) +
      2 * depth * (firstRadius - secondRadius)) /
    span;
  const firstDistance = (span + difference) / 2;
  const secondDistance = (span - difference) / 2;
  const side = (radius: number, lead: number, distance: number, sign: number) => {
    const angle = 2 * Math.atan(depth / (distance + lead));
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const shoulderX = x - radius + radius * cos;
    const shoulderY = sign * (y - radius - radius * sin);
    return {
      angle,
      bulge: Math.tan((Math.PI / 2 + angle) / 4),
      shoulderX,
      shoulderY,
      notchX: shoulderX - lead * sin,
      notchY: shoulderY - sign * lead * cos,
    };
  };
  const first = side(firstRadius, firstLead, firstDistance, -1);
  const second = side(secondRadius, secondLead, secondDistance, 1);
  if (firstDistance <= 0 || secondDistance <= 0 || first.notchY >= second.notchY)
    throw new Error('These face proportions and inset do not fit a single circular notch.');
  const notchBulge = -Math.tan((first.angle + second.angle) / 4);
  const vertices: Vertex[] = [
    [-x, -y, 0],
    [x - firstRadius, -y, first.bulge],
    [first.shoulderX, first.shoulderY, 0],
    [first.notchX, first.notchY, notchBulge],
    [second.notchX, second.notchY, 0],
    [second.shoulderX, second.shoulderY, second.bulge],
    [x - secondRadius, y, 0],
    [-x, y, 0],
  ];
  return resolveExposures([{ polarity: 'dark', shape: { kind: 'region', contours: [vertices] } }]);
}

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
