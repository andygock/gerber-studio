import {
  type BoundaryEdge,
  boundaryEdges,
  type Contour,
  contourBounds,
  contourContains,
  distanceToEdge,
  edgeLength,
  edgePoint,
  GEOMETRY_GRID_MM,
  type GeometryDocument,
  type Shape,
  unionBounds,
  type Vertex,
} from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';
import { closestEdges } from '../viewer/clearance';
import { nearestPoint, onArc } from '../viewer/measurements';
import type { Layer } from './order';
import { continuousProfileEdges } from './profile-boundaries';
import { originalBoardProfile } from './registration';

type Disk = Extract<Contour, { kind: 'circle' }>;
type Charge = (work: number) => void;

export function signedBoundaryDistance(
  point: PointMm,
  edges: readonly BoundaryEdge[],
  contains: () => boolean,
  charge: Charge,
) {
  charge(2 * edges.length + 1);
  let distance = Infinity;
  for (const edge of edges) distance = Math.min(distance, distanceToEdge(point, edge));
  return contains() ? distance : -distance;
}

function radialPoint(circle: Disk, angle: number, offset = 0): PointMm {
  return {
    x: circle.centre.x + (circle.radius + offset) * Math.cos(angle),
    y: circle.centre.y + (circle.radius + offset) * Math.sin(angle),
  };
}

type Contact = 'yes' | 'no' | 'uncertain';
type RimInterval = readonly [number, number];

function searchRim(
  circle: Disk,
  sample: (angle: number, travel: number) => Contact,
  margin: number,
  interval: RimInterval,
): Contact {
  const arcs: RimInterval[] = [interval];
  let uncertain = false;
  for (let arc = arcs.pop(); arc; arc = arcs.pop()) {
    const [start, end] = arc;
    const middle = (start + end) / 2;
    // Signed distance is 1-Lipschitz. The half-arc length bounds every
    // displacement from its midpoint, including across a curved profile.
    const travel = (circle.radius * (end - start)) / 2;
    const result = sample(middle, travel);
    if (result === 'yes') return result;
    if (result === 'no') continue;
    if (travel <= margin / 4) uncertain = true;
    else arcs.push([middle, end], [start, middle]);
  }
  return uncertain ? 'uncertain' : 'no';
}

export function castellatedContact(
  circle: Disk,
  interval: RimInterval,
  stockDistance: (point: PointMm) => number,
  islandDistance: (point: PointMm) => number,
  margin: number,
): Contact {
  const offset = 2 * margin;
  return searchRim(
    circle,
    (angle, travel) => {
      const rim = radialPoint(circle, angle);
      const stock = stockDistance(rim);
      if (stock < -margin - travel || islandDistance(rim) < -margin - travel) return 'no';
      // The stock witness proves copper all the way from the wall to the
      // outward probe. The probe identifies the island surviving the bore.
      return stock > offset + margin && islandDistance(radialPoint(circle, angle, offset)) > margin
        ? 'yes'
        : 'uncertain';
    },
    margin,
    interval,
  );
}

function transverseJunction(
  circle: Disk,
  incoming: BoundaryEdge,
  outgoing: BoundaryEdge,
  margin: number,
): boolean {
  const { end: vertex } = incoming;
  const dx = vertex.x - circle.centre.x;
  const dy = vertex.y - circle.centre.y;
  const radius = Math.hypot(dx, dy);
  if (Math.abs(radius - circle.radius) > 4 * GEOMETRY_GRID_MM || !radius) return false;
  const reach = 8 * margin;
  if (reach >= radius / 4) return false;
  function direction(edge: BoundaryEdge, incoming: boolean): number {
    const length = edgeLength(edge);
    if (length < 2 * reach) return 0;
    const arc = edge.arc;
    const ux = arc
      ? ((arc.centre.y - vertex.y) * Math.sign(arc.sweep)) / arc.radius
      : (edge.end.x - edge.start.x) / length;
    const uy = arc
      ? ((vertex.x - arc.centre.x) * Math.sign(arc.sweep)) / arc.radius
      : (edge.end.y - edge.start.y) / length;
    const derivative = (dx * ux + dy * uy) / radius;
    // The radial direction and the edge tangent can each turn along the
    // witness interval. Reserve additional slope for the endpoint margin.
    const turning = reach / (radius - reach) + (arc ? reach / arc.radius : 0);
    if (Math.abs(derivative) <= turning + (2 * margin) / reach) return 0;
    const probe = edgePoint(edge, incoming ? 1 - reach / length : reach / length);
    const clearance =
      Math.hypot(probe.x - circle.centre.x, probe.y - circle.centre.y) - circle.radius;
    return clearance * Math.sign(derivative) * (incoming ? -1 : 1) > 2 * margin
      ? Math.sign(derivative)
      : 0;
  }
  const before = direction(incoming, true);
  return before !== 0 && before === direction(outgoing, false);
}

