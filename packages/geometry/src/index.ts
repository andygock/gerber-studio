import type { BoundsMm, PointMm } from '@gerber-studio/shared';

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
    };
export interface GeometryDocument {
  readonly shapes: readonly Shape[];
  readonly boundsMm: BoundsMm | null;
  readonly areaMm2: number;
  readonly holes: 0;
}

export function shapeBounds(shape: Shape): BoundsMm {
  const points = shape.kind === 'capsule' ? [shape.start, shape.end] : [shape.centre];
  const dx = shape.kind === 'rectangle' ? shape.width / 2 : shape.radius;
  const dy = shape.kind === 'rectangle' ? shape.height / 2 : shape.radius;
  return {
    min: {
      x: Math.min(...points.map((p) => p.x)) - dx,
      y: Math.min(...points.map((p) => p.y)) - dy,
    },
    max: {
      x: Math.max(...points.map((p) => p.x)) + dx,
      y: Math.max(...points.map((p) => p.y)) + dy,
    },
  };
}
export function unionBounds(bounds: readonly (BoundsMm | null)[]): BoundsMm | null {
  const present = bounds.filter((b): b is BoundsMm => b !== null);
  if (!present.length) return null;
  return {
    min: {
      x: Math.min(...present.map((b) => b.min.x)),
      y: Math.min(...present.map((b) => b.min.y)),
    },
    max: {
      x: Math.max(...present.map((b) => b.max.x)),
      y: Math.max(...present.map((b) => b.max.y)),
    },
  };
}
export function shapeArea(shape: Shape): number {
  if (shape.kind === 'rectangle') return shape.width * shape.height;
  const disk = Math.PI * shape.radius ** 2;
  return shape.kind === 'circle'
    ? disk
    : disk +
        2 * shape.radius * Math.hypot(shape.end.x - shape.start.x, shape.end.y - shape.start.y);
}
/** Reject potential overlap until M03 can resolve a single physical boundary. */
export function overlaps(a: Shape, b: Shape): boolean {
  const x = shapeBounds(a);
  const y = shapeBounds(b);
  return x.min.x <= y.max.x && x.max.x >= y.min.x && x.min.y <= y.max.y && x.max.y >= y.min.y;
}
export function resolveShapes(shapes: readonly Shape[]): GeometryDocument {
  const frozen = shapes.map((shape) => {
    if (shape.kind === 'capsule')
      return Object.freeze({
        ...shape,
        start: Object.freeze({ ...shape.start }),
        end: Object.freeze({ ...shape.end }),
      });
    return Object.freeze({ ...shape, centre: Object.freeze({ ...shape.centre }) });
  });
  const bounds = unionBounds(frozen.map(shapeBounds));
  return Object.freeze({
    shapes: Object.freeze(frozen),
    boundsMm: bounds
      ? Object.freeze({ min: Object.freeze(bounds.min), max: Object.freeze(bounds.max) })
      : null,
    areaMm2: frozen.reduce((sum, shape) => sum + shapeArea(shape), 0),
    holes: 0,
  });
}
/** CCW boundary; bulge 1 preserves exact semicircular ends in DXF. */
export function boundary(
  shape: Exclude<Shape, { kind: 'circle' }>,
): readonly (readonly [number, number, number])[] {
  if (shape.kind === 'rectangle') {
    const b = shapeBounds(shape);
    return [
      [b.min.x, b.min.y, 0],
      [b.max.x, b.min.y, 0],
      [b.max.x, b.max.y, 0],
      [b.min.x, b.max.y, 0],
    ];
  }
  const length = Math.hypot(shape.end.x - shape.start.x, shape.end.y - shape.start.y);
  const dx = ((shape.end.x - shape.start.x) / length) * shape.radius;
  const dy = ((shape.end.y - shape.start.y) / length) * shape.radius;
  return [
    [shape.start.x + dy, shape.start.y - dx, 0],
    [shape.end.x + dy, shape.end.y - dx, 1],
    [shape.end.x - dy, shape.end.y + dx, 0],
    [shape.start.x - dy, shape.start.y + dx, 1],
  ];
}
