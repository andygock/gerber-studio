import { type DxfPrimitive, dxfLimits } from '@gerber-studio/exporter-dxf';
import {
  boundaryEdges,
  freezeGeometry,
  type GeometryDocument,
  resolveExposures,
  reverseVertices,
  type Shape,
  scaledCoordinate,
  type Vertex,
} from '@gerber-studio/geometry';
import type { DxfEntity, DxfTag } from '../dxf';
import { type Affine, boardPoint, point, scale } from './coordinates';
import { affineEllipse, approximateEllipse, DXF_CURVE_TOLERANCE_MM } from './ellipse';
import { dxfNumber } from './tags';

type Polyline = Extract<DxfPrimitive, { type: 'LWPOLYLINE' }>;

export function hasPolylineWidth({ type, tags }: DxfEntity): boolean {
  return (
    type === 'LWPOLYLINE' &&
    tags.some(([code, value]) => [40, 41, 43].includes(code) && Number(value) !== 0)
  );
}

export function readPolyline(tags: readonly DxfTag[], factor: number): Polyline {
  const flags = dxfNumber(tags, 70, 0);
  const constant = dxfNumber(tags, 43, 0);
  const vertices: Vertex[] = [];
  const widths: [number, number][] = [];
  for (let i = 0; i < tags.length; i++) {
    if (tags[i]?.[0] !== 10) continue;
    let end = i + 1;
    while (end < tags.length && tags[end]?.[0] !== 10) end++;
    const body = tags.slice(i, end);
    const x = dxfNumber(body, 10) * factor;
    const y = dxfNumber(body, 20) * factor;
    scaledCoordinate(x);
    scaledCoordinate(y);
    const start = dxfNumber(body, 40, 0);
    const finish = dxfNumber(body, 41, 0);
    if (Math.min(constant, start, finish) < 0)
      throw new Error('DXF polyline widths must be non-negative.');
    vertices.push([x, y, dxfNumber(body, 42, 0)]);
    widths.push([(constant || start) * factor, (constant || finish) * factor]);
    i = end - 1;
  }
  if (
    ![0, 1, 128, 129].includes(flags) ||
    vertices.length < 2 ||
    vertices.length !== dxfNumber(tags, 90) ||
    vertices.length > dxfLimits.vertices
  )
    throw new Error('Invalid DXF polyline flags or vertex count.');
  return {
    type: 'LWPOLYLINE',
    vertices,
    closed: !!(flags & 1),
    ...(widths.some(([a, b]) => a || b) ? { widths } : {}),
  };
}

type XY = readonly [number, number];
type Side = readonly [XY, XY];
type Strip = readonly [Side, Side];
const endpoint = (x: XY): Vertex => [x[0], x[1], 0];

export function readPlacedPolyline(entity: DxfEntity, factor: number) {
  return placePolyline(readPolyline(entity.tags, factor), entity.polylinePlacement, factor);
}

export function placePolyline(
  p: Polyline,
  m: Affine | undefined,
  factor: number,
): { primitive: Polyline; material?: GeometryDocument; output?: readonly DxfPrimitive[] } {
  if (!m) return { primitive: p, ...(p.widths ? { material: polylineMaterial(p) } : {}) };
  const frame: Affine = [m[0], m[1], m[2], scale(m[3], factor)];
  const determinant = m[0][0] * m[1][1] - m[0][1] * m[1][0];
  const map = ([x, y]: XY): XY => boardPoint(point(frame, [x, y, 0]));
  if (p.widths) {
    // The stretch bound lets the footprint retain the same physical curve tolerance after placement.
    const stretch = Math.hypot(m[0][0], m[0][1], m[1][0], m[1][1]);
    const local = polylineMaterial(p, DXF_CURVE_TOLERANCE_MM / stretch);
    const contours = local.contours.map((contour) => {
      if (contour.kind !== 'path') throw new Error('Expected a polygonal DXF footprint.');
      const vertices = contour.vertices.map(([x, y]) => endpoint(map([x, y])));
      return { ...contour, vertices: determinant < 0 ? reverseVertices(vertices) : vertices };
    });
    const resolved = resolveExposures([
      {
        shape: { kind: 'compound', contours, approximated: local.approximated },
        polarity: 'dark',
      },
    ]);
    const material = freezeGeometry({
      ...resolved,
      toleranceMm: local.toleranceMm * stretch + resolved.toleranceMm,
    });
    // A scalar polyline width cannot describe the affine footprint in DXF. Export its boundaries.
    const output = material.contours.map((contour): Polyline => {
      if (contour.kind !== 'path') throw new Error('Expected a polygonal DXF footprint.');
      return { type: 'LWPOLYLINE', closed: true, vertices: contour.vertices };
    });
    return {
      primitive: {
        type: 'LWPOLYLINE',
        closed: p.closed,
        vertices: p.vertices.map(([x, y]) => endpoint(map([x, y]))),
      },
      material,
      output,
    };
  }
  const output: DxfPrimitive[] = [];
  const vertices: Vertex[] = [];
  const count = p.vertices.length - (p.closed ? 0 : 1);
  for (let i = 0; i < count; i++) {
    const a = p.vertices[i] as Vertex,
      b = p.vertices[(i + 1) % p.vertices.length] as Vertex;
    const start = map([a[0], a[1]]),
      end = map([b[0], b[1]]);
    vertices.push(endpoint(start));
    if (!a[2]) output.push({ type: 'LINE', start, end });
    else {
      const arc = boundaryEdges({ kind: 'path', depth: 0, vertices: [a, [b[0], b[1], 0]] })[0]?.arc;
      if (!arc) throw new Error('Invalid DXF bulge.');
      const { x, y } = arc.centre;
      const from = Math.atan2(a[1] - y, a[0] - x);
      const to = from + arc.sweep;
      const ellipse = affineEllipse(
        frame,
        map([x, y]),
        arc.radius,
        Math.min(from, to),
        Math.max(from, to),
      );
      const points = approximateEllipse(ellipse);
      if (determinant * arc.sweep < 0) points.reverse();
      vertices.push(...points.slice(1, -1));
      output.push(ellipse);
    }
    if (!p.closed && i === count - 1) vertices.push(endpoint(end));
    if (vertices.length > 10000)
      throw new Error('DXF affine polyline exceeds 10000 preview vertices.');
  }
  return { primitive: { type: 'LWPOLYLINE', closed: p.closed, vertices }, output };
}

