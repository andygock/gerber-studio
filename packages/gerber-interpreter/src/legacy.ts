import {
  bulgeArc,
  type Contour,
  type Exposure,
  resolveExposures,
  type Shape,
  shapeContours,
  tessellate,
  type Vertex,
} from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';
import { type Aperture, reconstructible, type Transform, transformContours } from './apertures.js';
import { defaultInterpretationLimits, type InterpretationOptions } from './options.js';

export interface ArcMove {
  readonly centre: PointMm;
  readonly radius: number;
  readonly startAngle: number;
  readonly sweep: number;
}
export interface CoordinateScale {
  readonly x: number;
  readonly y: number;
}
export const mapCoordinate = (point: PointMm, scale: CoordinateScale): PointMm => ({
  x: point.x * scale.x,
  y: point.y * scale.y,
});

/** A transformed circular centreline has maximum second derivative r*max(|sx|,|sy|).
 * Keep its chord error <=0.1 µm, separate from the aperture-boundary 0.1 µm budget.
 */
function arcSamples(arc: ArcMove, scale: CoordinateScale, maxSegments: number): PointMm[] {
  const radius = arc.radius * Math.max(Math.abs(scale.x), Math.abs(scale.y));
  const count = Math.max(1, Math.ceil(Math.abs(arc.sweep) / Math.sqrt(0.0008 / radius)));
  if (!Number.isFinite(count) || count > maxSegments)
    throw new RangeError(
      `Legacy curve sampling requires ${count} segments (limit ${maxSegments}).`,
    );
  return Array.from({ length: count + 1 }, (_, i) =>
    mapCoordinate(
      {
        x: arc.centre.x + arc.radius * Math.cos(arc.startAngle + (arc.sweep * i) / count),
        y: arc.centre.y + arc.radius * Math.sin(arc.startAngle + (arc.sweep * i) / count),
      },
      scale,
    ),
  );
}

export function coordinateRegion(
  contours: readonly (readonly Vertex[])[],
  scale: CoordinateScale,
  options: InterpretationOptions = {},
): Shape {
  if (scale.x === 1 && scale.y === 1) return { kind: 'region', contours };
  const similarity = Math.abs(scale.x) === Math.abs(scale.y);
  // Transformed regions honour the same configured region/geometry policy as native regions.
  const limits = { ...defaultInterpretationLimits, ...options };
  const result: Vertex[][] = [];
  for (const contour of contours) {
    const vertices: Vertex[] = [];
    for (const [i, v] of contour.entries()) {
      const point = mapCoordinate({ x: v[0], y: v[1] }, scale),
        next = contour[(i + 1) % contour.length];
      if (!similarity && v[2] && next) {
        const arc = bulgeArc(v, next);
        const samples = arcSamples(arc, scale, limits.maxRegionVertices - vertices.length);
        samples[0] = point;
        for (const p of samples.slice(0, -1)) vertices.push([p.x, p.y, 0]);
      } else
        vertices.push([point.x, point.y, similarity ? v[2] * Math.sign(scale.x * scale.y) : 0]);
      if (vertices.length > limits.maxRegionVertices)
        throw new Error(
          `Transformed region has ${vertices.length} vertices and exceeds the limit of ${limits.maxRegionVertices}.`,
        );
    }
    result.push(vertices);
  }
  if (similarity) return { kind: 'region', contours: result };
  const resolved = resolveExposures(
    [{ shape: { kind: 'region', contours: result }, polarity: 'dark' }],
    options.maxExpandedExposures,
    undefined,
    { maxVertices: limits.maxGeometryVertices },
  );
  return reconstructible(
    {
      kind: 'compound',
      contours: resolved.contours.map((contour) => ({ ...contour, approximated: true })),
      approximated: true,
    },
    (factor) => coordinateRegion(contours, { x: scale.x * factor, y: scale.y * factor }, options),
  );
}

