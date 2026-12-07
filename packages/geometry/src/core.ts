import type { BoundsMm, ObjectAttributeSnapshot, PointMm } from '@gerber-studio/shared';
import Clipper from 'clipper-lib';
import { boundsQuery, interactionRoots } from './interactions.js';

// [x mm, y mm, bulge]: outgoing edges use tan(signed arc sweep / 4); zero means a line.
export type Vertex = readonly [number, number, number];
// Resolved closed boundaries: even depth denotes material, odd depth denotes a hole.
export type Contour = (
  | {
      readonly kind: 'circle';
      readonly centre: PointMm;
      readonly radius: number;
      readonly depth: number;
    }
  | { readonly kind: 'path'; readonly vertices: readonly Vertex[]; readonly depth: number }
) & {
  // Local diagnostic evidence. Old documents may only have the conservative layer-wide flag.
  readonly approximated?: true;
};
// Shape distances and coordinates are world millimetres; arcStroke startAngle and sweep are radians, with
// positive sweep counter-clockwise in the Y-up plane.
export type Shape =
  | { readonly kind: 'circle'; readonly centre: PointMm; readonly radius: number }
  | {
      readonly kind: 'rectangle';
      readonly centre: PointMm;
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly kind: 'capsule';
      readonly start: PointMm;
      readonly end: PointMm;
      readonly radius: number;
    }
  | {
      readonly kind: 'arcStroke';
      readonly centre: PointMm;
      readonly startAngle: number;
      readonly sweep: number;
      readonly trackRadius: number;
      readonly radius: number;
    }
  | { readonly kind: 'region'; readonly contours: readonly (readonly Vertex[])[] }
  | {
      readonly kind: 'compound';
      readonly contours: readonly Contour[];
      readonly approximated?: boolean;
    };
// Canonical world-mm artwork shared by preview, selection and export; freeze before session publication.
export interface GeometryDocument {
  /** Source primitives are provenance only; resolved contours are the artwork authority. */
  readonly shapes: readonly Shape[];
  readonly contours: readonly Contour[];
  /** Parent contour indices from the resolved clipping tree; null denotes a root. */
  readonly contourParents?: readonly (number | null)[];
  readonly boundsMm: BoundsMm | null;
  readonly areaMm2: number;
  readonly holes: number;
  readonly components: number;
  readonly toleranceMm: number;
  readonly approximated: boolean;
  // Open zero-width source lines in world mm. These are display guides, outside material bounds and topology.
  readonly previewHairlines?: readonly { readonly start: PointMm; readonly end: PointMm }[];
  /** Closed fabrication profile centrelines, independent of the plotted tool width. */
  readonly gerberProfilePaths?: readonly (readonly Vertex[])[];
  /** Explicit operand-to-command mapping; never infer this from the shapes/objects array indices. */
  readonly sourceOperations?: readonly {
    readonly shape: Shape;
    readonly metadata: ObjectAttributeSnapshot;
    readonly polarity: 'dark' | 'clear';
  }[];
  readonly negativeImage?: boolean;
  // Resolved Gerber flash points in world mm, indexed by material contour. An empty list is authoritative
  // after an edit, even if historical source operations are retained for recipe replay.
  readonly gerberAnchors?: readonly {
    readonly contour: number;
    readonly point: PointMm;
    readonly custom?: true;
    readonly provenance?: Pick<ObjectAttributeSnapshot, 'span' | 'aperture'> & {
      readonly nonFlash: boolean;
    };
    readonly apertureAttributes?: Readonly<Record<string, readonly string[]>>;
    readonly objectAttributes?: Readonly<Record<string, readonly string[]>>;
  }[];
}
export interface Exposure {
  readonly shape: Shape;
  readonly polarity: 'dark' | 'clear';
}
// Standalone defaults; app interpretation passes maxGeometryVertices from gerber.config.ts.
// Pass budgets per call so concurrent imports cannot change one another's policy.
export interface GeometryLimits {
  readonly maxVertices?: number | undefined;
}
export const DEFAULT_MAX_GEOMETRY_VERTICES = 200_000;
export const DEFAULT_TOLERANCE_MM = 0.00025;
// The Boolean grid has 1 nm spacing; validate scaled coordinates before integer clipping.
export const INTEGER_SCALE = 1_000_000;
export const MAX_SCALED_COORDINATE = 2 ** 51 - 1;
const TAU = 2 * Math.PI;

// Round a world-mm coordinate to the 1 nm clipping grid and reject values outside Clipper's safe integer
// range.
export function scaledCoordinate(mm: number): number {
  const result = Math.round(mm * INTEGER_SCALE);
  if (
    !Number.isFinite(mm) ||
    !Number.isSafeInteger(result) ||
    Math.abs(result) > MAX_SCALED_COORDINATE
  )
    throw new Error('Geometry coordinate exceeds the safe clipping range.');
  return result;
}

