import {
  type ExactPoint,
  exactNumber,
  exactPointKey,
  orientation,
  sameExact,
  sameExactPoint,
} from './coordinates.js';

interface Segment {
  readonly a: ExactPoint;
  readonly b: ExactPoint;
  readonly index: number;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}
interface Node {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly segments?: readonly Segment[];
  readonly children?: readonly Node[];
}
const intersects = (a: Node, b: Node) =>
  a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;

/** Remove exact zero-winding line identities; callers must check source closure first. */
export function normaliseLinearContour(source: readonly ExactPoint[]): {
  points: readonly ExactPoint[];
  noOps: number;
  retraces: number;
} {
  let points: ExactPoint[] = [];
  let noOps = 0,
    retraces = 0;
  for (const point of source) {
    const last = points.at(-1),
      previous = points.at(-2);
    if (last && sameExactPoint(last, point)) {
      noOps++;
      continue;
    }
    if (previous && sameExactPoint(previous, point)) {
      points.pop();
      retraces++;
      continue;
    }
    points.push(point);
  }
  let peeled = 0;
  while (points.length - 2 * peeled > 3) {
    const second = points[1 + peeled],
      penultimate = points.at(-2 - peeled);
    if (!second || !penultimate || !sameExactPoint(second, penultimate)) break;
    peeled++;
  }
  if (peeled) {
    points = points.slice(peeled, -peeled);
    retraces += peeled;
  }
  return { points, noOps, retraces };
}

/** Validate source line segments before clipping assigns meaning to invalid crossings.
 * Exact decimal predicates preserve closure/cut-ins; a bounds tree keeps large pours bounded.
 */
// Validate a closed source contour before clipping; linear[i] describes the edge points[i]→points[i+1], while
// curved edges are omitted from this line-intersection pass.
export function validateRegionLines(
  points: readonly ExactPoint[],
  linear: readonly boolean[],
): void {
  const segments = points.slice(0, -1).flatMap((a, index): Segment[] => {
    if (!linear[index]) return [];
    const b = points[index + 1];
    if (!b || sameExactPoint(a, b))
      throw new Error('Region contours cannot contain zero-length draws.');
    const ax = exactNumber(a.x),
      ay = exactNumber(a.y),
      bx = exactNumber(b.x),
      by = exactNumber(b.y);
    return [
      {
        a,
        b,
        index,
        minX: Math.min(ax, bx),
        minY: Math.min(ay, by),
        maxX: Math.max(ax, bx),
        maxY: Math.max(ay, by),
      },
    ];
  });
  const directed = new Map<string, Segment>();
  const bridges = new Set<number>(),
    bridgePoints = new Set<string>();
  let bridgeAxis: 'x' | 'y' | null = null;
  for (const segment of segments) {
    const a = exactPointKey(segment.a),
      b = exactPointKey(segment.b),
      key = `${a}>${b}`;
    if (directed.has(key))
      throw new Error('Region contour repeats a segment in the same direction.');
    const reverse = directed.get(`${b}>${a}`);
    if (reverse) {
      const axis = sameExact(segment.a.x, segment.b.x)
        ? 'y'
        : sameExact(segment.a.y, segment.b.y)
          ? 'x'
          : null;
      if (!axis || (bridgeAxis && bridgeAxis !== axis))
        throw new Error('Region cut-ins must share one horizontal or vertical direction.');
      bridgeAxis = axis;
      bridges.add(segment.index);
      bridges.add(reverse.index);
      bridgePoints.add(a);
      bridgePoints.add(b);
    }
    directed.set(key, segment);
  }
  const incident = new Map<string, number>();
  // Count source arc endpoints as well as line endpoints. A full arc
  // contributes twice at its join. Exclude paired cut-in traversals.
  for (let i = 0; i < points.length - 1; i++) {
    if (bridges.has(i)) continue;
    for (const point of [points[i], points[i + 1]]) {
      if (!point) continue;
      const key = exactPointKey(point);
      incident.set(key, (incident.get(key) ?? 0) + 1);
    }
  }
  for (const key of bridgePoints)
    if (incident.get(key) !== 2)
      throw new Error('Region cut-ins must connect complete contour boundaries.');
  if (!linear.every(Boolean) && [...incident.values()].some((n) => n > 2))
    throw new Error('Region contour self-touches without a valid cut-in.');
  // This balanced AABB tree is a broad phase: split on the widest axis until leaves contain at most eight
  // segments.
  const build = (items: Segment[]): Node => {
    const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const item of items) {
      bounds.minX = Math.min(bounds.minX, item.minX);
      bounds.maxX = Math.max(bounds.maxX, item.maxX);
      bounds.minY = Math.min(bounds.minY, item.minY);
      bounds.maxY = Math.max(bounds.maxY, item.maxY);
    }
    if (items.length <= 8) return { ...bounds, segments: items };
    const horizontal = bounds.maxX - bounds.minX >= bounds.maxY - bounds.minY;
    items.sort((a, b) =>
      horizontal ? a.minX + a.maxX - b.minX - b.maxX : a.minY + a.maxY - b.minY - b.maxY,
    );
    const half = Math.floor(items.length / 2);
    return { ...bounds, children: [build(items.slice(0, half)), build(items.slice(half))] };
  };
  const tree = build([...segments]);
  let checked = 0;
  // Floating bounds reject distant candidates cheaply; exact decimal orientation predicates below decide
  // crossing and endpoint topology.
  const onSegment = (point: ExactPoint, segment: Segment) => {
    const x = exactNumber(point.x),
      y = exactNumber(point.y);
    return x >= segment.minX && x <= segment.maxX && y >= segment.minY && y <= segment.maxY;
  };
  for (const a of segments) {
    const visit = (node: Node) => {
      if (!intersects(a, node)) return;
      if (node.children) {
        for (const child of node.children) visit(child);
        return;
      }
      for (const b of node.segments ?? []) {
        if (b.index <= a.index || !intersects(a, b)) continue;
        if (++checked > 2_000_000)
          throw new Error('Region validation exceeds 2000000 segment pairs.');
        if (
          sameExactPoint(a.a, b.b) &&
          sameExactPoint(a.b, b.a) &&
          bridges.has(a.index) &&
          bridges.has(b.index)
        )
          continue;
        const ab = orientation(a.a, a.b, b.a),
          ae = orientation(a.a, a.b, b.b),
          ba = orientation(b.a, b.b, a.a),
          be = orientation(b.a, b.b, a.b);
        if (ab * ae < 0 && ba * be < 0) throw new Error('Region contour has crossing segments.');
        const touches = [
          [b.a, ab, a],
          [b.b, ae, a],
          [a.a, ba, b],
          [a.b, be, b],
        ] as const;
        for (const [point, side, segment] of touches) {
          if (side || !onSegment(point, segment)) continue;
          if (!sameExactPoint(point, segment.a) && !sameExactPoint(point, segment.b))
            throw new Error(
              'Region contour has overlapping segments or a vertex on another segment.',
            );
          const adjacent =
            b.index === a.index + 1 || (a.index === 0 && b.index === points.length - 2);
          if (!adjacent && !bridgePoints.has(exactPointKey(point)))
            throw new Error('Region contour self-touches without a valid cut-in.');
        }
      }
    };
    visit(tree);
  }
}
