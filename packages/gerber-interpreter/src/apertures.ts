import {
  type Contour,
  type Exposure,
  type GeometryDocument,
  resolveExposures,
  type Shape,
  shapeContours,
  type Vertex,
  validateRegionCurves,
} from '@gerber-studio/geometry';
import type { MacroStatement, SourceSpan } from '@gerber-studio/gerber-parser';
import type { ObjectAttributeSnapshot, PointMm } from '@gerber-studio/shared';
import { exactFromNumber, exactNumber } from './coordinates.js';
import { defaultInterpretationLimits, type InterpretationOptions } from './options.js';
import { normaliseLinearContour, validateRegionLines } from './regions.js';

// Aperture-local mirror/rotation/scale: rotation is degrees, scale is a positive multiplier, and the result
// is then translated by the optional world-mm origin.
export interface Transform {
  readonly mirror: 'N' | 'X' | 'Y' | 'XY';
  readonly rotation: number;
  readonly scale: number;
}
export const identity: Transform = { mirror: 'N', rotation: 0, scale: 1 };
export type Attributes = Readonly<Record<string, readonly string[]>>;
export interface ObjectMetadata extends ObjectAttributeSnapshot {
  readonly span: SourceSpan;
  readonly polarity: 'dark' | 'clear';
  readonly aperture: number | null;
  readonly apertureAttributes: Attributes;
  readonly objectAttributes: Attributes;
  readonly contained?: readonly ObjectMetadata[];
}
// Compiled aperture representation: simple is the exact fast-path shape, objects retain macro exposure
// groups, block retains ordered block operations, and cache stores local resolved geometry by transform.
export interface Aperture {
  readonly objects?: readonly {
    readonly operations: readonly Exposure[];
    readonly polarity: 'dark' | 'clear';
  }[];
  readonly block?: readonly Exposure[];
  readonly blockMetadata?: readonly ObjectMetadata[];
  readonly blockPaths?: readonly NonNullable<ObjectMetadata['blockPath']>[];
  readonly strokeRadius?: number;
  readonly empty?: boolean;
  readonly simple?: Shape;
  readonly attributes: Attributes;
  readonly cache: Map<string, GeometryDocument>;
}
// Mirror in aperture-local axes, then rotate counter-clockwise and scale about the origin before adding `at`;
// all lengths and translations are millimetres.
export function aperturePointTransform(transform: Transform, at: PointMm = { x: 0, y: 0 }) {
  const sx = transform.mirror.includes('X') ? -1 : 1,
    sy = transform.mirror.includes('Y') ? -1 : 1;
  const angle = ((transform.rotation % 360) * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle);
  return (x: number, y: number): PointMm => ({
    x: at.x + transform.scale * (sx * x * c - sy * y * s),
    y: at.y + transform.scale * (sx * x * s + sy * y * c),
  });
}

export function transformContours(
  contours: readonly Contour[],
  transform: Transform,
  at: PointMm = { x: 0, y: 0 },
): Contour[] {
  const point = aperturePointTransform(transform, at);
  const mirrored = transform.mirror === 'X' || transform.mirror === 'Y';
  return contours.map(
    (contour): Contour =>
      contour.kind === 'circle'
        ? {
            ...contour,
            centre: point(contour.centre.x, contour.centre.y),
            radius: contour.radius * transform.scale,
          }
        : {
            ...contour,
            vertices: contour.vertices.map(([x, y, b]): Vertex => {
              const p = point(x, y);
              // Bulge sign records traversal direction, so a single-axis mirror reverses each arc and two
              // mirrors preserve it.
              return [p.x, p.y, mirrored ? -b : b];
            }),
          },
  );
}
// Keep reconstruction recipes outside serialisable geometry. Uniform scale commutes
// with rotation and reflection, but translations must also grow at each nesting level.
const rebuild = new WeakMap<Shape, (scale: number) => Shape>();
export function reconstructible(shape: Shape, recipe: (scale: number) => Shape): Shape {
  rebuild.set(shape, recipe);
  return shape;
}
function scaledPoint(point: PointMm, scale: number): PointMm {
  return { x: point.x * scale, y: point.y * scale };
}