// Offset resolved material, not source flashes. Positive distance expands openings and contracts their holes.
// Straight edges use mitres (limit 2); general curved boundaries use explicitly budgeted 1 µm sampling.
export function offsetGeometry(document: GeometryDocument, distanceMm: number): GeometryDocument {
  validateContourParents(document);
  if (!Number.isFinite(distanceMm) || Math.abs(distanceMm) > 1000)
    throw new Error('Edge offset must be finite and within 1000 mm.');
  if (!distanceMm) return document;
  // Preserve the exact analytical circle rather than approximating the common isolated round aperture.
  const circle = document.contours.length === 1 ? document.contours[0] : undefined;
  if (circle?.kind === 'circle') {
    const radius = circle.radius + distanceMm;
    return radius <= 0
      ? resolveExposures([])
      : freezeGeometry({
          ...resolveExposures([
            { polarity: 'dark', shape: { kind: 'circle', centre: circle.centre, radius } },
          ]),
          approximated: document.approximated,
          toleranceMm: document.toleranceMm,
        });
  }
  const radii = document.contours.flatMap((c) =>
    c.kind === 'circle'
      ? [c.radius]
      : c.vertices.flatMap((v, i) => {
          const next = c.vertices[(i + 1) % c.vertices.length];
          return v[2] && next ? [bulgeArc(v, next).radius] : [];
        }),
  );
  const minRadius = radii.reduce((r, next) => Math.min(r, next), Infinity);
  const sampleMm = Math.min(0.001, minRadius / 100);
  let count = 0;
  const datum = document.boundsMm?.min ?? { x: 0, y: 0 };
  const paths = document.contours.map((contour) => {
    const points = tessellate(contour, sampleMm, DEFAULT_MAX_GEOMETRY_VERTICES);
    count += points.length;
    if (count > DEFAULT_MAX_GEOMETRY_VERTICES) throw new Error('Offset vertex budget exceeded.');
    // Local coordinates avoid cancellation in the offset engine far from the board origin.
    const path = points.map((p) => ({
      X: scaledCoordinate(p.x - datum.x),
      Y: scaledCoordinate(p.y - datum.y),
    }));
    if (integerArea2(path) > 0 !== (contour.depth % 2 === 0)) path.reverse();
    return path;
  });
  const offset = new Clipper.ClipperOffset(2, sampleMm * INTEGER_SCALE);
  offset.AddPaths(paths, Clipper.JoinType.jtMiter, Clipper.EndType.etClosedPolygon);
  const tree = new Clipper.PolyTree();
  offset.Execute(tree, distanceMm * INTEGER_SCALE);
  const contours: Contour[] = [];
  const visit = (node: Clipper.PolyNode, depth: number) => {
    const path = node.Contour();
    count += path.length;
    if (count > 2 * DEFAULT_MAX_GEOMETRY_VERTICES)
      throw new Error('Offset result vertex budget exceeded.');
    contours.push({
      kind: 'path',
      depth,
      vertices: path.map((p) => {
        const x = datum.x + p.X / INTEGER_SCALE,
          y = datum.y + p.Y / INTEGER_SCALE;
        scaledCoordinate(x);
        scaledCoordinate(y);
        return [x, y, 0];
      }),
    });
    for (const child of node.Childs()) visit(child, depth + 1);
  };
  for (const child of tree.Childs()) visit(child, 0);
  if (!contours.length) return resolveExposures([]);
  // Re-admit through the canonical resolver: its topology validation remains authoritative.
  const curved = document.contours.some(
    (c) => c.kind === 'circle' || c.vertices.some((v) => v[2] !== 0),
  );
  // The offset can redistribute edges between contours of this operand.
  const approximateBoundary = curved || document.contours.some((c) => c.approximated);
  const resolved = resolveExposures([
    {
      polarity: 'dark',
      shape: {
        kind: 'compound',
        contours: approximateBoundary
          ? contours.map((contour) => ({ ...contour, approximated: true as const }))
          : contours,
        approximated: curved || document.approximated,
      },
    },
  ]);
  // A circular chord's parallel mitre amplifies sagitta by offset/radius. Sagitta below radius/100 bounds this error.
  const samplingError = curved
    ? (2 * sampleMm * (1 + Math.abs(distanceMm) / minRadius)) / (1 - sampleMm / minRadius)
    : 0;
  return freezeGeometry({
    ...resolved,
    toleranceMm: Math.max(resolved.toleranceMm, document.toleranceMm + samplingError),
    approximated: resolved.approximated || document.approximated || curved,
  });
}
export function unionBounds(bounds: readonly (BoundsMm | null)[]): BoundsMm | null {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const box of bounds) {
    if (!box) continue;
    minX = Math.min(minX, box.min.x);
    minY = Math.min(minY, box.min.y);
    maxX = Math.max(maxX, box.max.x);
    maxY = Math.max(maxY, box.max.y);
  }
  return minX === Infinity ? null : { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } };
}
/** A bulge is tan(signed sweep/4), measured in the physical Y-up plane. */
export function bulgeArc(a: Vertex, b: Vertex) {
  const bulge = a[2];
  if (!bulge) throw new Error('A line has no arc centre.');
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const centre = {
    x: (a[0] + b[0]) / 2 - (dy * (1 - bulge * bulge)) / (4 * bulge),
    y: (a[1] + b[1]) / 2 + (dx * (1 - bulge * bulge)) / (4 * bulge),
  };
  return {
    centre,
    radius: (Math.hypot(dx, dy) * (1 + bulge * bulge)) / (4 * Math.abs(bulge)),
    startAngle: Math.atan2(a[1] - centre.y, a[0] - centre.x),
    sweep: 4 * Math.atan(bulge),
  };
}
export function reverseVertices(vertices: readonly Vertex[]): Vertex[] {
  return vertices
    .map(
      (v, i) =>
        [v[0], v[1], -(vertices[(i + vertices.length - 1) % vertices.length]?.[2] ?? 0)] as Vertex,
    )
    .reverse();
}
// Return the unsigned physical area of one contour; callers apply depth parity when combining material and
// holes.
export function contourArea(contour: Contour): number {
  if (contour.kind === 'circle') return Math.PI * contour.radius ** 2;
  let area = 0;
  const origin = contour.vertices[0] ?? [0, 0, 0];
  for (const [i, a] of contour.vertices.entries()) {
    const b = contour.vertices[(i + 1) % contour.vertices.length];
    if (!b) continue;
    area += ((a[0] - origin[0]) * (b[1] - origin[1]) - (b[0] - origin[0]) * (a[1] - origin[1])) / 2;
    if (a[2]) {
      const arc = bulgeArc(a, b);
      area += (arc.radius ** 2 * (arc.sweep - Math.sin(arc.sweep))) / 2;
    }
  }
  return Math.abs(area);
}
// Bound arc-chord sagitta by tolerance; generated curves omit a duplicate closing point. Fail at the vertex
// budget.
export function tessellate(
  contour: Contour,
  tolerance = DEFAULT_TOLERANCE_MM,
  maxVertices = DEFAULT_MAX_GEOMETRY_VERTICES,
): PointMm[] {
  if (!(tolerance > 0) || !Number.isFinite(tolerance))
    throw new Error('Invalid tessellation tolerance.');
  if (!Number.isSafeInteger(maxVertices) || maxVertices < 1)
    throw new Error(`Input artwork exceeds the available ${maxVertices} vertex budget.`);
  if (contour.kind === 'path' && contour.vertices.length > maxVertices)
    throw new Error(
      `Input contour has ${contour.vertices.length} vertices and exceeds the available budget of ${maxVertices}.`,
    );
  const points: PointMm[] = [];
  const arcPoints = (
    centre: PointMm,
    radius: number,
    start: number,
    sweep: number,
    exactStart?: Vertex,
  ) => {
    if (!(radius > 0) || !Number.isFinite(radius)) throw new Error('Invalid curve radius.');
    const step = 4 * Math.asin(Math.sqrt(Math.min(tolerance / radius, 1) / 2));
    const required = Math.max(1, Math.ceil(Math.abs(sweep) / step));
    const n = Math.abs(sweep) >= TAU - 1e-12 ? Math.max(4, Math.ceil(required / 4) * 4) : required;
    if (!Number.isFinite(n) || n > maxVertices || points.length + n > maxVertices)
      throw new Error(
        `Curve tessellation requires ${points.length + n} vertices and exceeds the available budget of ${maxVertices}.`,
      );
    for (let i = 0; i < n; i++) {
      const turn = (sweep * i) / n;
      if (exactStart) {
        // Evaluate the chord from the exact endpoint. Adding the radius to a
        // distant centre can move that endpoint or erase a shallow curve.
        const chord = radius * (2 * Math.sin(turn / 2));
        const midAngle = start + turn / 2;
        points.push({
          x: exactStart[0] - chord * Math.sin(midAngle),
          y: exactStart[1] + chord * Math.cos(midAngle),
        });
      } else {
        const angle = start + turn;
        points.push({
          x: centre.x + radius * Math.cos(angle),
          y: centre.y + radius * Math.sin(angle),
        });
      }
    }
  };
  if (contour.kind === 'circle') arcPoints(contour.centre, contour.radius, 0, TAU);
  else
    for (const [i, a] of contour.vertices.entries()) {
      const b = contour.vertices[(i + 1) % contour.vertices.length];
      if (a[2] && b) {
        const arc = bulgeArc(a, b);
        arcPoints(arc.centre, arc.radius, arc.startAngle, arc.sweep, a);
      } else {
        if (points.length >= maxVertices)
          throw new Error(
            `Tessellation needs at least ${points.length + 1} vertices and exceeds the available budget of ${maxVertices}.`,
          );
        points.push({ x: a[0], y: a[1] });
      }
    }
  return points;
}
export function contourBounds(contour: Contour): BoundsMm {
  if (contour.kind === 'circle')
    return {
      min: { x: contour.centre.x - contour.radius, y: contour.centre.y - contour.radius },
      max: { x: contour.centre.x + contour.radius, y: contour.centre.y + contour.radius },
    };
  const points: PointMm[] = contour.vertices.map((v) => ({ x: v[0], y: v[1] }));
  for (const [i, a] of contour.vertices.entries()) {
    const b = contour.vertices[(i + 1) % contour.vertices.length];
    if (!a[2] || !b) continue;
    const arc = bulgeArc(a, b);
    for (let j = 0; j < 4; j++) {
      const angle = (j * Math.PI) / 2;
      const distance =
        (((arc.sweep > 0 ? angle - arc.startAngle : arc.startAngle - angle) % TAU) + TAU) % TAU;
      if (distance <= Math.abs(arc.sweep) + 1e-12)
        points.push({
          x: arc.centre.x + arc.radius * Math.cos(angle),
          y: arc.centre.y + arc.radius * Math.sin(angle),
        });
    }
  }
  return points.reduce(
    (b, p) => ({
      min: { x: Math.min(b.min.x, p.x), y: Math.min(b.min.y, p.y) },
      max: { x: Math.max(b.max.x, p.x), y: Math.max(b.max.y, p.y) },
    }),
    { min: { x: Infinity, y: Infinity }, max: { x: -Infinity, y: -Infinity } },
  );
}
function arcVertices(centre: PointMm, radius: number, start: number, sweep: number): Vertex[] {
  // A near-full bulge would recover a large radius from a tiny endpoint gap.
  // Semicircle-sized chords keep that reconstruction well conditioned.
  if (!(Math.abs(sweep) <= TAU)) throw new Error('Invalid circular stroke sweep.');
  const count = Math.abs(sweep) > Math.PI ? 2 : 1;
  const step = sweep / count;
  return Array.from({ length: count }, (_, index) => {
    const angle = start + index * step;
    return [
      centre.x + radius * Math.cos(angle),
      centre.y + radius * Math.sin(angle),
      Math.tan(step / 4),
    ];
  });
}

