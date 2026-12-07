import { type DxfPrimitive, dxfLimits, exportDxfLinework } from '@gerber-studio/exporter-dxf';
import {
  boundaryEdges,
  contourBounds,
  type GeometryDocument,
  scaledCoordinate,
  unionBounds,
} from '@gerber-studio/geometry';
import { assertDxfEntity, type DxfEntity, type DxfPattern, resolveDxf } from '../dxf';
import { ellipseBounds, readEllipse } from './ellipse';
import { dxfNumber } from './expand';
import { readPlacedPolyline } from './polyline';
import { approximateSpline, readSpline } from './spline';
import { type DxfInputUnits, dxfUnitFactor } from './units';

export interface DxfLinework {
  readonly entities: readonly {
    readonly id: string;
    readonly layer: string;
    readonly primitive: DxfPrimitive;
    readonly material?: GeometryDocument;
    readonly output?: readonly DxfPrimitive[];
  }[];
  readonly bounds: ReturnType<typeof unionBounds>;
}
// Conversion happens once after unit confirmation, always into world millimetres with Y up.
export function dxfLinework(
  pattern: DxfPattern,
  units: DxfInputUnits,
  layers: readonly string[],
  types: readonly string[],
): DxfLinework {
  if (!layers.length || layers.some((l) => !pattern.layers.includes(l)))
    throw new Error('Choose available DXF units and layers.');
  const factor = dxfUnitFactor(pattern, units);
  let vertices = 0;
  const entities = pattern.entities
    .filter((e) => layers.includes(e.layer) && types.includes(e.type))
    .map((e) => {
      assertDxfEntity(e);
      const { tags, type } = e;
      if (!['LINE', 'ARC', 'CIRCLE', 'LWPOLYLINE', 'ELLIPSE', 'SPLINE'].includes(type))
        throw new Error(`Unsupported DXF entity ${type}.`);
      for (const code of [30, 31, 38, 39, 60, 210, 220, 230])
        for (const [key, value] of tags)
          if (
            key === code &&
            !(type === 'SPLINE' && [210, 220, 230].includes(code)) &&
            (!Number.isFinite(Number(value)) || Number(value) !== (code === 230 ? 1 : 0))
          )
            throw new Error('DXF linework requires visible planar entities with zero thickness.');
      const point = (x: number, y: number) => {
        const p = [dxfNumber(tags, x) * factor, dxfNumber(tags, y) * factor] as const;
        p.forEach(scaledCoordinate);
        return p;
      };
      let primitive: DxfPrimitive;
      let material: GeometryDocument | undefined;
      let output: readonly DxfPrimitive[] | undefined;
      if (type === 'CIRCLE' || type === 'ARC') {
        const radius = dxfNumber(tags, 40) * factor;
        if (!(radius > 0)) throw new Error('DXF circle/arc radius must be positive.');
        const centre = point(10, 20);
        primitive =
          type === 'CIRCLE'
            ? { type, centre, radius }
            : { type, centre, radius, start: dxfNumber(tags, 50), end: dxfNumber(tags, 51) };
      } else if (type === 'ELLIPSE') {
        primitive = readEllipse(tags, factor);
      } else if (type === 'SPLINE') {
        primitive = readSpline(tags, factor);
      } else if (type === 'LINE') {
        const start = point(10, 20),
          end = point(11, 21);
        if (start[0] === end[0] && start[1] === end[1]) throw new Error('DXF zero-length line.');
        primitive = { type, start, end };
      } else {
        ({ primitive, material, output } = readPlacedPolyline(e, factor));
        vertices += primitive.vertices.length;
        if (vertices > dxfLimits.vertices)
          throw new Error(`DXF preview exceeds ${dxfLimits.vertices} vertices.`);
      }
      return {
        id: e.sourceId ?? `entity:${pattern.entities.indexOf(e)}`,
        layer: e.layer,
        primitive,
        ...(material ? { material } : {}),
        ...(output ? { output } : {}),
      };
    });
  if (!entities.length || entities.length > 10000)
    throw new Error('Choose supported DXF entities (maximum 10000).');
  const bounds = unionBounds(
    entities.map(({ primitive: p, material, output }) => {
      if (material) return material.boundsMm;
      if (output)
        return unionBounds(
          output.map((edge) => {
            if (edge.type === 'ELLIPSE') return ellipseBounds(edge);
            if (edge.type !== 'LINE') throw new Error('Unexpected affine DXF edge.');
            return {
              min: {
                x: Math.min(edge.start[0], edge.end[0]),
                y: Math.min(edge.start[1], edge.end[1]),
              },
              max: {
                x: Math.max(edge.start[0], edge.end[0]),
                y: Math.max(edge.start[1], edge.end[1]),
              },
            };
          }),
        );
      if (p.type === 'ELLIPSE') return ellipseBounds(p);
      if (p.type === 'ARC') {
        const start = ((p.start % 360) + 360) % 360,
          end = ((p.end % 360) + 360) % 360,
          sweep = (((end - start) % 360) + 360) % 360;
        if (!sweep)
          throw new Error(
            'DXF ARC must have distinct start/end angles; use CIRCLE for a full circle.',
          );
        // Only cardinal angles inside the actual CCW sweep can enlarge an arc's endpoint bounds.
        const angles = [
          start,
          end,
          ...[0, 90, 180, 270].filter((a) => (((a - start) % 360) + 360) % 360 <= sweep),
        ];
        const points = angles.map(
          (a) =>
            [
              p.centre[0] + p.radius * Math.cos((a * Math.PI) / 180),
              p.centre[1] + p.radius * Math.sin((a * Math.PI) / 180),
            ] as const,
        );
        return {
          min: { x: Math.min(...points.map((v) => v[0])), y: Math.min(...points.map((v) => v[1])) },
          max: { x: Math.max(...points.map((v) => v[0])), y: Math.max(...points.map((v) => v[1])) },
        };
      }
      if (p.type === 'CIRCLE')
        return {
          min: { x: p.centre[0] - p.radius, y: p.centre[1] - p.radius },
          max: { x: p.centre[0] + p.radius, y: p.centre[1] + p.radius },
        };
      const points =
        p.type === 'LINE'
          ? [p.start, p.end]
          : p.type === 'SPLINE'
            ? approximateSpline(p)
            : p.vertices;
      if (p.type === 'SPLINE') {
        vertices += points.length;
        if (vertices > dxfLimits.vertices)
          throw new Error(`DXF preview exceeds ${dxfLimits.vertices} vertices.`);
      }
      // Open polyline bounds use each actual edge, without an invented closing segment.
      if (p.type === 'LWPOLYLINE')
        return (
          unionBounds(
            polylineEdges(p).map((edge) =>
              contourBounds({ kind: 'path', vertices: edge.vertices, depth: 0 }),
            ),
          ) ?? { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } }
        );
      return {
        min: { x: Math.min(...points.map((v) => v[0])), y: Math.min(...points.map((v) => v[1])) },
        max: { x: Math.max(...points.map((v) => v[0])), y: Math.max(...points.map((v) => v[1])) },
      };
    }),
  );
  if (bounds)
    for (const p of [bounds.min, bounds.max]) {
      scaledCoordinate(p.x);
      scaledCoordinate(p.y);
    }
  return { entities, bounds };
}
// Edge-local two-vertex contours give access to the established analytic bulge/circle mathematics.
function polylineEdges(p: Extract<DxfPrimitive, { type: 'LWPOLYLINE' }>) {
  return p.vertices.slice(0, p.closed ? undefined : -1).map((a, i) => {
    const b = p.vertices[(i + 1) % p.vertices.length];
    if (!b) throw new Error('Missing DXF vertex.');
    if (a[0] === b[0] && a[1] === b[1]) throw new Error('DXF zero-length polyline edge.');
    return { vertices: [a, [b[0], b[1], 0] as const] };
  });
}
// Perimeter reduction is opt-in and applies only to selected straight closed polylines per layer.
// Other selected primitives retain their independent linework roles. Boolean coordinates use the shared grid.
export function outsideDxfPolylines(drawing: DxfLinework): DxfLinework {
  const polylines = drawing.entities.filter((e) => e.primitive.type === 'LWPOLYLINE');
  if (!polylines.length) throw new Error('Select closed straight polylines for outside perimeter.');
  const entities = drawing.entities.filter((e) => e.primitive.type !== 'LWPOLYLINE');
  for (const layer of [...new Set(polylines.map((e) => e.layer))]) {
    const source: DxfEntity[] = polylines
      .filter((e) => e.layer === layer)
      .map(({ primitive: p, output }) => {
        if (
          p.type !== 'LWPOLYLINE' ||
          !p.closed ||
          p.widths ||
          output ||
          p.vertices.some((v) => v[2] !== 0)
        )
          throw new Error('Outside perimeter requires closed straight polylines.');
        return {
          layer,
          type: 'LWPOLYLINE',
          tags: [
            [90, String(p.vertices.length)],
            [70, '1'],
            ...p.vertices.flatMap(
              ([x, y]) =>
                [
                  [10, String(x)],
                  [20, String(y)],
                ] as const,
            ),
          ],
        };
      });
    const geometry = resolveDxf({ entities: source, layers: [layer], units: 'mm' }, 'mm', [layer], {
      mode: 'openings',
      types: ['LWPOLYLINE'],
    });
    for (const [index, c] of geometry.contours.entries()) {
      if (c.depth !== 0) continue;
      if (c.kind !== 'path') throw new Error('Unexpected curved perimeter.');
      entities.push({
        id: `perimeter:${layer}:${index}`,
        layer,
        primitive: { type: 'LWPOLYLINE', vertices: c.vertices, closed: true },
      });
    }
  }
  return { ...drawing, entities };
}
export function writeDxfLinework(drawing: DxfLinework, units: 'mm' | 'in'): string {
  const names = [...new Set(drawing.entities.map((e) => e.layer))];
  return exportDxfLinework(
    names.map((name) => ({
      name,
      entities: drawing.entities
        .filter((e) => e.layer === name)
        .flatMap((e) => e.output ?? [e.primitive]),
    })),
    units,
  );
}