function intersection(a: Side, b: Side): XY | null {
  const [[x, y], [u, v]] = a;
  const [[k, l], [m, n]] = b;
  const ax = u - x,
    ay = v - y,
    bx = m - k,
    by = n - l;
  const den = ax * by - ay * bx;
  // Direct mitres become unstable for near parallel rails.
  if (Math.abs(den) <= Math.sin(Math.PI / 100) * Math.hypot(ax, ay) * Math.hypot(bx, by))
    return null;
  const t = ((k - x) * by - (l - y) * bx) / den;
  return [x + t * ax, y + t * ay];
}

// DXF widths are the physical footprint of each polyline segment, including its flat caps.
export function polylineMaterial(p: Polyline, curveTolerance = DXF_CURVE_TOLERANCE_MM) {
  const count = p.vertices.length - (p.closed ? 0 : 1);
  const strips: (Strip | null)[] = [];
  const faces: Shape[] = [];
  let approximated = false;
  const face = (leftStart: XY, leftEnd: XY, rightEnd: XY, rightStart: XY) => {
    if (faces.length >= 10000) throw new Error('DXF width conversion exceeds 10000 faces.');
    faces.push({
      kind: 'region',
      contours: [[leftStart, leftEnd, rightEnd, rightStart].map(endpoint)],
    });
  };
  for (let i = 0; i < count; i++) {
    const a = p.vertices[i] as Vertex,
      b = p.vertices[(i + 1) % p.vertices.length] as Vertex;
    const width = p.widths?.[i];
    if (!width || !(width[0] || width[1]))
      throw new Error('DXF polyline mixes positive-width material and zero-width edges.');
    const start = width[0] / 2,
      end = width[1] / 2;
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (!length) throw new Error('DXF zero-length polyline edge.');
    if (!a[2]) {
      const nx = -dy / length,
        ny = dx / length;
      strips.push([
        [
          [a[0] + start * nx, a[1] + start * ny],
          [b[0] + end * nx, b[1] + end * ny],
        ],
        [
          [a[0] - start * nx, a[1] - start * ny],
          [b[0] - end * nx, b[1] - end * ny],
        ],
      ]);
      continue;
    }
    strips.push(null);
    const arc = boundaryEdges({ kind: 'path', vertices: [a, [b[0], b[1], 0]], depth: 0 })[0]?.arc;
    if (!arc || Math.max(start, end) >= arc.radius)
      throw new Error('DXF wide arc reaches or exceeds its centre of curvature.');
    const angle = Math.atan2(a[1] - arc.centre.y, a[0] - arc.centre.x);
    // R(t) is linear for a tapered arc. The radial curve has second derivative bounded by
    // max(R) * sweep² + 2 * |R'| * |sweep|, giving a physical chord-error bound on both rails.
    const acceleration =
      (arc.radius + Math.max(start, end)) * arc.sweep ** 2 +
      2 * Math.abs(end - start) * Math.abs(arc.sweep);
    const steps = Math.max(1, Math.ceil(Math.sqrt(acceleration / (8 * curveTolerance))));
    if (!Number.isFinite(steps) || steps > 10000 - faces.length)
      throw new Error('DXF width conversion exceeds 10000 faces.');
    const rail = (t: number, side: number): XY => {
      const r = arc.radius + side * (start + (end - start) * t);
      return [
        arc.centre.x + r * Math.cos(angle + t * arc.sweep),
        arc.centre.y + r * Math.sin(angle + t * arc.sweep),
      ];
    };
    for (let step = 0; step < steps; step++) {
      const t = step / steps,
        u = (step + 1) / steps;
      face(rail(t, -1), rail(u, -1), rail(u, 1), rail(t, 1));
    }
    approximated = true;
  }
  for (const [i, strip] of strips.entries()) {
    if (!strip) continue;
    const previous = i > 0 || p.closed ? strips[(i + count - 1) % count] : null;
    const next = i + 1 < count || p.closed ? strips[(i + 1) % count] : null;
    const [left, right] = strip;
    face(
      (previous && intersection(previous[0], left)) ?? left[0],
      (next && intersection(next[0], left)) ?? left[1],
      (next && intersection(next[1], right)) ?? right[1],
      (previous && intersection(previous[1], right)) ?? right[0],
    );
  }
  const geometry = resolveExposures(faces.map((shape) => ({ shape, polarity: 'dark' })));
  if (!geometry.boundsMm) throw new Error('DXF width conversion defines no material.');
  return approximated
    ? freezeGeometry({
        ...geometry,
        approximated: true,
        toleranceMm: curveTolerance + geometry.toleranceMm,
      })
    : geometry;
}