/** CCW boundary; bulge 1 preserves exact semicircular ends in DXF. */
export function boundary(
  shape: Exclude<Shape, { kind: 'circle' } | { kind: 'region' } | { kind: 'compound' }>,
): readonly Vertex[] {
  if (shape.kind === 'rectangle') {
    const x = shape.centre.x - shape.width / 2,
      y = shape.centre.y - shape.height / 2;
    return [
      [x, y, 0],
      [x + shape.width, y, 0],
      [x + shape.width, y + shape.height, 0],
      [x, y + shape.height, 0],
    ];
  }
  if (shape.kind === 'arcStroke') {
    const start = shape.sweep > 0 ? shape.startAngle : shape.startAngle + shape.sweep;
    const end = start + Math.abs(shape.sweep),
      outer = shape.trackRadius + shape.radius,
      inner = shape.trackRadius - shape.radius;
    if (
      inner <= 0 ||
      (Math.abs(shape.sweep) > Math.PI &&
        2 * shape.trackRadius * Math.sin((TAU - Math.abs(shape.sweep)) / 2) <= 2 * shape.radius)
    )
      throw new Error('Partial circular stroke with overlapping caps requires a supported sweep.');
    const v = (r: number, a: number, b: number): Vertex => [
      shape.centre.x + r * Math.cos(a),
      shape.centre.y + r * Math.sin(a),
      b,
    ];
    return [
      ...arcVertices(shape.centre, outer, start, Math.abs(shape.sweep)),
      v(outer, end, 1),
      ...arcVertices(shape.centre, inner, end, -Math.abs(shape.sweep)),
      v(inner, start, 1),
    ];
  }
  const length = Math.hypot(shape.end.x - shape.start.x, shape.end.y - shape.start.y);
  if (!length) throw new Error('Zero length capsule must be a circle.');
  const dx = ((shape.end.x - shape.start.x) / length) * shape.radius,
    dy = ((shape.end.y - shape.start.y) / length) * shape.radius;
  return [
    [shape.start.x + dy, shape.start.y - dx, 0],
    [shape.end.x + dy, shape.end.y - dx, 1],
    [shape.end.x - dy, shape.end.y + dx, 0],
    [shape.start.x - dy, shape.start.y + dx, 1],
  ];
}
export function shapeContours(
  shape: Shape,
  maxContours = DEFAULT_MAX_GEOMETRY_VERTICES,
): Contour[] {
  if (shape.kind === 'compound') {
    if (shape.contours.length > maxContours)
      throw new Error(`Input artwork exceeds ${maxContours} contours.`);
    return [...shape.contours];
  }
  if (shape.kind === 'rectangle' && (!(shape.width > 0) || !(shape.height > 0)))
    throw new Error('Invalid aperture dimensions.');
  if (shape.kind !== 'rectangle' && shape.kind !== 'region' && !(shape.radius > 0))
    throw new Error('Invalid aperture radius.');
  if (shape.kind === 'circle') return [{ ...shape, depth: 0 }];
  if (shape.kind === 'region') {
    if (shape.contours.length > maxContours)
      throw new Error(`Input artwork exceeds ${maxContours} contours.`);
    return shape.contours.map((vertices) => ({ kind: 'path', vertices, depth: 0 }));
  }
  if (shape.kind === 'arcStroke' && Math.abs(shape.sweep) === TAU) {
    const outer: Contour = {
      kind: 'circle',
      centre: shape.centre,
      radius: shape.trackRadius + shape.radius,
      depth: 0,
    };
    return shape.trackRadius > shape.radius
      ? [
          outer,
          {
            kind: 'circle',
            centre: shape.centre,
            radius: shape.trackRadius - shape.radius,
            depth: 1,
          },
        ]
      : [outer];
  }
  if (shape.kind === 'arcStroke') {
    const sweep = Math.abs(shape.sweep);
    const gap = (TAU - sweep) / 2;
    const track = shape.trackRadius;
    const beam = shape.radius;
    const halfChord = track * Math.sin(gap);
    if (beam >= track || (sweep > Math.PI && halfChord <= beam)) {
      // The two cap intersections lie on the bisector of the missing arc.
      // Only the farther intersection survives when the beam covers the centre.
      const start = shape.startAngle + Math.min(shape.sweep, 0);
      const end = start + sweep;
      const offset = Math.sqrt((beam - halfChord) * (beam + halfChord));
      const angle = Math.atan2(halfChord, offset);
      const midpoint = track * Math.cos(gap);
      const vertex = (radius: number, theta: number, turn: number): Vertex => [
        shape.centre.x + radius * Math.cos(theta),
        shape.centre.y + radius * Math.sin(theta),
        Math.tan(turn / 4),
      ];
      const loop = (depth: number, radius: number, crossing: number, cap: number): Contour => ({
        kind: 'path',
        depth,
        vertices: [
          ...arcVertices(shape.centre, radius, depth ? end : start, depth ? -sweep : sweep),
          vertex(radius, depth ? start : end, cap),
          vertex(crossing, end + gap, cap),
        ],
      });
      const outer = loop(0, track + beam, midpoint + offset, gap + angle);
      return beam >= track
        ? [outer]
        : [outer, loop(1, track - beam, midpoint - offset, angle - gap)];
    }
  }
  return [{ kind: 'path', vertices: boundary(shape), depth: 0 }];
}
export function shapeBounds(shape: Shape): BoundsMm {
  const b = unionBounds(shapeContours(shape).map(contourBounds));
  if (!b) throw new Error('Empty shape.');
  return b;
}
export function shapeArea(shape: Shape): number {
  return shapeContours(shape).reduce((sum, c) => sum + (c.depth % 2 ? -1 : 1) * contourArea(c), 0);
}
// Inclusive axis-aligned bounds test only; a true result is a broad-phase candidate, not proof that the
// shapes intersect.
export function overlaps(a: Shape, b: Shape): boolean {
  const x = shapeBounds(a),
    y = shapeBounds(b);
  return x.min.x <= y.max.x && x.max.x >= y.min.x && x.min.y <= y.max.y && x.max.y >= y.min.y;
}
function integerArea2(path: Clipper.Path): number {
  const origin = path[0];
  if (!origin) return 0;
  let area = 0,
    magnitude = 0;
  for (const [index, a] of path.entries()) {
    const b = path[(index + 1) % path.length];
    if (!b) continue;
    const left = (a.X - origin.X) * (b.Y - origin.Y),
      right = (b.X - origin.X) * (a.Y - origin.Y);
    area += left - right;
    magnitude += Math.abs(left) + Math.abs(right);
  }
  // Near the degeneracy threshold, cancellation must not change a grid-area decision.
  if (Math.abs(area) > 2 + Number.EPSILON * 8 * (path.length + 1) * magnitude) return area;
  let exact = 0n;
  for (const [index, a] of path.entries()) {
    const b = path[(index + 1) % path.length];
    if (b)
      exact +=
        BigInt(a.X - origin.X) * BigInt(b.Y - origin.Y) -
        BigInt(b.X - origin.X) * BigInt(a.Y - origin.Y);
  }
  return Number(exact);
}
function integerPath(contour: Contour, maxVertices = DEFAULT_MAX_GEOMETRY_VERTICES): Clipper.Path {
  const path = tessellate(contour, DEFAULT_TOLERANCE_MM, maxVertices).map((p) => ({
    X: scaledCoordinate(p.x),
    Y: scaledCoordinate(p.y),
  }));
  const area2 = integerArea2(path);
  if (path.length < 3 || Math.abs(area2) < 2)
    throw new Error('Degenerate contour or artwork below the clipping grid.');
  if (area2 >= 0 !== (contour.depth % 2 === 0)) path.reverse();
  return path;
}
function samePath(a: Clipper.Path, b: Clipper.Path): boolean {
  if (a.length !== b.length || !a.length) return false;
  const offset = b.findIndex((p) => p.X === a[0]?.X && p.Y === a[0]?.Y);
  return (
    offset >= 0 &&
    [1, -1].some((direction) =>
      a.every((p, i) => {
        const q = b[(offset + direction * i + b.length) % b.length];
        return p.X === q?.X && p.Y === q?.Y;
      }),
    )
  );
}
function splitClosedWalk(path: Clipper.Path): Clipper.Paths {
  const loops: Clipper.Paths = [],
    walk: Clipper.Path = [];
  const positions = new Map<string, number>();
  for (const point of [...path, ...(path[0] ? [path[0]] : [])]) {
    const key = `${point.X},${point.Y}`;
    const position = positions.get(key);
    if (position === undefined) {
      positions.set(key, walk.length);
      walk.push(point);
    } else {
      const loop = walk.slice(position);
      if (loop.length >= 3) loops.push(loop);
      for (const removed of walk.slice(position + 1)) positions.delete(`${removed.X},${removed.Y}`);
      walk.length = position + 1;
    }
  }
  return loops;
}
function clip(
  subject: Clipper.Paths,
  operand: Clipper.Paths,
  type: Clipper.ClipType,
  fill = Clipper.PolyFillType.pftNonZero,
): Clipper.PolyTree {
  const engine = new Clipper.Clipper();
  engine.StrictlySimple = true;
  // Integer translation preserves the grid while keeping Clipper's floating area
  // and intersection arithmetic close to the local material instead of the world origin.
  const origin = subject[0]?.[0] ?? operand[0]?.[0] ?? { X: 0, Y: 0 };
  const local = (paths: Clipper.Paths) =>
    paths.map((path) => path.map((point) => ({ X: point.X - origin.X, Y: point.Y - origin.Y })));
  engine.AddPaths(local(subject), Clipper.PolyType.ptSubject, true);
  // Splitting at identical grid vertices preserves EvenOdd fill; two-edge
  // backtracks cancel. This avoids repeatedly splitting the same long closed walk.
  engine.AddPaths(
    local(fill === Clipper.PolyFillType.pftEvenOdd ? operand.flatMap(splitClosedWalk) : operand),
    Clipper.PolyType.ptClip,
    true,
  );
  const tree = new Clipper.PolyTree();
  if (!engine.Execute(type, tree, Clipper.PolyFillType.pftNonZero, fill))
    throw new Error('Polygon clipping failed.');
  const restore = (node: Clipper.PolyNode) => {
    for (const point of node.Contour()) {
      point.X += origin.X;
      point.Y += origin.Y;
    }
    for (const child of node.Childs()) restore(child);
  };
  for (const child of tree.Childs()) restore(child);
  return tree;
}
const deeplyFrozen = new WeakSet<object>();
function immutable<T>(value: T): T {
  if (value && typeof value === 'object' && !deeplyFrozen.has(value)) {
    // Only our completed recursive freezes can be reused; a caller's shallow freeze
    // does not guarantee immutable children, and Worker transfer creates fresh objects.
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
    deeplyFrozen.add(value);
  }
  return value;
}
// Progress is local to the named stage: completed/total may restart when resolution advances to another stage
// or geometry group.
export interface ProcessingProgress {
  readonly stage: string;
  readonly completed: number;
  readonly total: number;
}
export type ProgressReporter = (progress: ProcessingProgress) => void;

