import { bulgeArc, contourBounds, type Vertex } from './core.js';
import { boundsQuery } from './interactions.js';

type Arc = ReturnType<typeof bulgeArc>;
type Edge = { start: Vertex; end: Vertex; arc: Arc | null };
const tau = 2 * Math.PI;

// Test strict interiors. Adjacent endpoints and legal cut-in joins may coincide.
function inside(arc: Arc, x: number, y: number, epsilon: number) {
  const angle = Math.atan2(y - arc.centre.y, x - arc.centre.x);
  const travel = ((angle - arc.startAngle) * Math.sign(arc.sweep) + tau) % tau;
  const margin = epsilon / arc.radius;
  return travel > margin && travel < Math.abs(arc.sweep) - margin;
}

// The minimum distance is attained at an endpoint or at a common normal.
// Shared joins and the two traversals of a cut-in are intentional coincidences.
function tooClose(a: Edge, b: Edge, limit: number, separate = false) {
  const ends = (e: Edge) => [e.start, e.end];
  for (const p of ends(a))
    for (const q of ends(b)) if (p[0] === q[0] && p[1] === q[1]) return separate;
  function near(x: number, y: number, e: Edge) {
    if (ends(e).some((p) => Math.hypot(p[0] - x, p[1] - y) < limit)) return true;
    if (e.arc) {
      const arc = e.arc;
      return (
        Math.abs(Math.hypot(x - arc.centre.x, y - arc.centre.y) - arc.radius) < limit &&
        inside(arc, x, y, 0)
      );
    }
    const dx = e.end[0] - e.start[0],
      dy = e.end[1] - e.start[1];
    const u = x - e.start[0],
      v = y - e.start[1];
    const t = (u * dx + v * dy) / (dx * dx + dy * dy);
    return t > 0 && t < 1 && Math.hypot(u - t * dx, v - t * dy) < limit;
  }
  function directed(e: Edge, other: Edge) {
    if (ends(e).some((p) => near(p[0], p[1], other))) return true;
    if (!e.arc) return false;
    const { centre, radius } = e.arc;
    const dx = other.arc ? other.arc.centre.x - centre.x : other.start[1] - other.end[1];
    const dy = other.arc ? other.arc.centre.y - centre.y : other.end[0] - other.start[0];
    const length = Math.hypot(dx, dy);
    if (!length) return false;
    for (const sign of [-1, 1]) {
      const x = centre.x + (sign * radius * dx) / length,
        y = centre.y + (sign * radius * dy) / length;
      if (inside(e.arc, x, y, 0) && near(x, y, other)) return true;
    }
    return false;
  }
  return directed(a, b) || directed(b, a);
}

function crosses(a: Arc, edge: Edge, source: Edge) {
  const { x, y } = a.centre;
  const b = edge.arc;
  const epsilon =
    64 * Number.EPSILON * Math.max(1, Math.abs(x), Math.abs(y), a.radius, b?.radius ?? 0);
  for (const [px, py] of [edge.start, edge.end]) {
    if (Math.abs(Math.hypot(px - x, py - y) - a.radius) <= epsilon && inside(a, px, py, epsilon))
      return true;
  }
  if (!b) {
    const [sx, sy] = edge.start;
    const dx = edge.end[0] - sx,
      dy = edge.end[1] - sy;
    const length = Math.hypot(dx, dy);
    const u = dx / length,
      v = dy / length;
    for (const [px, py] of [source.start, source.end]) {
      const t = (px - sx) * u + (py - sy) * v;
      if (t > epsilon && t < length - epsilon && Math.abs((px - sx) * v - (py - sy) * u) <= epsilon)
        return true;
    }
    const along = (x - sx) * u + (y - sy) * v;
    const distance = Math.abs((x - sx) * v - (y - sy) * u);
    if (distance > a.radius + epsilon) return false;
    const half = Math.sqrt(Math.max(0, (a.radius - distance) * (a.radius + distance)));
    return [along - half, along + half].some(
      (t) => t > epsilon && t < length - epsilon && inside(a, sx + t * u, sy + t * v, epsilon),
    );
  }
  const dx = b.centre.x - x,
    dy = b.centre.y - y;
  const distance = Math.hypot(dx, dy);
  const sum = a.radius + b.radius,
    difference = a.radius - b.radius;
  if (distance <= epsilon && Math.abs(difference) <= epsilon) {
    // Coincident circles overlap only where their angular intervals overlap.
    const overlaps = (outer: Arc, inner: Arc) =>
      [0, 0.5, 1].some((t) => {
        const angle = inner.startAngle + t * inner.sweep;
        return inside(
          outer,
          inner.centre.x + inner.radius * Math.cos(angle),
          inner.centre.y + inner.radius * Math.sin(angle),
          epsilon,
        );
      });
    return overlaps(a, b) || overlaps(b, a);
  }
  if (distance > sum + epsilon || distance < Math.abs(difference) - epsilon || !distance)
    return false;
  // Intersections lie on the common chord perpendicular to the line of centres.
  const along = (distance + (difference * sum) / distance) / 2;
  const half = Math.sqrt(Math.max(0, (a.radius - along) * (a.radius + along)));
  return [half, -half].some((t) => {
    const px = x + (along * dx - t * dy) / distance;
    const py = y + (along * dy + t * dx) / distance;
    return inside(a, px, py, epsilon) && inside(b, px, py, epsilon);
  });
}

