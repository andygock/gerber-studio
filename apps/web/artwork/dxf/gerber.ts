import { boundaryEdges, type Contour, contourBounds } from '@gerber-studio/geometry';
import { exportGerber } from '../../export/gerber';
import { type DxfImportSettings, type DxfPattern, resolveDxf } from '../dxf';
import {
  approximateEllipse,
  DXF_CURVE_TOLERANCE_MM,
  ellipseBounds,
  ellipseClosed,
} from './ellipse';
import { dxfLinework } from './linework';
import { dxfReviewRole } from './review';
import { approximateSpline } from './spline';
import type { DxfInputUnits } from './units';

// Generated Gerber is imported through the normal interpreter, so D-code inspection, persistence,
// editing and geometry all share the existing contract rather than a parallel DXF-only layer model.
export interface DxfGerber {
  readonly files: readonly { readonly suffix: string; readonly text: string }[];
  readonly summary: string;
  readonly frameIds: readonly string[];
}

// A frame is a geometric candidate, not an inferred manufacturing instruction. The dialogue
// explicitly exposes separation and stroke width; disabling separation retains nested material.
export function dxfToGerber(
  pattern: DxfPattern,
  units: DxfInputUnits,
  layers: readonly string[],
  settings: DxfImportSettings,
  separateFrames: boolean,
  lineWidthMm: number,
  closedAsLinework = false,
): DxfGerber {
  if (!Number.isFinite(lineWidthMm) || lineWidthMm < 0.001 || lineWidthMm > 10)
    throw new Error('Outline line width must be between 0.001 and 10 mm.');
  if (settings.indices?.some((i) => !Number.isInteger(i) || i < 0 || i >= pattern.entities.length))
    throw new Error('DXF source selection is unavailable.');
  const selected = pattern.entities
    .filter(
      (e, i) =>
        layers.includes(e.layer) &&
        settings.types.includes(e.type) &&
        (!settings.indices || settings.indices.includes(i)),
    )
    .filter((entity) => {
      const { role, reason } = dxfReviewRole(entity);
      if (role === 'unsupported')
        throw new Error(
          `${entity.source?.type ?? entity.type} on layer "${entity.layer}": ${reason}`,
        );
      return role !== 'reference';
    });
  const hatches = selected.filter(({ type }) => type === 'HATCH');
  const primitives = selected.filter(({ type }) => type !== 'HATCH');
  const source = { ...pattern, entities: primitives };
  // Reuse strict planar/width/unit/coordinate and entity validation before any classification.
  const drawing =
    primitives.length || !hatches.length
      ? dxfLinework(source, units, layers, settings.types)
      : { entities: [], bounds: null };
  const contours = drawing.entities.map(
    ({ primitive: p, material }): Contour | null =>
      material?.contours[0] ??
      (closedAsLinework
        ? null
        : p.type === 'CIRCLE'
          ? {
              kind: 'circle',
              centre: { x: p.centre[0], y: p.centre[1] },
              radius: p.radius,
              depth: 0,
            }
          : p.type === 'LWPOLYLINE' && p.closed
            ? { kind: 'path', vertices: p.vertices, depth: 0 }
            : p.type === 'ELLIPSE' && ellipseClosed(p)
              ? { kind: 'path', vertices: approximateEllipse(p), depth: 0 }
              : p.type === 'SPLINE' && p.closed
                ? { kind: 'path', vertices: approximateSpline(p), depth: 0 }
                : null),
  );
  const bounds = drawing.entities.map(({ primitive: p, material }, i) => {
    if (material) return material.boundsMm;
    const c = contours[i];
    if (c) return contourBounds(c);
    // Whole-circle bounds conservatively enclose an open arc; they can refuse frame recognition
    // but cannot wrongly classify a frame that intersects that arc.
    if (p.type === 'ARC' || p.type === 'CIRCLE')
      return {
        min: { x: p.centre[0] - p.radius, y: p.centre[1] - p.radius },
        max: { x: p.centre[0] + p.radius, y: p.centre[1] + p.radius },
      };
    if (p.type === 'ELLIPSE') return ellipseBounds(p);
    if (p.type === 'SPLINE') return drawing.bounds;
    const points = p.type === 'LINE' ? [p.start, p.end] : p.type === 'LWPOLYLINE' ? p.vertices : [];
    if (p.type === 'LWPOLYLINE' && p.vertices.some((v) => v[2] !== 0)) return drawing.bounds;
    return {
      min: { x: Math.min(...points.map((p) => p[0])), y: Math.min(...points.map((p) => p[1])) },
      max: { x: Math.max(...points.map((p) => p[0])), y: Math.max(...points.map((p) => p[1])) },
    };
  });
  const frames = new Set<number>();
  if (separateFrames && !hatches.length && contours.filter(Boolean).length >= 3)
    for (const [i, c] of contours.entries()) {
      const candidate = drawing.entities[i];
      if (
        candidate?.primitive.type !== 'LWPOLYLINE' ||
        candidate.primitive.widths ||
        candidate.output
      )
        continue;
      if (c?.kind !== 'path' || c.vertices.length !== 4 || c.vertices.some((v) => v[2] !== 0))
        continue;
      const b = bounds[i];
      if (!b || b.min.x === b.max.x || b.min.y === b.max.y) continue;
      const corners = new Set(c.vertices.map(([x, y]) => `${x},${y}`));
      if (
        corners.size !== 4 ||
        c.vertices.some(([x, y], j) => {
          const next = c.vertices[(j + 1) % 4];
          return (
            !next ||
            (x !== b.min.x && x !== b.max.x) ||
            (y !== b.min.y && y !== b.max.y) ||
            (x !== next[0] && y !== next[1])
          );
        })
      )
        continue;
      // A strictly positive 1 nm margin prevents touching boundaries being silently reinterpreted.
      if (
        bounds.every(
          (other, j) =>
            j === i ||
            (!!other &&
              other.min.x > b.min.x + 1e-6 &&
              other.min.y > b.min.y + 1e-6 &&
              other.max.x < b.max.x - 1e-6 &&
              other.max.y < b.max.y - 1e-6),
        )
      )
        frames.add(i);
    }
  const material = [...hatches, ...primitives.filter((_, i) => contours[i] && !frames.has(i))];
  const files: { suffix: string; text: string }[] = [];
  if (material.length) {
    // Nested mode preserves inner cutouts; explicit openings mode unions positive shapes.
    // A candidate frame is removed only by the separate-frame rule above.
    const geometry = resolveDxf({ ...pattern, entities: material }, units, layers, {
      mode: settings.mode,
      types: [...new Set(material.map((e) => e.type))],
    });
    files.push({ suffix: 'openings', text: exportGerber(geometry) });
  }
  const linework = drawing.entities.filter((_, i) => !contours[i] || frames.has(i));
  if (linework.length) {
    const coord = (n: number) => {
      const value = Math.round(n * 1e6);
      if (!Number.isSafeInteger(value) || Math.abs(value) >= 1e12)
        throw new Error('Gerber outline coordinate exceeds FS66.');
      return String(value === 0 ? 0 : value);
    };
    const point = (x: number, y: number) => `X${coord(x)}Y${coord(y)}`;
    const lines = [
      'G04 DXF outline; physical stroke width in mm*',
      '%FSLAX66Y66*%',
      '%MOMM*%',
      `%ADD10C,${lineWidthMm.toFixed(6)}*%`,
      '%LPD*%',
      'D10*',
      'G75*',
    ];
    let edges = 0;
    for (const { primitive: p } of linework) {
      if (p.type === 'CIRCLE') {
        const x = Math.round((p.centre[0] + p.radius) * 1e6);
        const cx = Math.round(p.centre[0] * 1e6);
        if (x === cx) throw new Error('Gerber outline circle collapses on the output grid.');
        const start = point(p.centre[0] + p.radius, p.centre[1]);
        lines.push(`${start}D02*`, `G03${start}I${coord((cx - x) / 1e6)}J0D01*`);
        edges++;
      } else if (p.type === 'ARC') {
        const a = (p.start * Math.PI) / 180,
          b = (p.end * Math.PI) / 180;
        const x = p.centre[0] + p.radius * Math.cos(a),
          y = p.centre[1] + p.radius * Math.sin(a);
        const end = point(
          p.centre[0] + p.radius * Math.cos(b),
          p.centre[1] + p.radius * Math.sin(b),
        );
        if (point(x, y) === end)
          throw new Error('Gerber outline arc collapses on the output grid.');
        lines.push(
          `${point(x, y)}D02*`,
          `G03${end}I${coord(p.centre[0] - x)}J${coord(p.centre[1] - y)}D01*`,
        );
        edges++;
      } else {
        const vertices =
          p.type === 'LINE'
            ? [[p.start[0], p.start[1], 0] as const, [p.end[0], p.end[1], 0] as const]
            : p.type === 'ELLIPSE'
              ? approximateEllipse(p)
              : p.type === 'SPLINE'
                ? approximateSpline(p)
                : p.vertices;
        // Edge-local boundaries avoid inventing a closing edge for open paths.
        const closed = p.type === 'ELLIPSE' ? ellipseClosed(p) : p.type !== 'LINE' && p.closed;
        for (let i = 0; i < vertices.length - (closed ? 0 : 1); i++) {
          const a = vertices[i],
            b = vertices[(i + 1) % vertices.length];
          if (!a || !b) throw new Error('Missing DXF outline endpoint.');
          const start = point(a[0], a[1]),
            end = point(b[0], b[1]);
          if (start === end) throw new Error('Gerber outline edge collapses on the output grid.');
          const arc = boundaryEdges({ kind: 'path', vertices: [a, [b[0], b[1], 0]], depth: 0 })[0]
            ?.arc;
          lines.push(
            `${start}D02*`,
            arc
              ? `${arc.sweep > 0 ? 'G03' : 'G02'}*${end}I${coord(arc.centre.x - a[0])}J${coord(arc.centre.y - a[1])}D01*`
              : `G01*${end}D01*`,
          );
          if (++edges > 200000) throw new Error('Gerber outline exceeds 200000 edges.');
        }
      }
    }
    lines.push('M02*');
    const text = `${lines.join('\n')}\n`;
    if (text.length > 8000000) throw new Error('Gerber outline exceeds 8 MB.');
    files.push({ suffix: 'outline', text });
  }
  if (!files.length) throw new Error('No selected DXF artwork.');
  const openings = files.find((f) => f.suffix === 'openings')?.text ?? '';
  let flashes = 0,
    tool = '';
  const tools = new Set<string>();
  // Aperture selection is modal across consecutive D03 operations.
  for (const match of openings.matchAll(/^D(\d+)\*$|^X[^\n]*D03\*$/gm)) {
    if (match[1]) tool = match[1];
    else {
      flashes++;
      tools.add(tool);
    }
  }
  const curveNote = drawing.entities.some(
    ({ primitive, material, output }) =>
      ['ELLIPSE', 'SPLINE'].includes(primitive.type) ||
      material?.approximated ||
      output?.some(({ type }) => type === 'ELLIPSE'),
  )
    ? ` · Curve chord tolerance: ${DXF_CURVE_TOLERANCE_MM} mm`
    : '';
  return {
    files,
    frameIds: [...frames].flatMap((i) => {
      const entry = drawing.entities[i];
      return entry ? [entry.id] : [];
    }),
    summary: `Flashes: ${flashes} · Aperture types: ${tools.size} · Enclosing frames: ${frames.size} · Outline entities: ${linework.length}${curveNote}`,
  };
}
