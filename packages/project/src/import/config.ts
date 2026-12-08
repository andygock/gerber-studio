import {
  defaultInterpretationLimits,
  validateInterpretationOptions,
} from '@gerber-studio/gerber-interpreter';
import type { GerberDiagnostic } from '@gerber-studio/gerber-parser';
import configuration from '../generated/gerber-config.js';

export const maxImportWorkers = 8;

// Separate app policy from interpreter options and validate once for both UI and Worker bundles.
export function validateGerberConfiguration(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Gerber configuration must be an object.');
  const {
    hideDeprecationWarnings = true,
    stencilChecksUseGeometryTolerance = false,
    imports,
    zip,
    project,
    ...options
  } = input as Record<string, unknown>;
  // Validate app-only transport policy here; standalone interpretation never knows about files/ZIPs.
  const group = <T extends Record<string, number>>(
    name: string,
    value: unknown,
    defaults: T,
  ): T => {
    if (value === undefined) return Object.freeze({ ...defaults });
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error(`${name} must be an object.`);
    for (const key of Object.keys(value))
      if (!Object.hasOwn(defaults, key)) throw new Error(`Unknown ${name} limit: ${key}.`);
    const resolved = { ...defaults, ...value } as T;
    for (const [key, limit] of Object.entries(resolved))
      if (!Number.isSafeInteger(limit) || limit < 1)
        throw new Error(`${name}.${key} must be a positive safe integer.`);
    return Object.freeze(resolved);
  };
  const importLimits = group('imports', imports, configuration.imports);
  if (importLimits.workers > maxImportWorkers)
    throw new Error(`imports.workers must be between 1 and ${maxImportWorkers}.`);
  const zipLimits = group('zip', zip, configuration.zip);
  const projectLimits = group('project', project, configuration.project);
  if (typeof hideDeprecationWarnings !== 'boolean')
    throw new Error('hideDeprecationWarnings must be a boolean.');
  if (typeof stencilChecksUseGeometryTolerance !== 'boolean')
    throw new Error('stencilChecksUseGeometryTolerance must be a boolean.');
  return {
    hideDeprecationWarnings,
    stencilChecksUseGeometryTolerance,
    gerberOptions: Object.freeze({
      ...defaultInterpretationLimits,
      ...validateInterpretationOptions(options),
    }),
    importLimits,
    zipLimits,
    projectLimits,
  };
}

// One immutable policy per bundle; both UI and Workers import this boundary.
const appConfiguration = validateGerberConfiguration(configuration);

/** Bundled into both import paths; edit the root file then rebuild/restart the app. */
export const gerberOptions = appConfiguration.gerberOptions;
export const importLimits = appConfiguration.importLimits;

export function artworkBatchByteLimit(files: readonly { name: string }[]): number {
  return files.some(({ name }) => /\.svg$/i.test(name))
    ? Math.max(importLimits.totalBytes, importLimits.svgBytes)
    : importLimits.totalBytes;
}

export const zipLimits = appConfiguration.zipLimits;
export const projectLimits = appConfiguration.projectLimits;
export const hideDeprecationWarnings = appConfiguration.hideDeprecationWarnings;
export const stencilChecksUseGeometryTolerance = appConfiguration.stencilChecksUseGeometryTolerance;

const deprecationCodes = new Set([
  'LEGACY_SYNTAX',
  'LEGACY_FORMAT',
  'LEGACY_ATTRIBUTE',
  'LEGACY_RECTANGULAR_STROKE',
  'APERTURE_REASSIGNMENT',
  'MACRO_VARIABLE_REASSIGNMENT',
]);

// These diagnostics describe successful interpretation and need no action during import.
const importNoteCodes = new Set([
  'ARC_ROUNDING',
  'ARC_QUADRANT_ROUNDING',
  'FIELD_ORDER',
  'LEGACY_MACRO_OUTLINE_NOOP',
  'LEGACY_MACRO_OUTLINE_RETRACE',
  'LEGACY_REGION_NOOP',
  'LEGACY_REGION_RETRACE',
  'STANDARD_GERBER_CONTEXT',
]);

export function diagnosticDisplaySeverity(
  diagnostic: GerberDiagnostic,
): GerberDiagnostic['severity'] {
  return diagnostic.severity === 'warning' && importNoteCodes.has(diagnostic.code)
    ? 'info'
    : diagnostic.severity;
}

/** Filter presentation only: reports retain diagnostics and errors always remain visible. */
export function isDiagnosticVisible(
  diagnostic: GerberDiagnostic,
  hide = hideDeprecationWarnings,
): boolean {
  const severity = diagnosticDisplaySeverity(diagnostic);
  return (
    severity === 'error' ||
    (severity === 'warning' && (!hide || !deprecationCodes.has(diagnostic.code)))
  );
}
