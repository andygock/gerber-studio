import { dxfDocument } from './document.js';

type Point = readonly [number, number];
// These are independent world-mm CAD entities, with no implicit fill or contour nesting.
export type DxfPrimitive =
  | { readonly type: 'CIRCLE'; readonly centre: Point; readonly radius: number }
  | {
      readonly type: 'ARC';
      readonly centre: Point;
      readonly radius: number;
      readonly start: number;
      readonly end: number;
    }
  | { readonly type: 'LINE'; readonly start: Point; readonly end: Point }
  | {
      readonly type: 'ELLIPSE';
      readonly centre: Point;
      readonly major: Point;
      readonly ratio: number;
      readonly start: number;
      readonly end: number;
    }
  | {
      readonly type: 'SPLINE';
      readonly degree: number;
      readonly knots: readonly number[];
      readonly control: readonly Point[];
      readonly weights: readonly number[];
      readonly closed: boolean;
      readonly periodic: boolean;
    }
  | {
      readonly type: 'LWPOLYLINE';
      readonly vertices: readonly (readonly [number, number, number])[];
      readonly closed: boolean;
      readonly widths?: readonly (readonly [number, number])[];
    };
export interface DxfLineworkLayer {
  readonly name: string;
  readonly entities: readonly DxfPrimitive[];
}
// Unlike material exports, coincident edges and nested circles remain independent unless explicitly cleaned.
export function exportDxfLinework(
  layers: readonly DxfLineworkLayer[],
  units: 'mm' | 'in' = 'mm',
): string {
  if (!layers.length || !layers.some((l) => l.entities.length) || !['mm', 'in'].includes(units))
    throw new Error('No valid DXF linework to export.');
  const names = layers.map((l) => l.name);
  if (
    new Set(names.map((n) => n.toUpperCase())).size !== names.length ||
    names.some(
      (n) =>
        !n ||
        n.length > 180 ||
        /[<>/\\":;?*|,=`]/.test(n) ||
        Array.from(n).some((c) => c.charCodeAt(0) < 32),
    )
  )
    throw new Error('Invalid or duplicate DXF layer names.');
  const { put, entity, finish } = dxfDocument(
    names.filter((n) => n !== '0'),
    units,
  );
  const scale = units === 'in' ? 1 / 25.4 : 1;
  let count = 0,
    vertices = 0;
  for (const layer of layers)
    for (const e of layer.entities) {
      if (++count > 10000) throw new Error('DXF exceeds 10000 linework entities.');
      entity(e.type, layer.name);
      if (e.type === 'CIRCLE' || e.type === 'ARC') {
        if (!(e.radius > 0)) throw new Error('DXF radius must be positive.');
        put(
          100,
          'AcDbCircle',
          10,
          e.centre[0] * scale,
          20,
          e.centre[1] * scale,
          30,
          0,
          40,
          e.radius * scale,
        );
        if (e.type === 'ARC') put(100, 'AcDbArc', 50, e.start, 51, e.end);
      } else if (e.type === 'LINE') {
        put(
          100,
          'AcDbLine',
          10,
          e.start[0] * scale,
          20,
          e.start[1] * scale,
          30,
          0,
          11,
          e.end[0] * scale,
          21,
          e.end[1] * scale,
          31,
          0,
        );
      } else if (e.type === 'ELLIPSE') {
        if (!(e.ratio > 0 && e.ratio <= 1) || !Math.hypot(...e.major))
          throw new Error('Invalid DXF ellipse axes.');
        put(
          100,
          'AcDbEllipse',
          10,
          e.centre[0] * scale,
          20,
          e.centre[1] * scale,
          30,
          0,
          11,
          e.major[0] * scale,
          21,
          e.major[1] * scale,
          31,
          0,
          40,
          e.ratio,
          41,
          e.start,
          42,
          e.end,
        );
      } else if (e.type === 'SPLINE') {
        vertices += e.control.length;
        if (
          e.degree < 1 ||
          e.control.length <= e.degree ||
          vertices > 50000 ||
          e.knots.length !== e.control.length + e.degree + 1 ||
          (e.weights.length && e.weights.length !== e.control.length)
        )
          throw new Error('Invalid DXF spline degree, knot or control point count.');
        const flags = 8 | (e.closed ? 1 : 0) | (e.periodic ? 2 : 0) | (e.weights.length ? 4 : 0);
        put(
          100,
          'AcDbSpline',
          210,
          0,
          220,
          0,
          230,
          1,
          70,
          flags,
          71,
          e.degree,
          72,
          e.knots.length,
          73,
          e.control.length,
          74,
          0,
        );
        for (const knot of e.knots) put(40, knot);
        for (const weight of e.weights) put(41, weight);
        for (const [x, y] of e.control) put(10, x * scale, 20, y * scale, 30, 0);
      } else {
        vertices += e.vertices.length;
        if (e.vertices.length < 2 || vertices > 50000)
          throw new Error('Invalid DXF linework vertex count.');
        put(100, 'AcDbPolyline', 90, e.vertices.length, 70, e.closed ? 1 : 0);
        if (
          e.widths &&
          (e.widths.length !== e.vertices.length || e.widths.some(([a, b]) => a < 0 || b < 0))
        )
          throw new Error('Invalid DXF polyline widths.');
        for (const [i, [x, y, b]] of e.vertices.entries()) {
          put(10, x * scale, 20, y * scale);
          const widths = e.widths?.[i];
          if (widths) put(40, widths[0] * scale, 41, widths[1] * scale);
          put(42, b);
        }
      }
    }
  const text = finish();
  if (text.length > 8_000_000) throw new Error('DXF exceeds 8 MB output limit.');
  return text;
}