// Centre the remainder on zero. Shifting only the outer half-turn keeps tiny negative angles
// distinct from zero even when adding 360 would round them to a full turn.
function arcKeyAngle(degrees: number): number {
  const angle = degrees % 360;
  if (angle > 180) return angle - 360;
  if (angle <= -180) return angle + 360;
  return angle;
}

// Split paths only for explicit cutting-edge cleanup. Exact keys never snap nearby geometry together.
export function uniqueDxfEdges(drawing: DxfLinework): { drawing: DxfLinework; removed: number } {
  const seen = new Set<string>(),
    entities: DxfLinework['entities'][number][] = [];
  let work = 0,
    removed = 0;
  for (const e of drawing.entities) {
    const primitives: DxfPrimitive[] =
      e.primitive.type === 'LWPOLYLINE' && !e.primitive.widths && !e.output
        ? polylineEdges(e.primitive).map(({ vertices }) => {
            const a = vertices[0],
              b = vertices[1];
            if (!a || !b) throw new Error('Missing DXF edge.');
            const arc = boundaryEdges({ kind: 'path', vertices, depth: 0 })[0]?.arc;
            if (!arc) return { type: 'LINE', start: [a[0], a[1]], end: [b[0], b[1]] };
            const angle = (p: readonly number[]) =>
              ((((Math.atan2((p[1] ?? 0) - arc.centre.y, (p[0] ?? 0) - arc.centre.x) * 180) /
                Math.PI) %
                360) +
                360) %
              360;
            return {
              type: 'ARC',
              centre: [arc.centre.x, arc.centre.y],
              radius: arc.radius,
              start: angle(a[2] < 0 ? b : a),
              end: angle(a[2] < 0 ? a : b),
            };
          })
        : [e.primitive];
    for (const primitive of primitives) {
      if (++work > 1_000_000 || entities.length >= 50000)
        throw new Error('DXF cleanup limit exceeded.');
      const key = JSON.stringify([
        e.layer,
        primitive.type,
        primitive.type === 'LINE'
          ? [primitive.start, primitive.end].sort((a, b) => a[0] - b[0] || a[1] - b[1])
          : primitive.type === 'CIRCLE'
            ? [primitive.centre, primitive.radius]
            : primitive.type === 'ARC'
              ? [
                  primitive.centre,
                  primitive.radius,
                  arcKeyAngle(primitive.start),
                  arcKeyAngle(primitive.end),
                ]
              : primitive,
      ]);
      if (seen.has(key)) removed++;
      else {
        seen.add(key);
        entities.push({ ...e, id: `${e.id}:edge:${work}`, primitive });
      }
    }
  }
  if (entities.length > 10000) throw new Error('DXF cleanup exceeds 10000 output entities.');
  return { drawing: { ...drawing, entities }, removed };
}