interface PreparedShape {
  readonly contours: readonly Contour[];
  readonly paths: Clipper.Paths;
  readonly bounds: BoundsMm;
}

function pathKey(path: Clipper.Path): string {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const { X, Y } of path) {
    minX = Math.min(minX, X);
    minY = Math.min(minY, Y);
    maxX = Math.max(maxX, X);
    maxY = Math.max(maxY, Y);
  }
  return `${path.length}:${minX}:${minY}:${maxX}:${maxY}`;
}

function convexQuadrilateral(points: readonly PointMm[]): boolean {
  if (points.length !== 4) return false;
  let direction = 0;
  for (const [index, a] of points.entries()) {
    const b = points[(index + 1) % 4],
      c = points[(index + 2) % 4];
    if (!b || !c) return false;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (!Number.isFinite(cross) || cross === 0) return false;
    const turn = Math.sign(cross);
    if (direction && direction !== turn) return false;
    direction = turn;
  }
  return true;
}

function batchableRegion(contour: Contour | undefined, path: Clipper.Path | undefined): boolean {
  return (
    contour?.kind === 'path' &&
    !!path &&
    contour.vertices.length === 4 &&
    path.length === 4 &&
    contour.vertices.every((v) => v[2] === 0) &&
    convexQuadrilateral(contour.vertices.map(([x, y]) => ({ x, y }))) &&
    convexQuadrilateral(path.map(({ X, Y }) => ({ x: X, y: Y })))
  );
}

