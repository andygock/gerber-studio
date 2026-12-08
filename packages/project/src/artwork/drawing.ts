import {
  freezeGeometry,
  type GeometryDocument,
  resolveExposures,
  type Shape,
  scaledCoordinate,
} from '@gerber-studio/geometry';
import type { DrawingDefinition, DrawingPrimitive, PointMm } from '@gerber-studio/shared';
import { gerberOptions } from '../import/config.js';
import { arrayGeometry, validateArray } from './arrays.js';
import { combineArtwork } from './replacement.js';

// Admission precedes allocation/clipping. Bounds are the configured world-mm envelope, not canvas pixels.
export const drawingLimit = 128;
export const drawingPointLimit = 2048;
// Definitions must remain immutable across Worker structured clones and undo/project snapshots.
export function freezeDrawings(
  definitions: readonly DrawingDefinition[],
): readonly DrawingDefinition[] {
  if (
    definitions.length > drawingLimit ||
    new Set(definitions.map((d) => d.id)).size !== definitions.length
  )
    throw new Error('Invalid drawing operation count or duplicate identity.');
  const copies = structuredClone(definitions);
  validateDrawingGraph(copies);
  let nodes = 0;
  const freeze = (value: unknown, depth = 0): void => {
    if (++nodes > 2_000_000 || depth > 64)
      throw new Error('Drawing definitions exceed structural limits.');
    if (value && typeof value === 'object') {
      Object.values(value).forEach((child) => {
        freeze(child, depth + 1);
      });
      Object.freeze(value);
    }
  };
  for (const definition of copies) {
    validateDrawing(definition);
    freeze(definition);
  }
  return Object.freeze(copies);
}
// Checked indexing keeps malformed persisted definitions from producing partial operands.
function vertex(points: readonly PointMm[], index: number): PointMm {
  const point = points[index];
  if (!point) throw new Error('Missing drawing vertex.');
  return point;
}
export function validateDrawing(definition: DrawingDefinition): void {
  if (
    definition.boolean &&
    (!['union', 'subtract', 'intersect', 'xor'].includes(definition.boolean.operation) ||
      !Array.isArray(definition.boolean.operands) ||
      definition.boolean.operands.length !== 2 ||
      definition.boolean.operands.some((id) => typeof id !== 'string' || !id) ||
      definition.boolean.operands[0] === definition.boolean.operands[1])
  )
    throw new Error('Boolean requires an operation and two distinct operands.');
  if (
    !definition.id ||
    definition.id.length > 128 ||
    typeof definition.enabled !== 'boolean' ||
    !['dark', 'clear'].includes(definition.polarity)
  )
    throw new Error('Invalid drawing identity or polarity.');
  const positive = (value: number) => {
    if (!Number.isFinite(value) || value <= 0 || value > 1_000_000)
      throw new Error('Dimensions must be positive and at most 1000000 mm.');
  };
  const point = (value: PointMm) => {
    if (
      !value ||
      ![value.x, value.y].every(Number.isFinite) ||
      Math.max(Math.abs(value.x), Math.abs(value.y)) > 1_000_000
    )
      throw new Error('Drawing coordinates exceed the world-mm envelope.');
    scaledCoordinate(value.x);
    scaledCoordinate(value.y);
  };
  const p = definition.primitive;
  if (definition.array) validateArray(definition.array);
  if (p.kind === 'line' || p.kind === 'polyline') {
    if (
      !Array.isArray(p.points) ||
      p.points.length < 2 ||
      p.points.length > drawingPointLimit ||
      typeof p.closed !== 'boolean' ||
      (p.kind === 'line' && (p.points.length !== 2 || p.closed))
    )
      throw new Error('Invalid line/polyline point count.');
    p.points.forEach(point);
    positive(p.width);
    if (p.closed && p.points.length < 3) throw new Error('A closed polyline needs three vertices.');
    for (let i = 1; i < p.points.length; i++)
      if (
        Math.hypot(
          vertex(p.points, i).x - vertex(p.points, i - 1).x,
          vertex(p.points, i).y - vertex(p.points, i - 1).y,
        ) < 0.000001
      )
        throw new Error('Consecutive drawing points must be distinct.');
  } else if (p.kind === 'rectangle') {
    point(p.origin);
    positive(p.width);
    positive(p.height);
    if (!Number.isFinite(p.angle)) throw new Error('Invalid rectangle angle.');
  } else if (p.kind === 'circle' || p.kind === 'polygon') {
    point(p.centre);
    positive(p.radius);
    if (
      p.kind === 'polygon' &&
      (!Number.isInteger(p.sides) || p.sides < 3 || p.sides > 256 || !Number.isFinite(p.angle))
    )
      throw new Error('Polygon needs 3–256 sides and a finite angle.');
  } else throw new Error('Unknown drawing primitive.');
}

