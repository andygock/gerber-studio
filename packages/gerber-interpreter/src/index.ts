import {
  type Exposure,
  type GeometryDocument,
  resolveExposures,
  type Shape,
  type Vertex,
} from '@gerber-studio/geometry';
import {
  type GerberDiagnostic,
  type GerberParseResult,
  type GerberSource,
  parseGerber,
  type SourceSpan,
} from '@gerber-studio/gerber-parser';
import type { PointMm } from '@gerber-studio/shared';

export interface Interpretation {
  readonly parseResult: GerberParseResult;
  readonly diagnostics: readonly GerberDiagnostic[];
  readonly sourceUnits: 'mm' | 'in' | null;
  readonly geometry: GeometryDocument | null;
}
export function interpretGerber(source: GerberSource): Interpretation {
  const parseResult = parseGerber(source, { maxSourceLength: 1_000_000, maxCommands: 20_000 });
  const diagnostics = [...parseResult.diagnostics];
  const fail = (code: string, message: string, span: SourceSpan) =>
    diagnostics.push({ severity: 'error', code, message, span });
  let units: 'mm' | 'in' | null = null;
  let format: {
    x: readonly [number, number];
    y: readonly [number, number];
    zeroSuppression: 'leading' | 'trailing';
    notation: 'absolute' | 'incremental';
  } | null = null;
  const apertures = new Map<number, { kind: 'C' | 'R'; width: number; height: number }>();
  let selected = 0;
  let operation = 0;
  let point: PointMm | null = null;
  const exposures: Exposure[] = [];
  let polarity: 'dark' | 'clear' = 'dark';
  let interpolation = 1;
  let quadrant: 74 | 75 | null = null;
  let region: Vertex[][] | null = null;
  let contour: Vertex[] = [];
  const finishContour = () => {
    if (!region || !contour.length) return;
    const first = contour[0],
      last = contour.at(-1);
    if (first && last && first[0] === last[0] && first[1] === last[1]) contour.pop();
    region.push(contour);
    contour = [];
  };
  for (const command of parseResult.commands) {
    const error = (code: string, message: string) => fail(code, message, command.span);
    if (
      exposures.length > 1000 ||
      (region?.reduce((n, c) => n + c.length, contour.length) ?? 0) > 20000
    ) {
      error('RESOURCE_LIMIT', 'Exposure or region vertex limit exceeded.');
      break;
    }
    if (command.kind === 'unknown') {
      error('UNSUPPORTED_GEOMETRY', 'Unknown command prevents conversion.');
      continue;
    }
    if (command.kind === 'parameter') {
      const p = command.parameter;
      if (p.code === 'FS') {
        if (format) error('FORMAT_REDEFINED', 'Coordinate format cannot change within a file.');
        format = p;
      } else if (p.code === 'MO') {
        if (units) error('UNITS_REDEFINED', 'Units cannot change within a file.');
        units = p.units;
      } else if (p.code === 'AD') {
        const values = p.modifiers.map(Number);
        if (
          !units ||
          !['C', 'R'].includes(p.template) ||
          values.length !== (p.template === 'C' ? 1 : 2) ||
          values.some((v) => !Number.isFinite(v) || v <= 0) ||
          Number(p.aperture) < 10 ||
          apertures.has(Number(p.aperture))
        ) {
          error(
            'UNSUPPORTED_APERTURE',
            'Require unique D10+ circle/rectangle aperture without a hole, after MO.',
          );
          continue;
        }
        const scale = units === 'in' ? 25.4 : 1;
        const width = (values[0] ?? 0) * scale;
        const height = (values[1] ?? values[0] ?? 0) * scale;
        if (Math.max(width, height) > 100000) {
          error('RESOURCE_LIMIT', 'Aperture exceeds 100000 mm.');
          continue;
        }
        apertures.set(Number(p.aperture), { kind: p.template as 'C' | 'R', width, height });
      } else if (p.code === 'LP') {
        if (region) error('INVALID_REGION', 'Polarity cannot change within a region.');
        polarity = p.polarity;
      } else
        error('UNSUPPORTED_GEOMETRY', `${p.code} geometry is not supported in this milestone.`);
      continue;
    }
    if (command.kind !== 'operation') continue;
    for (const raw of command.gCodes) {
      const g = Number(raw);
      if ([1, 2, 3].includes(g)) interpolation = g;
      else if (g === 74 || g === 75) quadrant = g;
      else if (g === 36) {
        if (region) error('INVALID_REGION', 'Nested regions are invalid.');
        region = [];
        contour = [];
      } else if (g === 37) {
        if (!region) error('INVALID_REGION', 'G37 requires G36.');
        else {
          finishContour();
          if (!region.length || region.some((c) => c.length < 2))
            error('INVALID_REGION', 'Region requires closed non-degenerate contours.');
          else exposures.push({ shape: { kind: 'region', contours: region }, polarity });
          region = null;
        }
      } else error('UNSUPPORTED_INTERPOLATION', `G${raw} is not supported.`);
    }
    const d = command.dCode === undefined ? operation : Number(command.dCode);
    if (d >= 10) {
      if (!apertures.has(d)) error('UNDEFINED_APERTURE', `Aperture D${d} is not defined.`);
      if (Object.keys(command.coordinates).length)
        error('INVALID_SELECTION', 'Aperture selection cannot contain coordinates.');
      selected = d;
      continue;
    }
    if (!Object.keys(command.coordinates).length && command.dCode === undefined) continue;
    if (d < 1 || d > 3) {
      error('INVALID_OPERATION', 'Require D01, D02 or D03.');
      continue;
    }
    operation = d;
    if (!format || !units) {
      error('MISSING_STATE', 'FS and MO must precede coordinates.');
      continue;
    }
    const activeFormat = format;
    const decode = (raw: string | undefined, axis: 'x' | 'y', offset = false): number | null => {
      if (raw === undefined)
        return offset ? 0 : (point?.[axis] ?? (activeFormat.notation === 'incremental' ? 0 : null));
      const [integer, decimal] = activeFormat[axis];
      const sign = raw.startsWith('-') ? -1 : 1;
      const digits = raw.replace(/^[+-]/, '');
      if (digits.length > integer + decimal) {
        error('COORDINATE_OVERFLOW', `${axis.toUpperCase()} exceeds FS width.`);
        return null;
      }
      const padded =
        activeFormat.zeroSuppression === 'leading'
          ? digits.padStart(integer + decimal, '0')
          : digits.padEnd(integer + decimal, '0');
      const value = ((sign * Number(padded)) / 10 ** decimal) * (units === 'in' ? 25.4 : 1);
      const result =
        !offset && activeFormat.notation === 'incremental' ? (point?.[axis] ?? 0) + value : value;
      if (!Number.isFinite(result) || Math.abs(result) > 100000) {
        error('COORDINATE_OVERFLOW', 'Coordinate exceeds 100000 mm.');
        return null;
      }
      return result;
    };
    const x = decode(command.coordinates.x, 'x');
    const y = decode(command.coordinates.y, 'y');
    if (x === null || y === null) {
      error('MISSING_COORDINATE', 'Initial position requires X and Y.');
      continue;
    }
    const next = { x, y };
    let arc: { centre: PointMm; radius: number; startAngle: number; sweep: number } | null = null;
    if (d === 1 && interpolation !== 1 && point) {
      const i = decode(command.coordinates.i, 'x', true),
        j = decode(command.coordinates.j, 'y', true);
      if (!quadrant || i === null || j === null || (i === 0 && j === 0))
        error(
          'INVALID_ARC',
          'Circular interpolation requires G74/G75 and a non-zero centre offset.',
        );
      else {
        const start = point;
        const candidates =
          quadrant === 75
            ? [[i, j]]
            : [
                [Math.abs(i), Math.abs(j)],
                [-Math.abs(i), Math.abs(j)],
                [Math.abs(i), -Math.abs(j)],
                [-Math.abs(i), -Math.abs(j)],
              ];
        for (const [ox = 0, oy = 0] of candidates) {
          const centre = { x: start.x + ox, y: start.y + oy };
          const radius = Math.hypot(ox, oy);
          // Bound source rounding independently of the viewer and clipping tolerances.
          const resolution =
            (units === 'in' ? 25.4 : 1) * 10 ** -Math.min(activeFormat.x[1], activeFormat.y[1]);
          const residual = Math.abs(Math.hypot(x - centre.x, y - centre.y) - radius);
          if (residual > Math.min(2 * resolution, 0.000005) + 1e-10) continue;
          const startAngle = Math.atan2(start.y - centre.y, start.x - centre.x),
            endAngle = Math.atan2(y - centre.y, x - centre.x);
          const direction = interpolation === 3 ? 1 : -1;
          let sweep =
            (((direction * (endAngle - startAngle)) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
          if (sweep < 1e-12) sweep = 2 * Math.PI;
          if (quadrant === 74 && sweep > Math.PI / 2 + 1e-9) continue;
          arc = { centre, radius, startAngle, sweep: direction * sweep };
          if (residual > 1e-9)
            diagnostics.push({
              severity: 'warning',
              code: 'ARC_ROUNDING',
              message: `Arc endpoint radius differs by ${residual} mm; bounded source rounding applied.`,
              span: command.span,
            });
          break;
        }
        if (!arc)
          error('INVALID_ARC', 'Arc endpoints do not agree with the centre/radius or quadrant.');
      }
    } else if (
      d === 1 &&
      interpolation === 1 &&
      (command.coordinates.i !== undefined || command.coordinates.j !== undefined)
    )
      error('INVALID_ARC', 'G01 cannot contain centre offsets.');
    const aperture = apertures.get(selected);
    if (region) {
      if (d === 3) error('INVALID_REGION', 'Flashes are not permitted in a region.');
      else if (d === 2) {
        finishContour();
        contour = [[x, y, 0]];
      } else if (!point || !contour.length)
        error('INVALID_REGION', 'Region drawing requires an initial move.');
      else {
        const last = contour.at(-1);
        if (last)
          contour[contour.length - 1] = [last[0], last[1], arc ? Math.tan(arc.sweep / 4) : 0];
        if (arc && Math.abs(arc.sweep) > Math.PI * 1.999999) {
          const mid = {
            x: arc.centre.x + arc.radius * Math.cos(arc.startAngle + arc.sweep / 2),
            y: arc.centre.y + arc.radius * Math.sin(arc.startAngle + arc.sweep / 2),
          };
          if (last) contour[contour.length - 1] = [last[0], last[1], Math.tan(arc.sweep / 8)];
          contour.push([mid.x, mid.y, Math.tan(arc.sweep / 8)]);
        }
        contour.push([x, y, 0]);
      }
    } else if (d !== 2) {
      if (!aperture) error('MISSING_APERTURE', 'Select a defined aperture before drawing.');
      else {
        let shape: Shape | undefined;
        if (d === 3)
          shape =
            aperture.kind === 'C'
              ? { kind: 'circle', centre: next, radius: aperture.width / 2 }
              : { kind: 'rectangle', centre: next, width: aperture.width, height: aperture.height };
        else if (!point) error('MISSING_POSITION', 'D01 requires an initial D02 position.');
        else if (aperture.kind !== 'C')
          error('UNSUPPORTED_STROKE', 'Only circular-aperture strokes are supported.');
        else if (interpolation !== 1) {
          if (arc)
            shape = {
              kind: 'arcStroke',
              centre: arc.centre,
              trackRadius: arc.radius,
              startAngle: arc.startAngle,
              sweep: arc.sweep,
              radius: aperture.width / 2,
            };
        } else
          shape =
            point.x === x && point.y === y
              ? { kind: 'circle', centre: next, radius: aperture.width / 2 }
              : { kind: 'capsule', start: point, end: next, radius: aperture.width / 2 };
        if (shape) {
          if (exposures.length >= 1000) {
            error('RESOURCE_LIMIT', 'At most 1000 exposures are supported per layer.');
            break;
          }
          exposures.push({ shape, polarity });
        }
      }
    }
    point = next;
  }
  if (!format || !units) {
    const location = parseResult.commands.at(-1)?.span;
    diagnostics.push({
      severity: 'error',
      code: 'MISSING_STATE',
      message: 'Gerber input requires FS and MO.',
      ...(location ? { span: location } : {}),
    });
  }
  let geometry: GeometryDocument | null = null;
  if (!diagnostics.some((d) => d.severity === 'error')) {
    try {
      geometry = resolveExposures(exposures);
    } catch (error) {
      diagnostics.push({
        severity: 'error',
        code: 'GEOMETRY_FAILURE',
        message: error instanceof Error ? error.message : 'Geometry resolution failed.',
      });
    }
  }
  return {
    parseResult,
    diagnostics,
    sourceUnits: units,
    geometry,
  };
}