function resolveInteraction(
  exposures: readonly Exposure[],
  prepared: ReadonlyMap<Shape, PreparedShape>,
  onProgress?: ProgressReporter,
  includeShapes = true,
  maxVertices = DEFAULT_MAX_GEOMETRY_VERTICES,
  regionFill = Clipper.PolyFillType.pftEvenOdd,
): GeometryDocument {
  const only = exposures[0],
    single = only ? prepared.get(only.shape) : undefined;
  const polygon = single?.paths[0];
  const convex =
    exposures.length === 1 &&
    only?.polarity === 'dark' &&
    (only?.shape.kind === 'circle' || only?.shape.kind === 'rectangle') &&
    polygon &&
    new Set(polygon.map(({ X, Y }) => `${X},${Y}`)).size === polygon.length &&
    polygon.every((a, index) => {
      const b = polygon[(index + 1) % polygon.length],
        c = polygon[(index + 2) % polygon.length];
      return b && c && (b.X - a.X) * (c.Y - b.Y) !== (b.Y - a.Y) * (c.X - b.X);
    });
  if (
    exposures.length === 1 &&
    only?.polarity === 'dark' &&
    single &&
    (convex || only.shape.kind === 'arcStroke')
  ) {
    // An isolated analytic primitive has no Boolean interaction. Circular
    // strokes already define their outer boundary and any single owned hole.
    onProgress?.({ stage: 'Combining geometry operations', completed: 1, total: 1 });
    onProgress?.({ stage: 'Reconstructing contours', completed: 1, total: 1 });
    return immutable({
      shapes: includeShapes ? (JSON.parse(JSON.stringify([only.shape])) as Shape[]) : [],
      contours: [...single.contours],
      contourParents: single.contours.map(({ depth }) => (depth === 0 ? null : 0)),
      boundsMm: single.bounds,
      areaMm2: single.contours.reduce(
        (sum, contour) => sum + (contour.depth ? -1 : 1) * contourArea(contour),
        0,
      ),
      holes: single.contours.length - 1,
      components: 1,
      toleranceMm: DEFAULT_TOLERANCE_MM,
      approximated: false,
    });
  }
  let paths: Clipper.Paths = [];
  const originals: { contour: Contour; path: Clipper.Path }[] = [];
  const originalsByBounds = new Map<string, typeof originals>();
  let tree = new Clipper.PolyTree();
  let pending: Clipper.Paths = [],
    pendingCount = 0,
    pendingPolarity: Exposure['polarity'] = 'dark',
    completed = 0;
  const apply = (
    operand: Clipper.Paths,
    polarity: Exposure['polarity'],
    fill: Clipper.PolyFillType,
  ) => {
    onProgress?.({ stage: 'Combining geometry operations', completed, total: exposures.length });
    tree = clip(
      paths,
      operand,
      polarity === 'dark' ? Clipper.ClipType.ctUnion : Clipper.ClipType.ctDifference,
      fill,
    );
    paths = Clipper.Clipper.ClosedPathsFromPolyTree(tree);
    const resolvedVertices = paths.reduce((n, p) => n + p.length, 0);
    if (resolvedVertices > maxVertices)
      throw new Error(
        `Resolved artwork has ${resolvedVertices} vertices and exceeds the limit of ${maxVertices}.`,
      );
  };
  const flush = () => {
    if (!pending.length) return;
    apply(pending, pendingPolarity, Clipper.PolyFillType.pftNonZero);
    completed += pendingCount;
    pendingCount = 0;
    pending = [];
  };
  for (const exposure of exposures) {
    onProgress?.({
      stage: 'Combining geometry operations',
      completed,
      total: exposures.length,
    });
    const shape = prepared.get(exposure.shape);
    if (!shape) throw new Error('Missing prepared geometry.');
    const { contours, paths: operand } = shape;
    for (const [i, contour] of contours.entries()) {
      const original = { contour, path: operand[i] ?? [] };
      originals.push(original);
      const key = pathKey(original.path),
        candidates = originalsByBounds.get(key) ?? [];
      candidates.push(original);
      originalsByBounds.set(key, candidates);
    }
    // A strictly convex straight quadrilateral has equivalent EvenOdd/NonZero fill
    // in both source and grid space. Other regions and signed compounds keep their
    // own fill evaluation; positive single contours can share an ordered NonZero union.
    const compatible =
      contours.length === 1 &&
      contours[0]?.depth === 0 &&
      (exposure.shape.kind !== 'region' || batchableRegion(contours[0], operand[0]));
    // For a pair, direct clipping avoids an extra normalisation pass.
    const normalise = !compatible && exposure.shape.kind === 'region' && exposures.length > 2;
    if (
      (!compatible && !normalise) ||
      pendingPolarity !== exposure.polarity ||
      pending.length >= 2048
    )
      flush();
    if (!paths.length && !pending.length && exposure.polarity === 'clear') {
      completed++;
      continue;
    }
    if (compatible || normalise) {
      // Resolve the fill rule within each region. The oriented outer and hole paths then
      // contribute winding 1 inside material and 0 outside, even where regions overlap.
      const batch = normalise
        ? Clipper.Clipper.ClosedPathsFromPolyTree(
            clip([], operand, Clipper.ClipType.ctUnion, regionFill),
          )
        : operand;
      if (!batch.length) {
        completed++;
        continue;
      }
      pendingPolarity = exposure.polarity;
      pendingCount++;
      for (const path of batch) pending.push(path);
    } else {
      apply(
        operand,
        exposure.polarity,
        exposure.shape.kind === 'region' ? regionFill : Clipper.PolyFillType.pftNonZero,
      );
      completed++;
    }
  }
  flush();
  onProgress?.({
    stage: 'Combining geometry operations',
    completed: exposures.length,
    total: exposures.length,
  });
  onProgress?.({ stage: 'Reconstructing contours', completed: 0, total: tree.Total() });
  let approximated = exposures.some((e) => e.shape.kind === 'compound' && e.shape.approximated);
  const curved = (contour: Contour) =>
    contour.kind === 'circle' || contour.vertices.some((v) => v[2] !== 0);
  const curvedOriginal = originals.some(({ contour }) => curved(contour));
  const uncertainOriginal = curvedOriginal || originals.some(({ contour }) => contour.approximated);
  const retained = new Set<Contour>();
  const reconstructed: number[] = [];
  const contours: Contour[] = [];
  const contourParents: (number | null)[] = [];
  const boundaries: { path: Clipper.Path; depth: number; parent: number | null }[] = [];
  const visit = (node: Clipper.PolyNode, depth: number, parent: number | null) => {
    const path = node.Contour();
    const index = contours.length;
    onProgress?.({ stage: 'Reconstructing contours', completed: index, total: tree.Total() });
    contourParents.push(parent);
    boundaries.push({ path, depth, parent });
    const original = originalsByBounds
      .get(pathKey(path))
      ?.find((o) => samePath(path, o.path))?.contour;
    if (original) {
      if (curvedOriginal && curved(original)) retained.add(original);
      if (original.kind === 'circle') contours.push({ ...original, depth });
      else {
        const raw = tessellate(original, DEFAULT_TOLERANCE_MM, maxVertices).map((p) => ({
          X: scaledCoordinate(p.x),
          Y: scaledCoordinate(p.y),
        }));
        const vertices =
          integerArea2(raw) >= 0 === (depth % 2 === 0)
            ? original.vertices
            : reverseVertices(original.vertices);
        contours.push({ ...original, vertices, depth });
      }
    } else {
      approximated ||= curvedOriginal;
      if (uncertainOriginal) reconstructed.push(index);
      contours.push({
        kind: 'path',
        vertices: path.map((p) => [p.X / INTEGER_SCALE, p.Y / INTEGER_SCALE, 0]),
        depth,
      });
    }
    for (const child of node.Childs()) visit(child, depth + 1, index);
  };
  for (const child of tree.Childs()) visit(child, 0, null);
  if (reconstructed.length) {
    // A compound exposure can span a layer. Only nearby sampled or already approximate
    // originals can contribute uncertainty to a reconstructed boundary. Ignore curves
    // that kept their analytical contour intact.
    const uncertainBounds = originals
      .filter(({ contour }) => contour.approximated || (!retained.has(contour) && curved(contour)))
      .map(({ contour }) => contourBounds(contour));
    if (uncertainBounds.length) {
      const queryUncertainty = boundsQuery(uncertainBounds, 2 / INTEGER_SCALE);
      for (const index of reconstructed) {
        const contour = contours[index];
        if (contour && queryUncertainty(contourBounds(contour), Infinity, () => true))
          contours[index] = { ...contour, approximated: true };
      }
    }
  }
  onProgress?.({
    stage: 'Reconstructing contours',
    completed: contours.length,
    total: contours.length,
  });
  const owners = new Map<string, number>();
  const contacts = new Map<string, number[]>();
  for (const [i, { path }] of boundaries.entries())
    for (const p of path) {
      const key = `${p.X},${p.Y}`;
      const owner = owners.get(key);
      if (owner !== undefined) {
        const group = contacts.get(key) ?? [owner];
        group.push(i);
        contacts.set(key, group);
      } else owners.set(key, i);
    }
  for (const [key, indices] of contacts) {
    const outers = indices.filter((i) => (boundaries[i]?.depth ?? 1) % 2 === 0);
    const holes = indices.filter((i) => (boundaries[i]?.depth ?? 0) % 2 === 1);
    const outer = boundaries[outers[0] ?? -1];
    const hole = boundaries[holes[0] ?? -1];
    const siblings =
      outer !== undefined &&
      outers.every(
        (i) => boundaries[i]?.depth === outer.depth && boundaries[i]?.parent === outer.parent,
      );
    // Evaluate the complete vertex group: several holes can meet each other,
    // or their sibling outer parents, without merging loops or changing ownership.
    const siblingHoles =
      outers.length === 0 &&
      hole !== undefined &&
      hole.parent !== null &&
      holes.every(
        (i) => boundaries[i]?.depth === hole.depth && boundaries[i]?.parent === hole.parent,
      );
    const ownedContact =
      siblings &&
      holes.every((i) => {
        const candidate = boundaries[i];
        return (
          candidate !== undefined &&
          outer !== undefined &&
          candidate.depth === outer.depth + 1 &&
          candidate.parent !== null &&
          outers.includes(candidate.parent)
        );
      });
    if (new Set(indices).size !== indices.length || !(siblingHoles || ownedContact)) {
      const [x = 0, y = 0] = key.split(',').map(Number);
      const identities = indices.map((i) => `${i + 1} (depth ${boundaries[i]?.depth})`).join(', ');
      throw new Error(
        `Non-manifold point tangency at (${x / INTEGER_SCALE}, ${y / INTEGER_SCALE}) mm involving resolved contours ${identities} cannot produce safe closed outlines (clipping grid ${1 / INTEGER_SCALE} mm). Supported contacts are same-parent hole contours, sibling outer contours, or holes meeting their sibling outer parents.`,
      );
    }
  }
  return immutable({
    shapes: includeShapes
      ? (JSON.parse(JSON.stringify(exposures.map((e) => e.shape))) as Shape[])
      : [],
    contours,
    contourParents,
    boundsMm: unionBounds(contours.map(contourBounds)),
    areaMm2: contours.reduce((sum, c) => sum + (c.depth % 2 ? -1 : 1) * contourArea(c), 0),
    holes: contours.filter((c) => c.depth % 2 === 1).length,
    components: contours.filter((c) => c.depth % 2 === 0).length,
    toleranceMm: DEFAULT_TOLERANCE_MM,
    approximated,
  });
}
export const DEFAULT_MAX_EXPANDED_EXPOSURES = 10_000;

