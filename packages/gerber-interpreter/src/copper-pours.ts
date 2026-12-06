import {
  type BoundaryEdge,
  boundaryEdges,
  boundsQuery,
  contourBounds,
  GEOMETRY_GRID_MM,
  type GeometryDocument,
  type Shape,
  shapeBounds,
} from '@gerber-studio/geometry';
import type { GerberDiagnostic, SourceSpan } from '@gerber-studio/gerber-parser';

type Stroke = Extract<Shape, { kind: 'capsule' }>;

function overlappingParallelStrokes(previous: Stroke, current: Stroke): boolean {
  if (previous.radius !== current.radius) return false;
  const dx = previous.end.x - previous.start.x;
  const dy = previous.end.y - previous.start.y;
  const length = Math.hypot(dx, dy);
  if (!length) return false;
  const ux = dx / length;
  const uy = dy / length;
  const along = ({ x, y }: Stroke['start']) =>
    (x - previous.start.x) * ux + (y - previous.start.y) * uy;
  const across = ({ x, y }: Stroke['start']) =>
    (y - previous.start.y) * ux - (x - previous.start.x) * uy;
  const offset = across(current.start);
  if (
    Math.abs(offset - across(current.end)) > GEOMETRY_GRID_MM ||
    Math.abs(offset) < GEOMETRY_GRID_MM / 2 ||
    Math.abs(offset) >= 2 * previous.radius
  )
    return false;
  const start = along(current.start);
  const end = along(current.end);
  return Math.max(0, Math.min(start, end)) < Math.min(length, Math.max(start, end));
}

function edgeBounds({ start, end }: BoundaryEdge) {
  return {
    min: { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) },
    max: { x: Math.max(start.x, end.x), y: Math.max(start.y, end.y) },
  };
}

function slicedClearance(geometry: GeometryDocument): SourceSpan | undefined {
  if (!geometry.holes || geometry.approximated || geometry.negativeImage) return;
  const edges: { edge: BoundaryEdge; owner: number; span: SourceSpan }[] = [];
  const clearBounds: ReturnType<typeof shapeBounds>[] = [];
  // This advisory must not compete with the interpreter's geometry work budget.
  let work = 100_000;
  for (const [owner, { metadata, shape, polarity }] of (
    geometry.sourceOperations ?? []
  ).entries()) {
    if (--work < 0) return;
    if (polarity === 'clear') {
      clearBounds.push(shapeBounds(shape));
      continue;
    }
    const [vertices] = shape.kind === 'region' && shape.contours.length === 1 ? shape.contours : [];
    if (!vertices) continue;
    work -= vertices.length;
    if (work < 0) return;
    // An ordinary cut-in returns to a point already visited in the same region.
    if (
      vertices.some((vertex) => vertex[2] !== 0) ||
      new Set(vertices.map(([x, y]) => `${x},${y}`)).size !== vertices.length
    )
      continue;
    for (const edge of boundaryEdges({ kind: 'path', vertices, depth: 0 }))
      edges.push({ edge, owner, span: metadata.span });
  }
  if (!edges.length) return;
  const margin = 2 * GEOMETRY_GRID_MM;
  const candidates = boundsQuery(
    edges.map(({ edge }) => edgeBounds(edge)),
    margin,
  );
  const clears = boundsQuery(clearBounds, margin);
  for (const contour of geometry.contours) {
    if (--work < 0) return;
    if (contour.depth % 2 !== 1 || contour.kind !== 'path') continue;
    work -= contour.vertices.length;
    if (work < 0) return;
    if (contour.vertices.some((vertex) => vertex[2] !== 0)) continue;
    if (clears(contourBounds(contour), clearBounds.length, () => true)) continue;
    // Require coverage along the entire hole perimeter. A nearby edge or
    // a coincident corner alone gives no evidence that the regions built it.
    const owners = new Map<number, SourceSpan>();
    let covered = true;
    for (const rim of boundaryEdges(contour)) {
      const dx = rim.end.x - rim.start.x;
      const dy = rim.end.y - rim.start.y;
      const length = Math.hypot(dx, dy);
      if (!length) continue;
      const ux = dx / length;
      const uy = dy / length;
      const along = ({ x, y }: BoundaryEdge['start']) =>
        (x - rim.start.x) * ux + (y - rim.start.y) * uy;
      const across = ({ x, y }: BoundaryEdge['start']) =>
        (y - rim.start.y) * ux - (x - rim.start.x) * uy;
      const intervals: { low: number; high: number; owner: number; span: SourceSpan }[] = [];
      candidates(edgeBounds(rim), edges.length, (index) => {
        if (--work < 0) return true;
        const entry = edges[index];
        if (
          !entry ||
          Math.abs(across(entry.edge.start)) > margin ||
          Math.abs(across(entry.edge.end)) > margin
        )
          return false;
        const start = along(entry.edge.start);
        const end = along(entry.edge.end);
        const low = Math.max(0, Math.min(start, end));
        const high = Math.min(length, Math.max(start, end));
        if (high - low > margin)
          intervals.push({ low, high, owner: entry.owner, span: entry.span });
        return false;
      });
      if (work < 0) return;
      intervals.sort((a, b) => a.low - b.low || b.high - a.high);
      let reached = 0;
      for (const { low, high, owner, span } of intervals) {
        if (low > reached + margin) break;
        if (high > reached) {
          reached = high;
          owners.set(owner, span);
        }
      }
      if (reached < length - margin) {
        covered = false;
        break;
      }
    }
    if (covered && owners.size > 1) return [...owners.values()].at(-1);
  }
}

export function copperPourDiagnostics(
  geometry: GeometryDocument,
  limit: number,
): GerberDiagnostic[] {
  const findings: GerberDiagnostic[] = [];
  if (limit <= 0) return findings;
  // Parallel strokes can paint a pour, but a hatch or a serpentine may be intentional.
  let previous: Stroke | undefined;
  let run = 0;
  for (const { shape, polarity, metadata } of geometry.sourceOperations ?? []) {
    if (shape.kind !== 'capsule' || polarity !== 'dark' || metadata.flash) {
      previous = undefined;
      continue;
    }
    run = previous && overlappingParallelStrokes(previous, shape) ? run + 1 : 1;
    previous = shape;
    if (run !== 8) continue;
    findings.push({
      severity: 'warning',
      code: 'POSSIBLE_PAINTED_POUR',
      message:
        'Overlapping parallel copper strokes may form a painted pour. Prefer regions with explicit clearances.',
      span: metadata.span,
    });
    break;
  }
  const span = findings.length < limit ? slicedClearance(geometry) : undefined;
  if (span)
    findings.push({
      severity: 'warning',
      code: 'POSSIBLE_SLICED_POUR',
      message:
        'Several copper regions form the boundary of one clearance. Prefer a single pour with an explicit hole.',
      span,
    });
  return findings;
}
