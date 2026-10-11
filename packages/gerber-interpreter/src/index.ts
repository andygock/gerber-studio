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
  type MacroStatement,
  parseGerber,
  type SourceSpan,
} from '@gerber-studio/gerber-parser';
import type { PointMm } from '@gerber-studio/shared';

import {
  type Aperture,
  type Attributes,
  flashAperture,
  identity,
  macroAperture,
  type ObjectMetadata,
  standardAperture,
  type Transform,
  transformShape,
} from './apertures.js';

import { type InterpretationOptions, validateInterpretationOptions } from './options.js';

export {
  type CoordinateFormat,
  type InterpretationOptions,
  validateInterpretationOptions,
} from './options.js';

export interface Interpretation {
  readonly parseResult: GerberParseResult;
  readonly diagnostics: readonly GerberDiagnostic[];
  readonly sourceUnits: 'mm' | 'in' | null;
  readonly geometry: GeometryDocument | null;
  readonly fileAttributes: Attributes;
  readonly objects: readonly ObjectMetadata[];
}
export function interpretGerber(
  source: GerberSource,
  options: InterpretationOptions = {},
): Interpretation {
  const parseResult = parseGerber(source, {
    maxSourceLength: 1_000_000,
    maxCommands: 20_000,
    allowLegacySyntax: options.allowLegacySyntax !== false,
  });
  const diagnostics = [...parseResult.diagnostics];
  try {
    validateInterpretationOptions(options);
  } catch (cause) {
    diagnostics.push({
      severity: 'error',
      code: 'INVALID_CONFIGURATION',
      message: cause instanceof Error ? cause.message : 'Invalid configuration.',
    });
  }
  const fail = (code: string, message: string, span: SourceSpan) =>
    diagnostics.push({ severity: 'error', code, message, span });
  let units: 'mm' | 'in' | null = null;
  let format: {
    x: readonly [number, number];
    y: readonly [number, number];
    zeroSuppression: 'leading' | 'trailing' | 'none';
    notation: 'absolute' | 'incremental';
  } | null = null;
  const apertures = new Map<number, Aperture>();
  const macros = new Map<string, readonly MacroStatement[]>();
  const fileAttributes = new Map<string, readonly string[]>(),
    apertureAttributes = new Map<string, readonly string[]>(),
    objectAttributes = new Map<string, readonly string[]>();
  const snapshot = (map: ReadonlyMap<string, readonly string[]>): Attributes =>
    Object.freeze(
      Object.fromEntries([...map].map(([name, fields]) => [name, Object.freeze([...fields])])),
    );
  const objects: ObjectMetadata[] = [];
  const frames: {
    kind: 'AB' | 'SR';
    operations: Exposure[];
    objects: ObjectMetadata[];
    aperture?: number;
    repeat?: { xCount: number; yCount: number; xStep: number; yStep: number };
  }[] = [];
  let transform: Transform = identity;
  const append = (operations: readonly Exposure[], records: readonly ObjectMetadata[]) => {
    const frame = frames.at(-1),
      target = frame?.operations ?? exposures;
    if (target.length + operations.length > 1000)
      throw new Error('Expanded exposure limit exceeded (1000).');
    target.push(...operations);
    (frame?.objects ?? objects).push(...records);
  };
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
    const metadata = (aperture: number | null): ObjectMetadata => {
      const definition = aperture === null ? undefined : apertures.get(aperture);
      return Object.freeze({
        span: command.span,
        polarity,
        aperture,
        apertureAttributes:
          aperture === null
            ? snapshot(apertureAttributes)
            : (apertures.get(aperture)?.attributes ?? {}),
        objectAttributes: snapshot(objectAttributes),
        ...(definition?.blockMetadata ? { contained: definition.blockMetadata } : {}),
      });
    };
    if (command.kind === 'parameter') {
      const p = command.parameter;
      try {
        if (p.code === 'FS') {
          if (format) error('FORMAT_REDEFINED', 'Coordinate format cannot change within a file.');
          format = p;
        } else if (p.code === 'MO') {
          if (units) error('UNITS_REDEFINED', 'Units cannot change within a file.');
          units = p.units;
        } else if (p.code === 'IC' || p.code === 'AS' || p.code === 'IN' || p.code === 'LN') {
          // Historical naming/device parameters do not alter exchanged artwork.
          if (p.code === 'IN' || p.code === 'LN') fileAttributes.set(`Legacy.${p.code}`, [p.name]);
        } else if (p.code === 'IP' && p.polarity === 'positive') {
          // Positive image polarity is the default.
        } else if (p.code === 'OF' && p.a === 0 && p.b === 0) {
          // Identity offset is safe before non-zero image transforms are implemented.
        } else if (['IP', 'IR', 'MI', 'SF', 'OF'].includes(p.code)) {
          throw new Error(`Legacy ${p.code} geometry has not yet been implemented.`);
        } else if (p.code === 'AM') {
          if (macros.has(p.name)) throw new Error('Macro name already defined.');
          macros.set(p.name, p.statements);
        } else if (p.code === 'AD') {
          if (
            ['C', 'R', 'O', 'P'].includes(p.template) &&
            p.modifiers.length > (p.template === 'C' ? 2 : p.template === 'P' ? 4 : 3)
          )
            throw new Error('Legacy rectangular holes have not yet been implemented.');
          const number = Number(p.aperture),
            values = p.modifiers.map(Number);
          if (
            !units ||
            number < 10 ||
            apertures.has(number) ||
            values.some((v) => !Number.isFinite(v))
          )
            throw new Error('Require unique aperture D10+ after MO.');
          const scale = units === 'in' ? 25.4 : 1,
            attributes = snapshot(apertureAttributes),
            macro = macros.get(p.template);
          apertures.set(
            number,
            macro
              ? macroAperture(
                  macro,
                  values,
                  scale,
                  attributes,
                  options.allowMacroVariableReassignment !== false,
                  (span) =>
                    diagnostics.push({
                      severity: 'warning',
                      code: 'MACRO_VARIABLE_REASSIGNMENT',
                      message: 'Historical macro variable reassignment allowed by configuration.',
                      span,
                    }),
                )
              : standardAperture(p.template, values, scale, attributes),
          );
        } else if (p.code === 'LP') {
          if (region) throw new Error('Polarity cannot change within a region.');
          polarity = p.polarity;
        } else if (p.code === 'LM') transform = { ...transform, mirror: p.mirror };
        else if (p.code === 'LR') transform = { ...transform, rotation: p.value % 360 };
        else if (p.code === 'LS') {
          if (!(p.value > 0) || p.value > 10000)
            throw new Error('Scale must be positive and at most 10000.');
          transform = { ...transform, scale: p.value };
        } else if (p.code === 'AB') {
          if (p.action === 'open') {
            const number = Number(p.aperture);
            if (
              frames.length >= 16 ||
              apertures.has(number) ||
              frames.some((f) => f.kind === 'AB' && f.aperture === number)
            )
              throw new Error('Invalid duplicate or deeply nested aperture block.');
            frames.push({ kind: 'AB', aperture: number, operations: [], objects: [] });
            point = null;
          } else {
            const frame = frames.at(-1);
            if (frame?.kind !== 'AB' || frame.aperture === undefined)
              throw new Error('AB closing without matching opening.');
            frames.pop();
            apertures.set(frame.aperture, {
              block: frame.operations,
              blockMetadata: Object.freeze(frame.objects),
              attributes: snapshot(apertureAttributes),
              cache: new Map(),
            });
            point = null;
          }
        } else if (p.code === 'SR') {
          if (p.repeat) {
            if (
              !units ||
              frames.some((f) => f.kind === 'SR' || f.kind === 'AB') ||
              p.repeat.xCount * p.repeat.yCount > 1000
            )
              throw new Error('Invalid or excessive repeat block.');
            const scale = units === 'in' ? 25.4 : 1;
            frames.push({
              kind: 'SR',
              operations: [],
              objects: [],
              repeat: {
                xCount: p.repeat.xCount,
                yCount: p.repeat.yCount,
                xStep: Number(p.repeat.xStep) * scale,
                yStep: Number(p.repeat.yStep) * scale,
              },
            });
          } else {
            const frame = frames.at(-1);
            if (frame?.kind !== 'SR' || !frame.repeat)
              throw new Error('SR closing without opening.');
            frames.pop();
            const repeat = frame.repeat;
            if (repeat.xCount * repeat.yCount * frame.operations.length > 1000)
              throw new Error('Expanded repeat exceeds 1000 exposures.');
            // Preserve each block's drawing order; Y copies precede X copies.
            for (let x = 0; x < repeat.xCount; x++)
              for (let y = 0; y < repeat.yCount; y++)
                append(
                  frame.operations.map((e) => ({
                    ...e,
                    shape: transformShape(e.shape, identity, {
                      x: x * repeat.xStep,
                      y: y * repeat.yStep,
                    }),
                  })),
                  frame.objects,
                );
            point = null;
          }
        } else if (p.code === 'TF' || p.code === 'TA' || p.code === 'TO' || p.code === 'TD') {
          if (region) throw new Error('Attribute commands cannot occur inside a region.');
          if (p.code === 'TD') {
            if (p.fields.length) throw new Error('TD accepts a name or an empty body.');
            if (p.name) {
              apertureAttributes.delete(p.name);
              objectAttributes.delete(p.name);
            } else {
              apertureAttributes.clear();
              objectAttributes.clear();
            }
          } else {
            const map =
              p.code === 'TF'
                ? fileAttributes
                : p.code === 'TA'
                  ? apertureAttributes
                  : objectAttributes;
            if (
              [fileAttributes, apertureAttributes, objectAttributes].some(
                (domain) => domain !== map && domain.has(p.name),
              )
            )
              throw new Error('Attribute names must be unique across TF, TA and TO domains.');
            if (p.code === 'TF' && map.has(p.name))
              throw new Error('File attributes are immutable.');
            if (map.size >= 1000 && !map.has(p.name))
              throw new Error('Attribute dictionary limit exceeded.');
            map.set(p.name, Object.freeze([...p.fields]));
          }
        }
      } catch (cause) {
        error(
          p.code === 'AD' ? 'UNSUPPORTED_APERTURE' : 'INVALID_ADVANCED_STATE',
          cause instanceof Error ? cause.message : 'Invalid advanced state.',
        );
      }
      continue;
    }
    if (command.kind !== 'operation') continue;
    for (const raw of command.gCodes) {
      const g = Number(raw);
      if ([1, 2, 3].includes(g)) interpolation = g;
      else if (g === 54 || g === 55) continue;
      else if (g === 70 || g === 71) units = g === 70 ? 'in' : 'mm';
      else if (g === 90 || g === 91) {
        if (format) format = { ...format, notation: g === 90 ? 'absolute' : 'incremental' };
        else
          error(
            'MISSING_STATE',
            'G90/G91 requires a coordinate format or Standard Gerber context.',
          );
      } else if (g === 74 || g === 75) quadrant = g;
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
          else {
            try {
              append([{ shape: { kind: 'region', contours: region }, polarity }], [metadata(null)]);
            } catch (cause) {
              error(
                'RESOURCE_LIMIT',
                cause instanceof Error ? cause.message : 'Exposure limit exceeded.',
              );
            }
          }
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
      if (!raw.includes('.') && digits.length > integer + decimal) {
        error('COORDINATE_OVERFLOW', `${axis.toUpperCase()} exceeds FS width.`);
        return null;
      }
      if (raw.includes('.')) {
        const value = Number(raw) * (units === 'in' ? 25.4 : 1);
        const result =
          !offset && activeFormat.notation === 'incremental' ? (point?.[axis] ?? 0) + value : value;
        if (!Number.isFinite(result) || Math.abs(result) > 100000) {
          error('COORDINATE_OVERFLOW', 'Coordinate exceeds 100000 mm.');
          return null;
        }
        return result;
      }
      if (activeFormat.zeroSuppression === 'none' && digits.length !== integer + decimal) {
        error(
          'AMBIGUOUS_COORDINATE',
          'No-suppression integer coordinate must have the full FS width.',
        );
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
        if (d === 3) {
          try {
            append(flashAperture(aperture, transform, next, polarity), [metadata(selected)]);
          } catch (cause) {
            error(
              cause instanceof Error && /limit|exceed/i.test(cause.message)
                ? 'RESOURCE_LIMIT'
                : 'APERTURE_FAILURE',
              cause instanceof Error ? cause.message : 'Flash failed.',
            );
          }
        } else if (!point) error('MISSING_POSITION', 'D01 requires an initial D02 position.');
        else if (aperture.strokeRadius === undefined)
          error(
            'UNSUPPORTED_STROKE',
            'Ucamco 2026.05 permits only solid standard circular apertures for D01.',
          );
        else if (interpolation !== 1) {
          if (arc)
            shape = {
              kind: 'arcStroke',
              centre: arc.centre,
              trackRadius: arc.radius,
              startAngle: arc.startAngle,
              sweep: arc.sweep,
              radius: aperture.strokeRadius * transform.scale,
            };
        } else
          shape =
            point.x === x && point.y === y
              ? { kind: 'circle', centre: next, radius: aperture.strokeRadius * transform.scale }
              : {
                  kind: 'capsule',
                  start: point,
                  end: next,
                  radius: aperture.strokeRadius * transform.scale,
                };
        if (shape) {
          try {
            append([{ shape, polarity }], [metadata(selected)]);
          } catch (cause) {
            error(
              'RESOURCE_LIMIT',
              cause instanceof Error ? cause.message : 'Exposure limit exceeded.',
            );
            break;
          }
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
  if (frames.length)
    diagnostics.push({
      severity: 'error',
      code: 'UNCLOSED_BLOCK',
      message: 'Legacy implicit repeat closure has not yet been implemented.',
    });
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
    fileAttributes: snapshot(fileAttributes),
    objects: Object.freeze(objects),
  };
}