// A closed region must be simple: crossing/touching non-adjacent edges have no unambiguous hole contract.
function region(points: readonly PointMm[]): Shape {
  const cross = (a: PointMm, b: PointMm, c: PointMm) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const on = (a: PointMm, b: PointMm, c: PointMm) =>
    Math.abs(cross(a, b, c)) <= 1e-10 &&
    c.x >= Math.min(a.x, b.x) - 1e-9 &&
    c.x <= Math.max(a.x, b.x) + 1e-9 &&
    c.y >= Math.min(a.y, b.y) - 1e-9 &&
    c.y <= Math.max(a.y, b.y) + 1e-9;
  let area = 0;
  // Translate the shoelace sum to a local datum; small shapes must not lose area at large world offsets.
  const origin = vertex(points, 0);
  for (let i = 0; i < points.length; i++) {
    const a = vertex(points, i),
      b = vertex(points, (i + 1) % points.length);
    area += (a.x - origin.x) * (b.y - origin.y) - (b.x - origin.x) * (a.y - origin.y);
    for (let j = i + 1; j < points.length; j++) {
      if (j === i + 1 || (i === 0 && j === points.length - 1)) continue;
      const c = vertex(points, j),
        d = vertex(points, (j + 1) % points.length);
      if (
        (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) ||
        on(a, b, c) ||
        on(a, b, d) ||
        on(c, d, a) ||
        on(c, d, b)
      )
        throw new Error('Closed drawing boundaries cannot cross or touch themselves.');
    }
  }
  if (Math.abs(area) < 1e-12) throw new Error('Closed drawing has zero area.');
  return { kind: 'region', contours: [points.map((p) => [p.x, p.y, 0])] };
}

// A rectangle's editable dimensions are local; only its resolved vertices enter world-mm geometry.
export function primitiveVertices(p: DrawingPrimitive): readonly PointMm[] {
  if (p.kind === 'line' || p.kind === 'polyline') return p.points;
  if (p.kind === 'polygon')
    return Array.from({ length: p.sides }, (_, i) => {
      const a = ((p.angle + (i * 360) / p.sides) * Math.PI) / 180;
      return { x: p.centre.x + p.radius * Math.cos(a), y: p.centre.y + p.radius * Math.sin(a) };
    });
  if (p.kind !== 'rectangle') return [];
  const a = (p.angle * Math.PI) / 180;
  return [
    [0, 0],
    [p.width, 0],
    [p.width, p.height],
    [0, p.height],
  ].map(([x = 0, y = 0]) => ({
    x: p.origin.x + x * Math.cos(a) - y * Math.sin(a),
    y: p.origin.y + x * Math.sin(a) + y * Math.cos(a),
  }));
}

// Primitive material is resolved through the existing analytic circle/capsule/region engine.
export function drawingGeometry(definition: DrawingDefinition): GeometryDocument {
  validateDrawing(definition);
  const p = definition.primitive;
  let shapes: Shape[];
  if (p.kind === 'line' || p.kind === 'polyline')
    shapes = p.closed
      ? [region(p.points)]
      : p.points.slice(1).map((end, i) => ({
          kind: 'capsule',
          start: vertex(p.points, i),
          end,
          radius: p.width / 2,
        }));
  else if (p.kind === 'rectangle' || p.kind === 'polygon') shapes = [region(primitiveVertices(p))];
  else if (p.kind === 'circle') shapes = [{ kind: 'circle', centre: p.centre, radius: p.radius }];
  else throw new Error('This drawing tool is not available yet.');
  const geometry = freezeGeometry(
    resolveExposures(
      shapes.map((shape) => ({ shape, polarity: 'dark' as const })),
      undefined,
      undefined,
      { maxVertices: gerberOptions.maxGeometryVertices },
    ),
  );
  const bounds = geometry.boundsMm;
  if (
    bounds &&
    Math.max(
      Math.abs(bounds.min.x),
      Math.abs(bounds.min.y),
      Math.abs(bounds.max.x),
      Math.abs(bounds.max.y),
    ) > 1_000_000
  )
    throw new Error('Drawing exceeds the world-mm coordinate envelope.');
  return geometry;
}