/** Requires the repeated closing vertex. Exact line/line checks are separate. */
export function validateRegionCurves(
  vertices: readonly Vertex[],
  robust = false,
  edgeDeviations: readonly number[] = [],
): boolean {
  if (!robust && !vertices.some((v) => v[2])) return false;
  const edges: Edge[] = [];
  for (const [i, start] of vertices.entries()) {
    const end = vertices[i + 1];
    if (end) edges.push({ start, end, arc: start[2] ? bulgeArc(start, end) : null });
  }
  const bounds = edges.map(({ start, end }) =>
    contourBounds({
      kind: 'path',
      depth: 0,
      vertices: [start, [end[0], end[1], 0]],
    }),
  );
  // Broad-phase boxes must admit the same rounding margin as the circle tests.
  const magnitude = edges.reduce(
    (m, { arc }) =>
      arc ? Math.max(m, arc.radius, Math.abs(arc.centre.x), Math.abs(arc.centre.y)) : m,
    1,
  );
  const roundoff =
    64 *
    Number.EPSILON *
    bounds.reduce(
      (m, b) =>
        Math.max(m, Math.abs(b.min.x), Math.abs(b.max.x), Math.abs(b.min.y), Math.abs(b.max.y)),
      magnitude,
    );
  const maxDeviation = edgeDeviations.reduce((max, deviation) => Math.max(max, deviation), 0);
  const checkClearance = robust || maxDeviation > 0;
  const query = boundsQuery(bounds, roundoff + (checkClearance ? 0.001 + 2 * maxDeviation : 0));
  let uncertainClearance = false;
  let pairs = 0;
  for (const [i, edge] of edges.entries()) {
    const arc = edge.arc,
      box = bounds[i];
    if ((!arc && !checkClearance) || !box) continue;
    if (
      query(box, edges.length, (j) => {
        if (++pairs > 2_000_000) throw new Error('Region exceeds curved intersection work limit.');
        const other = edges[j];
        if (checkClearance && other && j < i) {
          const clearance = 0.001 - roundoff;
          if (robust && tooClose(edge, other, clearance))
            throw new Error('Non-coincident contour edges require 1 µm clearance.');
          // An endpoint-preserving fit stays inside the source radial band.
          // A different valid fit can move by up to the band's thickness.
          const allowance = (edgeDeviations[i] ?? 0) + (edgeDeviations[j] ?? 0);
          if (allowance && !uncertainClearance)
            uncertainClearance = tooClose(edge, other, clearance + allowance);
        }
        if (!arc) return false;
        return (
          !!other &&
          (!other.arc || j < i) &&
          (crosses(arc, other, edge) || (!!other.arc && crosses(other.arc, edge, other)))
        );
      })
    )
      throw new Error('Region contour crosses a curved edge.');
  }
  return uncertainClearance;
}