function nearJunction(edge: BoundaryEdge, point: PointMm, end: boolean, margin: number): boolean {
  const vertex = end ? edge.end : edge.start;
  if (Math.hypot(point.x - vertex.x, point.y - vertex.y) > margin) return false;
  if (!edge.arc) return true;
  const { centre, startAngle, sweep, radius } = edge.arc;
  const angle = Math.atan2(point.y - centre.y, point.x - centre.x);
  const travel = (end ? startAngle + sweep - angle : angle - startAngle) * Math.sign(sweep);
  const tau = 2 * Math.PI;
  const forward = ((travel % tau) + tau) % tau;
  // On a long arc a distant crossing can return near the joint in world
  // coordinates. Suppress only roots on the incident part of the arc.
  return forward * radius <= margin || (tau - forward) * radius <= 4 * GEOMETRY_GRID_MM;
}

function profileCrossings(
  circle: Disk,
  loops: readonly (readonly BoundaryEdge[])[],
  margin: number,
  charge: Charge,
): number[] {
  const rim = boundaryEdges(circle)[0] as BoundaryEdge;
  const angles: number[] = [];
  const tau = 2 * Math.PI;
  const angleAt = ({ x, y }: PointMm) =>
    (Math.atan2(y - circle.centre.y, x - circle.centre.x) + tau) % tau;
  const junctions = new Set<BoundaryEdge>();
  for (const loop of loops) {
    for (const [index, edge] of loop.entries()) {
      charge(1);
      const next = loop[(index + 1) % loop.length];
      if (next && edge !== next && transverseJunction(circle, edge, next, margin)) {
        junctions.add(edge);
        angles.push(angleAt(edge.end));
      }
    }
  }
  for (const loop of loops)
    for (const [index, edge] of loop.entries()) {
      charge(1);
      if (closestEdges(rim, edge).distance > margin) continue;
      let crossings: PointMm[];
      if (edge.arc) {
        const { centre, radius } = edge.arc;
        const dx = centre.x - circle.centre.x;
        const dy = centre.y - circle.centre.y;
        const d = Math.hypot(dx, dy);
        if (
          d <= margin ||
          Math.min(circle.radius + radius - d, d - Math.abs(circle.radius - radius)) <= margin
        )
          throw new Error('a castellated rim has uncertain tangency to a profile arc.');
        const along = (circle.radius ** 2 - radius ** 2 + d ** 2) / (2 * d);
        const height = Math.sqrt(Math.max(0, circle.radius ** 2 - along ** 2));
        crossings = [-height, height]
          .map((h) => ({
            x: circle.centre.x + (along * dx - h * dy) / d,
            y: circle.centre.y + (along * dy + h * dx) / d,
          }))
          .filter((point) => onArc(edge, point));
      } else {
        const dx = edge.end.x - edge.start.x;
        const dy = edge.end.y - edge.start.y;
        const length = Math.hypot(dx, dy);
        if (!length) throw new Error('a castellated rim meets a degenerate profile edge.');
        const ux = dx / length;
        const uy = dy / length;
        const x = circle.centre.x - edge.start.x;
        const y = circle.centre.y - edge.start.y;
        const projection = x * ux + y * uy;
        const normal = x * uy - y * ux;
        if (circle.radius - Math.abs(normal) <= margin)
          throw new Error('a castellated rim has uncertain tangency to a profile line.');
        const offset = Math.sqrt(circle.radius ** 2 - normal ** 2);
        crossings = [projection - offset, projection + offset]
          .filter((at) => at >= 0 && at <= length)
          .map((at) => ({ x: edge.start.x + at * ux, y: edge.start.y + at * uy }));
      }
      const previous = loop[(index + loop.length - 1) % loop.length];
      const atStart = !!previous && junctions.has(previous);
      const atEnd = junctions.has(edge);
      if (
        (!crossings.length && !atStart && !atEnd) ||
        ((!edge.arc || Math.abs(edge.arc.sweep) < tau) &&
          [edge.start, edge.end].some(
            (point, end) =>
              !(end ? atEnd : atStart) &&
              Math.abs(
                Math.hypot(point.x - circle.centre.x, point.y - circle.centre.y) - circle.radius,
              ) <= margin,
          ))
      )
        throw new Error('a castellated rim has uncertain contact near a profile segment end.');
      for (const point of crossings)
        if (
          !(atStart && nearJunction(edge, point, false, margin)) &&
          !(atEnd && nearJunction(edge, point, true, margin))
        )
          angles.push(angleAt(point));
    }
  return angles.sort((a, b) => a - b);
}