function hull(points: readonly PointMm[]): Vertex[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (a: PointMm, b: PointMm, c: PointMm) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const half = (list: readonly PointMm[]) => {
    const out: PointMm[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const a = out[out.length - 2],
          b = out[out.length - 1];
        if (!a || !b || cross(a, b, p) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())].map((p): Vertex => [p.x, p.y, 0]);
}

// A straight translation of a fixed convex rectangle is the convex hull of its endpoint copies.
function rectangularSweep(corners: readonly Vertex[], start: PointMm, end: PointMm): Shape {
  return {
    kind: 'region',
    contours: [
      hull(
        corners.flatMap(([x, y]) => [
          { x: x + start.x, y: y + start.y },
          { x: x + end.x, y: y + end.y },
        ]),
      ),
    ],
  };
}
function fineBoundary(shape: Shape, maxVertices: number): Shape {
  return {
    kind: 'compound',
    approximated: true,
    contours: shapeContours(shape, maxVertices).map(
      (c): Contour => ({
        kind: 'path',
        depth: c.depth,
        approximated: true,
        vertices: tessellate(c, 0.0001, maxVertices).map((p): Vertex => [p.x, p.y, 0]),
      }),
    ),
  };
}

export function apertureSweep(
  aperture: Aperture,
  transform: Transform,
  start: PointMm,
  end: PointMm,
  arc: ArcMove | null,
  scale: CoordinateScale,
  options: InterpretationOptions = {},
): Shape | null {
  if (aperture.empty) return null;
  const limits = { ...defaultInterpretationLimits, ...options };
  const a = mapCoordinate(start, scale),
    b = mapCoordinate(end, scale);
  const rectangle =
    aperture.simple?.kind === 'rectangle'
      ? transformContours(shapeContours(aperture.simple), transform)[0]
      : undefined;
  const corners = rectangle?.kind === 'path' ? rectangle.vertices : null;
  const radius =
    aperture.strokeRadius === undefined ? undefined : aperture.strokeRadius * transform.scale;
  if (!corners && radius === undefined)
    throw new Error('D01 requires a solid standard circle or legacy rectangle aperture.');
  if (!arc || arc.sweep === 0) {
    if (corners) return rectangularSweep(corners, a, b);
    if (!radius) return null;
    return a.x === b.x && a.y === b.y
      ? { kind: 'circle', centre: b, radius }
      : { kind: 'capsule', start: a, end: b, radius };
  }
  const similarity = Math.abs(scale.x) === Math.abs(scale.y);
  const trackRadius = arc.radius * Math.abs(scale.x);
  // Keep native circles on similarity transforms, including the existing explicit
  // geometry validation for wide or overlapping caps. Non-uniform SF needs sampling.
  if (radius && similarity) {
    const centre = mapCoordinate(arc.centre, scale);
    return {
      kind: 'arcStroke',
      centre,
      trackRadius,
      startAngle: Math.atan2(a.y - centre.y, a.x - centre.x),
      sweep: arc.sweep * Math.sign(scale.x * scale.y),
      radius,
    };
  }
  const samples = arcSamples(
      arc,
      scale,
      Math.min(limits.maxExpandedExposures, Math.floor(limits.maxGeometryVertices / 4)),
    ),
    exposures: Exposure[] = [];
  // Analytic reconstruction may translate an endpoint by a floating-point increment.
  // Consecutive legacy objects must share the source point exactly.
  samples[0] = a;
  samples[samples.length - 1] = b;
  let remainingVertices = limits.maxGeometryVertices;
  for (let i = 1; i < samples.length; i++) {
    if (remainingVertices < 4)
      throw new RangeError(`Legacy sweep exceeds the ${limits.maxGeometryVertices}-vertex limit.`);
    const from = samples[i - 1],
      to = samples[i];
    if (!from || !to) throw new Error('Missing sampled curve endpoint.');
    const shape = corners
      ? rectangularSweep(corners, from, to)
      : fineBoundary(
          { kind: 'capsule', start: from, end: to, radius: radius ?? 0 },
          remainingVertices,
        );
    remainingVertices -= shapeContours(shape).reduce(
      (sum, contour) => sum + (contour.kind === 'path' ? contour.vertices.length : 1),
      0,
    );
    if (remainingVertices < 0)
      throw new RangeError(`Legacy sweep exceeds the ${limits.maxGeometryVertices}-vertex limit.`);
    exposures.push({ shape, polarity: 'dark' });
  }
  const resolved = resolveExposures(exposures, options.maxExpandedExposures, undefined, {
    maxVertices: limits.maxGeometryVertices,
  });
  return reconstructible(
    {
      kind: 'compound',
      contours: resolved.contours.map((contour) => ({ ...contour, approximated: true })),
      approximated: true,
    },
    (factor) => {
      const shape = apertureSweep(
        aperture,
        { ...transform, scale: transform.scale * factor },
        start,
        end,
        arc,
        { x: scale.x * factor, y: scale.y * factor },
        options,
      );
      if (!shape) throw new Error('Scaled sweep lost its material.');
      return shape;
    },
  );
}