export function profileRings(vertices: readonly Vertex[]): (readonly Vertex[])[] | undefined {
  const points = vertices.map(([x, y]) => `${x},${y}`);
  if (new Set(points).size === points.length) return [vertices];
  const lines = new Map<string, number>();
  const bridges = new Set<number>();
  for (const [index, [, , bulge]] of vertices.entries()) {
    if (bulge) continue;
    const end = (index + 1) % vertices.length;
    const key = `${points[index]}:${points[end]}`;
    const reverse = lines.get(`${points[end]}:${points[index]}`);
    if (lines.has(key)) return;
    lines.set(key, index);
    if (reverse !== undefined) {
      bridges.add(reverse);
      bridges.add(index);
    }
  }
  if (!bridges.size) return [vertices];

  // Both traversals of a cut-in have zero fill. After dropping them, follow
  // the remaining edges by endpoint to retain the exact line and arc loops.
  const outgoing = new Map<string, number>();
  for (const [index, point] of points.entries()) {
    if (bridges.has(index)) continue;
    if (outgoing.has(point)) return;
    outgoing.set(point, index);
  }
  const rings: Vertex[][] = [];
  for (const start of outgoing.keys()) {
    const ring: Vertex[] = [];
    let point = start;
    do {
      const index = outgoing.get(point);
      if (index === undefined) return;
      const vertex = vertices[index];
      const next = points[(index + 1) % vertices.length];
      if (!vertex || next === undefined) return;
      outgoing.delete(point);
      ring.push(vertex);
      point = next;
    } while (point !== start);
    if (ring.length < 2) return;
    rings.push(ring);
  }
  return rings.length ? rings : undefined;
}

// Distinct profile loops cannot share even an endpoint. Work on centrelines
// so zero-width cutouts and non-zero-width profile tools obey the same rule.
export function conflictingProfilePath(paths: readonly (readonly Vertex[])[]): number | undefined {
  const edges: (Edge & { path: number })[] = [];
  for (const [path, vertices] of paths.entries()) {
    const first = vertices[0];
    const last = vertices.at(-1);
    const closed = first && last && first[0] === last[0] && first[1] === last[1];
    const rings = closed ? profileRings(vertices.slice(0, -1)) : [vertices];
    if (!rings) throw new Error('Could not separate profile cut-in boundaries.');
    for (const ring of rings)
      for (const [i, start] of ring.entries()) {
        const end = ring[i + 1] ?? (closed ? ring[0] : undefined);
        if (end) edges.push({ path, start, end, arc: start[2] ? bulgeArc(start, end) : null });
      }
  }
  const bounds = edges.map(({ start, end }) =>
    contourBounds({ kind: 'path', depth: 0, vertices: [start, [end[0], end[1], 0]] }),
  );
  const query = boundsQuery(bounds, 0.001);
  const side = (e: Edge, p: Vertex) =>
    Math.sign(
      (e.end[0] - e.start[0]) * (p[1] - e.start[1]) - (e.end[1] - e.start[1]) * (p[0] - e.start[0]),
    );
  let pairs = 0;
  for (const [i, a] of edges.entries()) {
    const box = bounds[i];
    if (!box) continue;
    if (
      query(box, edges.length, (j) => {
        if (++pairs > 2_000_000) throw new Error('Profile intersection work limit exceeded.');
        const b = edges[j];
        if (!b || j >= i || a.path === b.path) return false;
        const magnitude = Math.max(
          1,
          a.arc?.radius ?? 0,
          b.arc?.radius ?? 0,
          Math.abs(box.min.x),
          Math.abs(box.max.x),
          Math.abs(box.min.y),
          Math.abs(box.max.y),
        );
        if (tooClose(a, b, 0.001 - 64 * Number.EPSILON * magnitude, true)) return true;
        if (a.arc || b.arc)
          return !!((a.arc && crosses(a.arc, b, a)) || (b.arc && crosses(b.arc, a, b)));
        return side(a, b.start) * side(a, b.end) < 0 && side(b, a.start) * side(b, a.end) < 0;
      })
    )
      return a.path;
  }
}