// A bounded DAG makes recursive Boolean sources safe across Worker/project boundaries.
export function validateDrawingGraph(definitions: readonly DrawingDefinition[]): void {
  if (
    definitions.length > drawingLimit ||
    new Set(definitions.map((d) => d.id)).size !== definitions.length
  )
    throw new Error('Invalid drawing graph count or duplicate identity.');
  const byId = new Map(definitions.map((d) => [d.id, d]));
  const done = new Set<string>();
  const visit = (id: string, path: Set<string>): void => {
    if (path.has(id)) throw new Error('Circular Boolean drawing dependency.');
    if (done.has(id)) return;
    const definition = byId.get(id);
    if (!definition) throw new Error('Missing Boolean drawing operand.');
    validateDrawing(definition);
    const next = new Set(path).add(id);
    definition.boolean?.operands.forEach((operand) => {
      visit(operand, next);
    });
    done.add(id);
  };
  definitions.forEach((d) => {
    visit(d.id, new Set());
  });
}

// Set identities use the established topology engine; subtraction order is explicitly A minus B.
export function resolveDrawingDefinitions(
  definitions: readonly DrawingDefinition[],
): ReadonlyMap<string, GeometryDocument> {
  validateDrawingGraph(definitions);
  const resolved = new Map<string, GeometryDocument>();
  let cachedVertices = 0;
  const byId = new Map(definitions.map((d) => [d.id, d]));
  const difference = (a: GeometryDocument, b: GeometryDocument) =>
    combineArtwork([
      { geometry: a, polarity: 'dark' },
      { geometry: b, polarity: 'clear' },
    ]);
  const resolve = (id: string): GeometryDocument => {
    const previous = resolved.get(id);
    if (previous) return previous;
    const d = byId.get(id);
    if (!d) throw new Error('Missing drawing operand.');
    let geometry: GeometryDocument;
    if (d.boolean) {
      const a = resolve(d.boolean.operands[0]),
        b = resolve(d.boolean.operands[1]);
      geometry =
        d.boolean.operation === 'subtract'
          ? difference(a, b)
          : d.boolean.operation === 'intersect'
            ? difference(a, difference(a, b))
            : d.boolean.operation === 'xor'
              ? combineArtwork([
                  { geometry: difference(a, b), polarity: 'dark' },
                  { geometry: difference(b, a), polarity: 'dark' },
                ])
              : combineArtwork([
                  { geometry: a, polarity: 'dark' },
                  { geometry: b, polarity: 'dark' },
                ]);
    } else geometry = drawingGeometry(d);
    if (d.array) geometry = arrayGeometry(geometry, d.array);
    cachedVertices += geometry.contours.reduce(
      (sum, c) => sum + (c.kind === 'circle' ? 4 : c.vertices.length),
      0,
    );
    if (cachedVertices > gerberOptions.maxGeometryVertices)
      throw new Error('Drawing dependency geometry exceeds the vertex budget.');
    resolved.set(id, geometry);
    return geometry;
  };
  definitions.forEach((d) => {
    resolve(d.id);
  });
  return resolved;
}

// Polarity is applied sequentially within one layer; referenced sources contribute only through results.
export function replayDrawings(
  base: GeometryDocument,
  definitions: readonly DrawingDefinition[],
): GeometryDocument {
  if (
    definitions.length > drawingLimit ||
    new Set(definitions.map((d) => d.id)).size !== definitions.length
  )
    throw new Error(`At most ${drawingLimit} uniquely identified drawing operations per layer.`);
  let result = base;
  validateDrawingGraph(definitions);
  const consumed = new Set(definitions.flatMap((d) => d.boolean?.operands ?? []));
  // Admit aggregate replay work before resolving any operand; per-array limits alone would permit many
  // individually valid arrays to multiply the layer's vertex allocation without a bound.
  let vertices = base.contours.reduce(
    (sum, c) => sum + (c.kind === 'circle' ? 4 : c.vertices.length),
    0,
  );
  for (const definition of definitions) {
    validateDrawing(definition);
    const p = definition.primitive,
      array = definition.array;
    const seed =
      p.kind === 'polygon'
        ? p.sides
        : p.kind === 'line' || p.kind === 'polyline'
          ? p.closed
            ? p.points.length
            : 4 * (p.points.length - 1)
          : 4;
    const count = array ? (array.kind === 'polar' ? array.count : array.rows * array.columns) : 1;
    vertices += seed * count;
    if (vertices > gerberOptions.maxGeometryVertices)
      throw new Error('Drawing replay exceeds the configured geometry vertex budget.');
  }
  const resolved = resolveDrawingDefinitions(definitions);
  for (const definition of definitions) {
    validateDrawing(definition);
    if (definition.enabled && !consumed.has(definition.id))
      result = combineArtwork([
        { geometry: result, polarity: 'dark' },
        {
          geometry: resolved.get(definition.id) as GeometryDocument,
          polarity: definition.polarity,
        },
      ]);
  }
  return freezeGeometry(result);
}