/** Resolve flat SVG subpaths together, retaining their original signed winding through clipping. */
export function resolveWindingRegion(
  subpaths: readonly (readonly (readonly [number, number])[])[],
  rule: 'evenodd' | 'nonzero',
): GeometryDocument {
  if (subpaths.reduce((count, path) => count + path.length, 0) > DEFAULT_MAX_GEOMETRY_VERTICES)
    throw new Error('Winding region exceeds the geometry vertex limit.');
  const shape: Shape = {
    kind: 'region',
    contours: subpaths.map((path) => path.map(([x, y]) => [x, y, 0])),
  };
  const contours = shapeContours(shape);
  const bounds = unionBounds(contours.map(contourBounds));
  if (!bounds) return resolveExposures([]);
  const paths = subpaths.map((path) =>
    path.map(([x, y]) => ({ X: scaledCoordinate(x), Y: scaledCoordinate(y) })),
  );
  return resolveInteraction(
    [{ shape, polarity: 'dark' }],
    new Map([[shape, { contours, paths, bounds }]]),
    undefined,
    false,
    DEFAULT_MAX_GEOMETRY_VERTICES,
    rule === 'evenodd' ? Clipper.PolyFillType.pftEvenOdd : Clipper.PolyFillType.pftNonZero,
  );
}