export function castellatedBoard(layers: readonly Layer[], margin: number, charge: Charge) {
  const declared = layers.flatMap((layer) =>
    (layer.geometry?.sourceOperations ?? [])
      .filter(
        ({ metadata }) => metadata.apertureAttributes['.AperFunction']?.[0] === 'CastellatedDrill',
      )
      .map((operand) => ({ layer, operand })),
  );
  if (!declared.length) return;
  const profiles = layers.filter((layer) => layer.attributes['.FileFunction']?.[0] === 'Profile');
  const profile = profiles.length === 1 ? profiles[0] : undefined;
  const board = profile && originalBoardProfile(profile, charge);
  const contours = board?.contours;
  if (!board || !contours?.length || board.rounded)
    throw new Error('castellations need a unique, original and unambiguous board profile.');
  const boardBounds = unionBounds(contours.map(contourBounds));
  if (!boardBounds) throw new Error('castellations need a board profile with material.');
  const loops = contours.map(boundaryEdges);
  const edges = loops.flat();
  charge(edges.length);
  const continuousEdges = loops.map(continuousProfileEdges);
  const profileMargin = margin + board.uncertaintyMm + 4 * GEOMETRY_GRID_MM;
  const bores = new Map<
    Shape,
    { circle: Disk; first: number; last: number; retained: RimInterval[] }
  >();
  for (const {
    layer,
    operand: { shape, metadata, polarity },
  } of declared) {
    const [role, a, b] = layer.attributes['.FileFunction'] ?? [];
    const disk =
      shape.kind === 'circle'
        ? { ...shape, depth: 0 }
        : shape.kind === 'compound' && !shape.approximated && shape.contours.length === 1
          ? shape.contours[0]
          : undefined;
    if (
      role !== 'Plated' ||
      !metadata.flash ||
      polarity !== 'dark' ||
      disk?.kind !== 'circle' ||
      disk.approximated ||
      !(disk.radius > 0)
    )
      throw new Error('a castellated drill needs a solid plated circular flash.');
    const distance = (point: PointMm) =>
      signedBoundaryDistance(
        point,
        edges,
        () =>
          contours.reduce((inside, contour) => inside !== contourContains(contour, point), false),
        charge,
      );
    const cuts = profileCrossings(disk, continuousEdges, profileMargin, charge);
    const retained: RimInterval[] = [];
    for (const [index, start] of cuts.entries()) {
      const end = cuts[index + 1] ?? (cuts[0] ?? start) + 2 * Math.PI;
      const side = distance(radialPoint(disk, (start + end) / 2));
      if (Math.abs(side) <= profileMargin || (end - start) * disk.radius <= 2 * profileMargin)
        throw new Error('a castellated drill has a profile crossing within tolerance.');
      if (side > 0) retained.push([start, end]);
    }
    if (cuts.length < 2 || cuts.length % 2 || retained.length * 2 !== cuts.length)
      throw new Error('a castellated drill has no verifiable rim on both sides of the profile.');
    bores.set(shape, {
      circle: disk,
      first: Math.min(Number(a), Number(b)),
      last: Math.max(Number(a), Number(b)),
      retained,
    });
  }
  return {
    bores,
    uncertaintyMm: board.uncertaintyMm,
    outside(copper: GeometryDocument): Shape | undefined {
      const bounds = unionBounds(copper.boundsMm ? [copper.boundsMm, boardBounds] : [boardBounds]);
      if (!bounds) return;
      const { min, max } = bounds;
      const border: readonly Vertex[] = [
        [min.x - 1, min.y - 1, 0],
        [max.x + 1, min.y - 1, 0],
        [max.x + 1, max.y + 1, 0],
        [min.x - 1, max.y + 1, 0],
      ];
      if (board.drawnOnly)
        return {
          kind: 'region',
          contours: [
            border,
            ...contours.flatMap((contour) => (contour.kind === 'path' ? [contour.vertices] : [])),
          ],
        };
      return {
        kind: 'compound',
        contours: [
          { kind: 'path', vertices: border, depth: 0 },
          ...contours.map((contour) => ({ ...contour, depth: contour.depth + 1 })),
        ],
      };
    },
  };
}

export function machinedPadWitness(
  origin: PointMm,
  centre: PointMm,
  edges: readonly BoundaryEdge[],
  margin: number,
  valid: (point: PointMm) => boolean,
  charge: Charge,
): PointMm | undefined {
  if (valid(origin)) return origin;
  if (valid(centre)) return centre;
  for (const edge of edges) {
    charge(1);
    for (const point of [nearestPoint(origin, edge), edgePoint(edge, 0.5)]) {
      const dx = edge.arc ? point.x - edge.arc.centre.x : edge.end.y - edge.start.y;
      const dy = edge.arc ? point.y - edge.arc.centre.y : edge.start.x - edge.end.x;
      const length = Math.hypot(dx, dy);
      if (!length) continue;
      for (const sign of [1, -1]) {
        const offset = (sign * (2 * margin)) / length;
        const probe = { x: point.x + dx * offset, y: point.y + dy * offset };
        if (valid(probe)) return probe;
      }
    }
  }
}
