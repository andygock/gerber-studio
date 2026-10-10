import {
  type GeometryDocument,
  overlaps,
  resolveShapes,
  type Shape,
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
  const shapes: Shape[] = [];
  for (const command of parseResult.commands) {
    const error = (code: string, message: string) => fail(code, message, command.span);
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
      } else if (p.code !== 'LP' || p.polarity !== 'dark')
        error('UNSUPPORTED_GEOMETRY', `${p.code} geometry is not supported in this milestone.`);
      continue;
    }
    if (command.kind !== 'operation') continue;
    if (
      command.gCodes.some((code) => Number(code) !== 1) ||
      command.coordinates.i !== undefined ||
      command.coordinates.j !== undefined
    ) {
      error(
        'UNSUPPORTED_INTERPOLATION',
        'Only G01 linear interpolation is supported; arcs and regions require M03.',
      );
      continue;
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
    const decode = (raw: string | undefined, axis: 'x' | 'y'): number | null => {
      if (raw === undefined)
        return point?.[axis] ?? (activeFormat.notation === 'incremental' ? 0 : null);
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
      const result = activeFormat.notation === 'incremental' ? (point?.[axis] ?? 0) + value : value;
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
    const aperture = apertures.get(selected);
    if (d !== 2) {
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
        else
          shape =
            point.x === x && point.y === y
              ? { kind: 'circle', centre: next, radius: aperture.width / 2 }
              : { kind: 'capsule', start: point, end: next, radius: aperture.width / 2 };
        if (shape) {
          if (shapes.length >= 1000) {
            error(
              'RESOURCE_LIMIT',
              'At most 1000 disjoint shapes are supported per layer before worker processing.',
            );
            break;
          }
          if (shapes.some((existing) => overlaps(existing, shape)))
            error(
              'UNRESOLVED_OVERLAP',
              'Potentially touching/overlapping artwork requires M03 boundary resolution.',
            );
          shapes.push(shape);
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
  return {
    parseResult,
    diagnostics,
    sourceUnits: units,
    geometry: diagnostics.some((d) => d.severity === 'error') ? null : resolveShapes(shapes),
  };
}