/** Partition the complete exposure sequence, including clear operands and later bridges.
 * A clipping-grid margin keeps bounds that can quantise to the same point in one group.
 */
export function resolveExposures(
  exposures: readonly Exposure[],
  maxExposures = DEFAULT_MAX_EXPANDED_EXPOSURES,
  onProgress?: ProgressReporter,
  limits: GeometryLimits = {},
): GeometryDocument {
  const maxVertices = limits.maxVertices ?? DEFAULT_MAX_GEOMETRY_VERTICES;
  if (!Number.isSafeInteger(maxVertices) || maxVertices < 1)
    throw new Error('Geometry vertex limit must be a positive safe integer.');
  if (!Number.isSafeInteger(maxExposures) || maxExposures < 1)
    throw new Error('Exposure limit must be a positive safe integer.');
  if (exposures.length > maxExposures)
    throw new Error(
      `Layer contains ${exposures.length} exposures. At most ${maxExposures} exposures are supported per layer.`,
    );
  let inputVertices = 0;
  const prepared = new Map<Shape, PreparedShape>();
  onProgress?.({ stage: 'Checking geometry operations', completed: 0, total: exposures.length });
  for (const [index, exposure] of exposures.entries()) {
    let shape = prepared.get(exposure.shape);
    if (!shape) {
      const contours = shapeContours(exposure.shape, maxVertices);
      const paths: Clipper.Paths = [];
      for (const contour of contours) {
        const path = integerPath(contour, maxVertices - inputVertices);
        inputVertices += path.length;
        paths.push(path);
      }
      const bounds = unionBounds(contours.map(contourBounds));
      if (!bounds) throw new Error('Empty shape.');
      shape = { contours, paths, bounds };
      prepared.set(exposure.shape, shape);
    } else
      for (const path of shape.paths) {
        inputVertices += path.length;
        if (inputVertices > maxVertices)
          throw new Error(
            `Input artwork has at least ${inputVertices} tessellated vertices and exceeds the limit of ${maxVertices}.`,
          );
      }
    onProgress?.({
      stage: 'Checking geometry operations',
      completed: index + 1,
      total: exposures.length,
    });
  }
  if (exposures.length < 2)
    return resolveInteraction(exposures, prepared, onProgress, true, maxVertices);
  const bounds = exposures.map((exposure) => {
    const shape = prepared.get(exposure.shape);
    if (!shape) throw new Error('Missing prepared geometry.');
    return shape.bounds;
  });
  const margin = 2 / INTEGER_SCALE;
  const roots = interactionRoots(bounds, margin, (completed) =>
    onProgress?.({ stage: 'Checking operation overlaps', completed, total: bounds.length }),
  );
  const groups = new Map<number, Exposure[]>();
  for (const [i, exposure] of exposures.entries()) {
    const key = roots[i] ?? i,
      group = groups.get(key) ?? [];
    group.push(exposure);
    groups.set(key, group);
  }
  if (groups.size === 1)
    return resolveInteraction(exposures, prepared, onProgress, true, maxVertices);
  const resolved: GeometryDocument[] = [];
  let outputVertices = 0;
  onProgress?.({ stage: 'Resolving geometry groups', completed: 0, total: groups.size });
  for (const group of groups.values()) {
    const geometry = resolveInteraction(
      group,
      prepared,
      onProgress && group.length > 1
        ? (progress) =>
            onProgress({
              ...progress,
              stage: `Geometry group ${resolved.length + 1}/${groups.size} · ${progress.stage}`,
            })
        : undefined,
      false,
      maxVertices,
    );
    for (const contour of geometry.contours) {
      outputVertices += tessellate(contour, DEFAULT_TOLERANCE_MM, maxVertices).length;
      if (outputVertices > maxVertices)
        throw new Error(
          `Resolved artwork has at least ${outputVertices} vertices and exceeds the limit of ${maxVertices}.`,
        );
    }
    resolved.push(geometry);
    onProgress?.({
      stage: 'Resolving geometry groups',
      completed: resolved.length,
      total: groups.size,
    });
  }
  const contours = resolved.flatMap((geometry) => geometry.contours);
  const contourParents: (number | null)[] = [];
  let offset = 0;
  for (const geometry of resolved) {
    for (const parent of geometry.contourParents ?? [])
      contourParents.push(parent === null ? null : parent + offset);
    offset += geometry.contours.length;
  }
  return immutable({
    shapes: JSON.parse(JSON.stringify(exposures.map((exposure) => exposure.shape))) as Shape[],
    contours,
    contourParents,
    boundsMm: unionBounds(contours.map(contourBounds)),
    areaMm2: contours.reduce((sum, c) => sum + (c.depth % 2 ? -1 : 1) * contourArea(c), 0),
    holes: contours.filter((c) => c.depth % 2 === 1).length,
    components: contours.filter((c) => c.depth % 2 === 0).length,
    toleranceMm: DEFAULT_TOLERANCE_MM,
    approximated: resolved.some((geometry) => geometry.approximated),
  });
}
export function resolveShapes(shapes: readonly Shape[]): GeometryDocument {
  return resolveExposures(shapes.map((shape) => ({ shape, polarity: 'dark' })));
}
/** Worker transfer creates new mutable objects; freeze the shared authority again on receipt. */
export function freezeGeometry(geometry: GeometryDocument): GeometryDocument {
  return immutable(geometry);
}
// Validate that each non-root contour references an earlier immediate parent whose depth is exactly one less.
export function validateContourParents(document: GeometryDocument): void {
  if (
    document.contourParents &&
    (document.contourParents.length !== document.contours.length ||
      document.contourParents.some((parent, index) =>
        parent === null
          ? document.contours[index]?.depth !== 0
          : !Number.isSafeInteger(parent) ||
            parent < 0 ||
            parent >= index ||
            document.contours[parent]?.depth !== (document.contours[index]?.depth ?? 0) - 1,
      ))
  )
    throw new Error('Invalid resolved contour parent topology.');
}
// Query a world-mm point against resolved material; ownership metadata excludes hole boundaries from their
// parent even when contours share a grid vertex.
export function containsPoint(geometry: GeometryDocument, point: PointMm): boolean {
  validateContourParents(geometry);
  let inside = false;
  const material = new Set<number>();
  for (const [index, contour] of geometry.contours.entries()) {
    const contains =
      contour.kind === 'circle'
        ? Math.hypot(point.x - contour.centre.x, point.y - contour.centre.y) <= contour.radius
        : Clipper.Clipper.PointInPolygon(
            { X: scaledCoordinate(point.x), Y: scaledCoordinate(point.y) },
            integerPath(contour),
          ) !== 0;
    if (!contains) continue;
    if (geometry.contourParents) {
      // Shared hole vertices must exclude their owner, not toggle it back to material.
      if (contour.depth % 2 === 0) material.add(index);
      else {
        const parent = geometry.contourParents[index];
        if (parent !== null && parent !== undefined) material.delete(parent);
      }
    } else inside = !inside;
  }
  return geometry.contourParents ? material.size > 0 : inside;
}
