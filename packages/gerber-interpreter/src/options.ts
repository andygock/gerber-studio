import { INTEGER_SCALE, MAX_SCALED_COORDINATE } from '@gerber-studio/geometry';
import type { BoundsMm } from '@gerber-studio/shared';

export interface CoordinateFormat {
  readonly zeroSuppression: 'leading' | 'trailing' | 'none';
  readonly notation: 'absolute' | 'incremental';
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
}
// Portable defaults mirror gerber.config.ts; app callers explicitly pass its validated values.
// Packages never import the application configuration or mutate process-wide limits.
export const defaultInterpretationLimits = {
  maxSourceLength: 1_000_000,
  maxCommands: 40_000,
  maxDiagnostics: 1_000,
  maxRegionVertices: 20_000,
  maxGeometryVertices: 200_000,
  maxMacroPrimitives: 1_000,
  maxMoireOperations: 998,
  maxCoordinateMm: 100_000,
} as const;

export interface InterpretationOptions {
  // Resource budgets supplied by the app config or by standalone callers; omitted values use defaults.
  readonly maxSourceLength?: number;
  readonly maxCommands?: number;
  readonly maxDiagnostics?: number;
  readonly maxRegionVertices?: number;
  readonly maxGeometryVertices?: number;
  readonly maxMacroPrimitives?: number;
  readonly maxMoireOperations?: number;
  readonly maxCoordinateMm?: number;

  readonly maxExpandedExposures?: number;
  /** Project admission budget for intrinsic source-arc fuzziness, in physical millimetres. */
  readonly maxArcDeviationMm?: number;
  readonly allowLegacySyntax?: boolean;
  readonly allowMacroVariableReassignment?: boolean;
  readonly negativeImageBoundsMm?: BoundsMm | null;
  readonly standardGerber?: {
    readonly units: 'mm' | 'in';
    readonly format: CoordinateFormat;
    readonly apertures: Readonly<
      Record<
        string,
        {
          readonly template: 'C' | 'R' | 'O' | 'P';
          readonly modifiers: readonly number[];
        }
      >
    >;
  } | null;
}

/** Validate file-supplied options as well as JS callers; never guess missing physical context. */
export function validateInterpretationOptions(input: unknown): InterpretationOptions {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Gerber configuration must be an object.');
  const options = input as InterpretationOptions;
  for (const key of Object.keys(options))
    if (
      ![
        ...Object.keys(defaultInterpretationLimits),
        'maxExpandedExposures',
        'maxArcDeviationMm',
        'allowLegacySyntax',
        'allowMacroVariableReassignment',
        'negativeImageBoundsMm',
        'standardGerber',
      ].includes(key)
    )
      throw new Error(`Unknown Gerber configuration option: ${key}.`);
  for (const key of Object.keys(
    defaultInterpretationLimits,
  ) as (keyof typeof defaultInterpretationLimits)[]) {
    const value = options[key];
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 1))
      throw new Error(`${key} must be a positive safe integer.`);
  }
  // This is the immutable clipping arithmetic envelope, not a configurable resource budget.
  if (
    (options.maxCoordinateMm ?? defaultInterpretationLimits.maxCoordinateMm) >
    MAX_SCALED_COORDINATE / INTEGER_SCALE
  )
    throw new Error('maxCoordinateMm exceeds the safe integer clipping range.');
  if (
    options.maxExpandedExposures !== undefined &&
    (!Number.isSafeInteger(options.maxExpandedExposures) || options.maxExpandedExposures < 1)
  )
    throw new Error('maxExpandedExposures must be a positive safe integer.');
  if (
    options.maxArcDeviationMm !== undefined &&
    (!Number.isFinite(options.maxArcDeviationMm) ||
      options.maxArcDeviationMm < 0 ||
      options.maxArcDeviationMm > 1)
  )
    throw new Error('maxArcDeviationMm must be a finite number between 0 and 1 mm.');
  for (const value of [options.allowLegacySyntax, options.allowMacroVariableReassignment])
    if (value !== undefined && typeof value !== 'boolean')
      throw new Error('Compatibility flags must be booleans.');
  const bounds = options.negativeImageBoundsMm;
  if (
    bounds !== undefined &&
    bounds !== null &&
    (typeof bounds !== 'object' || Array.isArray(bounds))
  )
    throw new Error('negativeImageBoundsMm must be an object or null.');
  if (
    bounds &&
    (!bounds.min ||
      !bounds.max ||
      ![bounds.min.x, bounds.min.y, bounds.max.x, bounds.max.y].every(
        (v) =>
          Number.isFinite(v) &&
          Math.abs(v) <= (options.maxCoordinateMm ?? defaultInterpretationLimits.maxCoordinateMm),
      ) ||
      bounds.min.x >= bounds.max.x ||
      bounds.min.y >= bounds.max.y)
  )
    throw new Error(
      `negativeImageBoundsMm requires finite ordered min/max coordinates within ±${options.maxCoordinateMm ?? defaultInterpretationLimits.maxCoordinateMm} mm.`,
    );
  const standard = options.standardGerber;
  if (
    standard !== undefined &&
    standard !== null &&
    (typeof standard !== 'object' || Array.isArray(standard))
  )
    throw new Error('standardGerber must be an object or null.');
  if (standard) {
    const format = standard.format;
    if (
      !['mm', 'in'].includes(standard.units) ||
      !format ||
      !['leading', 'trailing', 'none'].includes(format.zeroSuppression) ||
      !['absolute', 'incremental'].includes(format.notation) ||
      ![format.x, format.y].every(
        (axis) =>
          Array.isArray(axis) &&
          axis.length === 2 &&
          Number.isInteger(axis[0]) &&
          axis[0] >= 1 &&
          axis[0] <= 6 &&
          Number.isInteger(axis[1]) &&
          axis[1] >= 0 &&
          axis[1] <= 6,
      )
    )
      throw new Error('standardGerber requires units and an explicit valid coordinate format.');
    if (
      !standard.apertures ||
      typeof standard.apertures !== 'object' ||
      Array.isArray(standard.apertures) ||
      Object.keys(standard.apertures).length > 1000
    )
      throw new Error('External aperture wheel is missing or exceeds 1000 definitions.');
    for (const [id, aperture] of Object.entries(standard.apertures))
      if (
        !/^\d+$/.test(id) ||
        Number(id) < 10 ||
        Number(id) > 2147483647 ||
        !aperture ||
        !['C', 'R', 'O', 'P'].includes(aperture.template) ||
        !Array.isArray(aperture.modifiers) ||
        !aperture.modifiers.every(Number.isFinite)
      )
        throw new Error(
          'External aperture wheel requires D10+ identifiers, standard templates and finite modifiers.',
        );
  }
  return options;
}