export function transformShape(
  shape: Shape,
  transform: Transform,
  at: PointMm = { x: 0, y: 0 },
  maxContours = defaultInterpretationLimits.maxGeometryVertices as number,
): Shape {
  const recipe = rebuild.get(shape);
  if (recipe && transform.scale > 1)
    return transformShape(recipe(transform.scale), { ...transform, scale: 1 }, at, maxContours);
  if (shape.kind === 'compound' && shape.approximated && transform.scale > 1)
    throw new Error(
      'Scaling an already approximated block boundary would exceed its error budget.',
    );
  if (shape.kind === 'region')
    return {
      kind: 'region',
      contours: transformContours(
        shape.contours.map((vertices) => ({ kind: 'path', vertices, depth: 0 })),
        transform,
        at,
      ).map((contour) => {
        if (contour.kind !== 'path') throw new Error('Invalid region transform.');
        return contour.vertices;
      }),
    };
  const result: Shape = {
    kind: 'compound',
    contours: transformContours(shapeContours(shape, maxContours), transform, at),
    approximated: shape.kind === 'compound' && !!shape.approximated,
  };
  if (recipe)
    rebuild.set(result, (scale) =>
      transformShape(
        shape,
        { ...transform, scale: transform.scale * scale },
        scaledPoint(at, scale),
        maxContours,
      ),
    );
  return result;
}
export function flashAperture(
  aperture: Aperture,
  transform: Transform,
  at: PointMm,
  polarity: 'dark' | 'clear',
  limits: InterpretationOptions = {},
): Exposure[] {
  if (aperture.empty) return [];
  if (aperture.simple?.kind === 'circle')
    return [
      {
        shape: { kind: 'circle', centre: at, radius: aperture.simple.radius * transform.scale },
        polarity,
      },
    ];
  if (aperture.simple?.kind === 'rectangle' && transform.rotation % 180 === 0)
    return [
      {
        shape: {
          kind: 'rectangle',
          centre: at,
          width: aperture.simple.width * transform.scale,
          height: aperture.simple.height * transform.scale,
        },
        polarity,
      },
    ];
  if (aperture.block)
    return aperture.block.map((object) => ({
      shape: transformShape(object.shape, transform, at, limits.maxGeometryVertices),
      polarity:
        polarity === 'dark' ? object.polarity : object.polarity === 'dark' ? 'clear' : 'dark',
    }));
  // Cache the aperture-local resolved result by transform only; flash position is applied after lookup and
  // polarity is supplied by the caller.
  const key = JSON.stringify(transform);
  let geometry = aperture.cache.get(key);
  if (!geometry) {
    const operations = (aperture.objects ?? []).map((object): Exposure => {
      const transformed = object.operations.map((e) => ({
        ...e,
        shape: transformShape(e.shape, transform, undefined, limits.maxGeometryVertices),
      }));
      if (transformed.length === 1 && transformed[0])
        return { shape: transformed[0].shape, polarity: object.polarity };
      const local = resolveExposures(transformed, limits.maxExpandedExposures, undefined, {
        maxVertices: limits.maxGeometryVertices,
      });
      return {
        shape: { kind: 'compound', contours: local.contours, approximated: local.approximated },
        polarity: object.polarity,
      };
    });
    geometry = resolveExposures(operations, limits.maxExpandedExposures, undefined, {
      maxVertices: limits.maxGeometryVertices,
    });
    if (aperture.cache.size >= 128) aperture.cache.clear();
    aperture.cache.set(key, geometry);
  }
  if (!geometry.contours.length) return [];
  const shape: Shape = {
    kind: 'compound',
    contours: transformContours(geometry.contours, identity, at),
    approximated: geometry.approximated,
  };
  if (geometry.approximated)
    rebuild.set(shape, (scale) => {
      const [flash] = flashAperture(
        aperture,
        { ...transform, scale: transform.scale * scale },
        scaledPoint(at, scale),
        polarity,
        limits,
      );
      if (!flash) throw new Error('Scaled aperture lost its material.');
      return flash.shape;
    });
  return [{ shape, polarity }];
}
const dark = (shape: Shape): Exposure => ({ shape, polarity: 'dark' });
function positive(maxCoordinateMm: number, ...values: number[]) {
  if (values.some((v) => !(v > 0) || v > maxCoordinateMm || !Number.isFinite(v)))
    throw new Error('Invalid or excessive aperture dimensions.');
}
function validatePolygonCount(count: number) {
  if (!Number.isInteger(count) || count < 3 || count > 12)
    throw new Error('Polygon requires 3 to 12 vertices.');
}
function polygon(
  count: number,
  diameter: number,
  centre: PointMm,
  rotation: number,
  maxCoordinateMm = defaultInterpretationLimits.maxCoordinateMm as number,
): Shape {
  validatePolygonCount(count);
  positive(maxCoordinateMm, diameter);
  return {
    kind: 'region',
    contours: [
      Array.from({ length: count }, (_, i): Vertex => {
        const angle = (rotation * Math.PI) / 180 + (i * 2 * Math.PI) / count;
        return [
          centre.x + (diameter / 2) * Math.cos(angle),
          centre.y + (diameter / 2) * Math.sin(angle),
          0,
        ];
      }),
    ],
  };
}
// Compile standard C/R/O/P apertures; scale converts source-unit lengths to mm, while polygon angles stay
// degrees.
export function standardAperture(
  template: string,
  values: readonly number[],
  scale: number,
  attributes: Attributes,
  maxCoordinateMm = defaultInterpretationLimits.maxCoordinateMm as number,
): Aperture {
  const width = (values[0] ?? 0) * scale,
    height = (values[1] ?? 0) * scale;
  let shape: Shape, holeIndex: number, minimum: number;
  const centre = { x: 0, y: 0 };
  const maxCount = template === 'C' ? 3 : template === 'P' ? 5 : 4;
  const minCount = template === 'C' ? 1 : 2;
  if (
    values.length < minCount ||
    values.length > maxCount ||
    values.some((v) => !Number.isFinite(v))
  )
    throw new Error('Invalid standard aperture modifiers.');
  if (template === 'C' && width === 0 && values.slice(1).every((v) => v === 0))
    return { empty: true, strokeRadius: 0, attributes, cache: new Map() };
  positive(maxCoordinateMm, width);
  if (template === 'C') {
    shape = { kind: 'circle', centre, radius: width / 2 };
    holeIndex = 1;
    minimum = width;
  } else if (template === 'R' || template === 'O') {
    positive(maxCoordinateMm, height);
    holeIndex = 2;
    minimum = Math.min(width, height);
    if (template === 'R') shape = { kind: 'rectangle', centre, width, height };
    else if (width === height) shape = { kind: 'circle', centre, radius: width / 2 };
    else {
      const dx = Math.max(0, (width - height) / 2),
        dy = Math.max(0, (height - width) / 2);
      shape = {
        kind: 'capsule',
        start: { x: -dx, y: -dy },
        end: { x: dx, y: dy },
        radius: minimum / 2,
      };
    }
  } else if (template === 'P') {
    const count = values[1] ?? 0;
    shape = polygon(count, width, centre, values[2] ?? 0, maxCoordinateMm);
    holeIndex = 3;
    minimum = width * Math.cos(Math.PI / count);
  } else throw new Error('Undefined aperture macro.');
  const hole = (values[holeIndex] ?? 0) * scale;
  const rectangular = values.length === holeIndex + 2;
  const holeHeight = rectangular ? (values[holeIndex + 1] ?? 0) * scale : hole;
  const operations = [dark(shape)];
  if (rectangular) {
    positive(maxCoordinateMm, hole, holeHeight);
    // Historical polygon rotation changes the outer boundary, never the hole axes.
    const corners = [
      [-hole / 2, -holeHeight / 2],
      [hole / 2, -holeHeight / 2],
      [hole / 2, holeHeight / 2],
      [-hole / 2, holeHeight / 2],
    ];
    const contains = (x: number, y: number): boolean => {
      if (shape.kind === 'circle') return Math.hypot(x, y) < shape.radius - 1e-10;
      if (shape.kind === 'rectangle')
        return Math.abs(x) < shape.width / 2 - 1e-10 && Math.abs(y) < shape.height / 2 - 1e-10;
      if (shape.kind === 'capsule') {
        const u = Math.max(shape.start.x, Math.min(shape.end.x, x)),
          v = Math.max(shape.start.y, Math.min(shape.end.y, y));
        return Math.hypot(x - u, y - v) < shape.radius - 1e-10;
      }
      if (shape.kind === 'region') {
        const vertices = shape.contours[0] ?? [];
        return vertices.every(([u, v], i) => {
          const next = vertices[(i + 1) % vertices.length];
          return !!next && (next[0] - u) * (y - v) - (next[1] - v) * (x - u) > 1e-10;
        });
      }
      return false;
    };
    if (!corners.every(([x = 0, y = 0]) => contains(x, y)))
      throw new Error('Rectangular hole must fit strictly inside its aperture.');
    operations.push({
      shape: { kind: 'rectangle', centre, width: hole, height: holeHeight },
      polarity: 'clear',
    });
  } else {
    if (hole < 0 || hole >= minimum)
      throw new Error('Aperture hole must fit strictly inside its boundary.');
    if (hole)
      operations.push({ shape: { kind: 'circle', centre, radius: hole / 2 }, polarity: 'clear' });
  }
  return {
    objects: [{ operations, polarity: 'dark' }],
    ...(!hole && (template === 'C' || template === 'R') ? { simple: shape } : {}),
    attributes,
    cache: new Map(),
    ...(template === 'C' && !hole ? { strokeRadius: width / 2 } : {}),
  };
}
/** Recursive descent keeps Gerber arithmetic isolated from JavaScript evaluation. */
export function evaluateExpression(
  expression: string,
  variables: ReadonlyMap<string, number>,
): number {
  const tokens = expression.match(/\$\d+|\d+(?:\.\d*)?|\.\d+|[()+\-xX/]/g) ?? [];
  if (tokens.join('') !== expression.replace(/[ \t\r\n]/g, '') || tokens.length > 10000)
    throw new Error('Invalid macro expression.');
  let index = 0;
  const finite = (value: number): number => {
    if (!Number.isFinite(value)) throw new Error('Non-finite macro expression result.');
    return value;
  };
  const atom = (depth: number): number => {
    if (depth > 64) throw new Error('Macro expression nesting exceeds 64.');
    const token = tokens[index++];
    if (token === '+' || token === '-') return (token === '-' ? -1 : 1) * atom(depth + 1);
    if (token === '(') {
      const value = sum(depth + 1);
      if (tokens[index++] !== ')') throw new Error('Unclosed macro expression.');
      return value;
    }
    if (!token) throw new Error('Missing macro operand.');
    if (token.startsWith('$')) return variables.get(token.slice(1).replace(/^0+/, '')) ?? 0;
    const value = Number(token);
    if (!Number.isFinite(value)) throw new Error('Invalid macro number.');
    return value;
  };
  // Multiplication and division are left-associative and bind more tightly than addition/subtraction.
  const product = (depth: number): number => {
    let value = atom(depth);
    while (['x', 'X', '/'].includes(tokens[index] ?? '')) {
      const operator = tokens[index++],
        right = atom(depth);
      if (operator === '/' && right === 0) throw new Error('Division by zero in macro.');
      value = finite(operator === '/' ? value / right : value * right);
    }
    return value;
  };
  const sum = (depth: number): number => {
    let value = product(depth);
    while (tokens[index] === '+' || tokens[index] === '-') {
      const operator = tokens[index++],
        right = product(depth);
      value = finite(value + (operator === '+' ? right : -right));
    }
    return value;
  };
  const result = sum(0);
  if (index !== tokens.length) throw new Error('Invalid macro result.');
  // Assignments and rotations may exceed the world-coordinate range.
  // Only values used as physical dimensions are subject to that range.
  return finite(result);
}
// Evaluate macro statements in order with `$1..$n` seeded from modifiers; dimensions use scale-to-mm,
// rotations remain degrees, and exposure-off primitives become clear object groups.
export function macroAperture(
  statements: readonly MacroStatement[],
  modifiers: readonly number[],
  scale: number,
  attributes: Attributes,
  allowReassignment = true,
  onReassignment?: (span: SourceSpan) => void,
  contourCompatibility: {
    readonly allowLegacySyntax?: boolean;
    readonly limits?: InterpretationOptions;
    readonly onCompatibility?: (kind: 'noop' | 'retrace', count: number, span: SourceSpan) => void;
  } = {},
): Aperture {
  // Macro-local budgets share the layer policy from gerber.config.ts, without global state.
  const limits = { ...defaultInterpretationLimits, ...contourCompatibility.limits };
  const variables = new Map(modifiers.map((v, i) => [String(i + 1), v]));
  const objects: { operations: Exposure[]; polarity: 'dark' | 'clear' }[] = [];
  let primitiveCount = 0;
  for (const statement of statements) {
    if (statement.kind === 'comment') continue;
    if (statement.kind === 'assignment') {
      const key = statement.variable.replace(/^0+/, '');
      if (variables.has(key)) {
        if (!allowReassignment)
          throw new Error(
            'Macro variables cannot be redefined when allowMacroVariableReassignment is false.',
          );
        onReassignment?.(statement.span);
      }
      variables.set(key, evaluateExpression(statement.expression, variables));
      continue;
    }
    if (primitiveCount >= limits.maxMacroPrimitives)
      throw new Error(
        `Aperture macro has already processed ${primitiveCount} primitives (limit ${limits.maxMacroPrimitives}). Another primitive was found.`,
      );
    primitiveCount++;
    const p = statement.expressions.map((e) => evaluateExpression(e, variables));
    const get = (i: number) => p[i] ?? 0,
      mm = (i: number) => {
        const value = get(i) * scale;
        if (!Number.isFinite(value) || Math.abs(value) > limits.maxCoordinateMm)
          throw new Error(
            `Macro physical coordinates and dimensions exceed ${limits.maxCoordinateMm} mm.`,
          );
        return value;
      },
      dimension = (i: number) => {
        const value = mm(i);
        if (value < 0) throw new Error('Invalid or excessive aperture dimensions.');
        return value;
      };
    const code = Number(statement.code);
    let operations: Exposure[],
      rotation: number,
      exposure = 1;
    if (code === 6) {
      if (p.length !== 9) throw new Error('Moire requires nine parameters.');
      const centre = { x: mm(0), y: mm(1) },
        outer = mm(2),
        thickness = mm(3),
        gap = mm(4),
        count = get(5),
        crossWidth = mm(6),
        crossLength = mm(7);
      if (
        [outer, thickness, gap, crossWidth, crossLength].some((v) => v < 0) ||
        !Number.isSafeInteger(count) ||
        count < 0
      )
        throw new Error('Invalid moire dimensions/ring count.');
      operations = [];
      let radius = outer / 2;
      for (let n = 0; n < count && radius > 0 && thickness > 0; n++) {
        if (operations.length >= limits.maxMoireOperations)
          throw new Error(
            `Moire has already produced ${operations.length} operations (limit ${limits.maxMoireOperations}) before ring ${n + 1} of ${count}.`,
          );
        operations.push(dark({ kind: 'circle', centre, radius }));
        const inner = radius - thickness;
        if (inner <= 0) break;
        operations.push({ shape: { kind: 'circle', centre, radius: inner }, polarity: 'clear' });
        radius = inner - gap;
      }
      if (crossWidth > 0 && crossLength > 0) {
        operations.push(
          dark({ kind: 'rectangle', centre, width: crossLength, height: crossWidth }),
        );
        operations.push(
          dark({ kind: 'rectangle', centre, width: crossWidth, height: crossLength }),
        );
      }
      // Include ring clears and crosshairs in the configured primitive operation budget.
      if (operations.length > limits.maxMoireOperations)
        throw new Error(
          `Moire would produce ${operations.length} operations (limit ${limits.maxMoireOperations}).`,
        );
      // Ring clears and crosshairs are intrinsic to this primitive, like thermal gaps.
      if (!operations.length) continue;
      rotation = get(8);
    } else if (code === 7) {
      if (p.length !== 6) throw new Error('Thermal requires six parameters.');
      const centre = { x: mm(0), y: mm(1) },
        outer = mm(2),
        inner = mm(3),
        gap = mm(4);
      positive(limits.maxCoordinateMm, outer);
      if (inner < 0 || inner >= outer || gap < 0 || gap >= outer / Math.sqrt(2))
        throw new Error('Invalid thermal dimensions.');
      operations = [dark({ kind: 'circle', centre, radius: outer / 2 })];
      if (inner)
        operations.push({
          shape: { kind: 'circle', centre, radius: inner / 2 },
          polarity: 'clear',
        });
      if (gap)
        for (const [width, height] of [
          [gap, outer],
          [outer, gap],
        ])
          operations.push({
            shape: { kind: 'rectangle', centre, width: width ?? 0, height: height ?? 0 },
            polarity: 'clear',
          });
      rotation = get(5);
    } else {
      exposure = get(0);
      if (exposure !== 0 && exposure !== 1) throw new Error('Macro exposure must be 0 or 1.');
      let shape: Shape;
      if (code === 1) {
        if (p.length !== 4 && p.length !== 5)
          throw new Error('Circle requires four or five parameters.');
        const radius = dimension(1) / 2;
        const centre = { x: mm(2), y: mm(3) };
        if (radius === 0) continue;
        shape = { kind: 'circle', centre, radius };
        rotation = get(4);
      } else if (code === 21 || code === 22) {
        if (p.length !== 6) throw new Error('Centre line requires six parameters.');
        const width = dimension(1),
          height = dimension(2);
        const x = mm(3),
          y = mm(4);
        if (width === 0 || height === 0) continue;
        shape = {
          kind: 'rectangle',
          centre: {
            x: x + (code === 22 ? width / 2 : 0),
            y: y + (code === 22 ? height / 2 : 0),
          },
          width,
          height,
        };
        rotation = get(5);
      } else if (code === 20 || code === 2) {
        if (p.length !== 7) throw new Error('Vector line requires seven parameters.');
        const width = dimension(1);
        const x = mm(2),
          y = mm(3),
          u = mm(4),
          v = mm(5);
        if (width === 0) continue;
        const length = Math.hypot(u - x, v - y);
        positive(limits.maxCoordinateMm, length);
        const dx = ((v - y) * width) / (2 * length),
          dy = ((u - x) * width) / (2 * length);
        shape = {
          kind: 'region',
          contours: [
            [
              [x + dx, y - dy, 0],
              [u + dx, v - dy, 0],
              [u - dx, v + dy, 0],
              [x - dx, y + dy, 0],
            ],
          ],
        };
        rotation = get(6);
      } else if (code === 4) {
        const count = get(1);
        if (!Number.isInteger(count) || count < 3 || count > 5000 || p.length !== 2 * count + 5)
          throw new Error('Invalid macro outline vertex count.');
        let vertices = Array.from(
          { length: count + 1 },
          (_, i): Vertex => [mm(2 + i * 2), mm(3 + i * 2), 0],
        );
        if (vertices[0]?.[0] !== vertices.at(-1)?.[0] || vertices[0]?.[1] !== vertices.at(-1)?.[1])
          throw new Error('Macro outline must close explicitly.');
        // Outline primitives obey the same line-contour and cut-in rules as G36/G37.
        let points = vertices.map(([x, y]) => ({ x: exactFromNumber(x), y: exactFromNumber(y) }));
        if (contourCompatibility.allowLegacySyntax !== false) {
          const normalised = normaliseLinearContour(points);
          if (normalised.noOps)
            contourCompatibility.onCompatibility?.('noop', normalised.noOps, statement.span);
          if (normalised.retraces)
            contourCompatibility.onCompatibility?.('retrace', normalised.retraces, statement.span);
          points = [...normalised.points];
          vertices = points.map((point): Vertex => [exactNumber(point.x), exactNumber(point.y), 0]);
        }
        if (vertices.length < 4)
          throw new Error('Macro outline requires three non-degenerate vertices.');
        validateRegionLines(
          points,
          Array.from({ length: vertices.length - 1 }, () => true),
        );
        if (contourCompatibility.allowLegacySyntax === false) validateRegionCurves(vertices, true);
        vertices.pop();
        shape = { kind: 'region', contours: [vertices] };
        rotation = get(p.length - 1);
      } else if (code === 5) {
        if (p.length !== 6) throw new Error('Polygon requires six parameters.');
        const count = get(1),
          diameter = dimension(4);
        const centre = { x: mm(2), y: mm(3) };
        if (diameter === 0) {
          validatePolygonCount(count);
          continue;
        }
        shape = polygon(count, diameter, centre, 0, limits.maxCoordinateMm);
        rotation = get(5);
      } else throw new Error(`Unsupported or legacy macro primitive ${code}.`);
      operations = [dark(shape)];
    }
    operations = operations.map((op) => ({
      ...op,
      shape: transformShape(op.shape, { ...identity, rotation }),
    }));
    objects.push({ operations, polarity: exposure ? 'dark' : 'clear' });
  }
  return { objects, attributes, cache: new Map() };
}
