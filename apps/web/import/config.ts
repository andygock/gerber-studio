import {
  type InterpretationOptions,
  validateInterpretationOptions,
} from '@gerber-studio/gerber-interpreter';
import type { GerberDiagnostic } from '@gerber-studio/gerber-parser';
import configuration from '../../../gerber.config.json';

// Separate presentation policy from interpreter options and validate once for both UI and Worker bundles.
export function validateGerberConfiguration(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Gerber configuration must be an object.');
  const { hideDeprecationWarnings = true, ...options } = input as Record<string, unknown>;
  if (typeof hideDeprecationWarnings !== 'boolean')
    throw new Error('hideDeprecationWarnings must be a boolean.');
  return { hideDeprecationWarnings, gerberOptions: validateInterpretationOptions(options) };
}

const appConfiguration = validateGerberConfiguration(configuration);

/** Bundled into both import paths; edit the root file then rebuild/restart the app. */
export const gerberOptions: InterpretationOptions = appConfiguration.gerberOptions;
export const hideDeprecationWarnings = appConfiguration.hideDeprecationWarnings;

const deprecationCodes = new Set([
  'LEGACY_SYNTAX',
  'LEGACY_FORMAT',
  'LEGACY_ATTRIBUTE',
  'LEGACY_RECTANGULAR_STROKE',
  'APERTURE_REASSIGNMENT',
  'MACRO_VARIABLE_REASSIGNMENT',
]);

/** Filter presentation only: reports retain diagnostics and errors always remain visible. */
export function isDiagnosticVisible(
  diagnostic: GerberDiagnostic,
  hide = hideDeprecationWarnings,
): boolean {
  return !hide || diagnostic.severity !== 'warning' || !deprecationCodes.has(diagnostic.code);
}
