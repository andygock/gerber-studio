import { readFileSync } from 'node:fs';
import { interpretGerber, validateInterpretationOptions } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';
import { importFiles } from '../../apps/web/import/board';
import {
  diagnosticDisplaySeverity,
  gerberOptions,
  hideDeprecationWarnings,
  isDiagnosticVisible,
  validateGerberConfiguration,
} from '../../apps/web/import/config';

describe('deprecation warning display configuration', () => {
  it('defaults to hidden, accepts false and keeps display settings out of interpreter options', () => {
    expect(hideDeprecationWarnings).toBe(true);
    expect(validateGerberConfiguration({}).hideDeprecationWarnings).toBe(true);
    const configured = validateGerberConfiguration({ hideDeprecationWarnings: false });
    expect(configured.hideDeprecationWarnings).toBe(false);
    expect(configured.gerberOptions).not.toHaveProperty('hideDeprecationWarnings');
    expect(() => validateGerberConfiguration({ hideDeprecationWarnings: 'true' })).toThrow();
    expect(() => validateGerberConfiguration({ hideDeprecationWarning: true })).toThrow('Unknown');
  });
  it('hides only known deprecation warnings and always shows errors', () => {
    for (const code of [
      'LEGACY_SYNTAX',
      'LEGACY_FORMAT',
      'LEGACY_ATTRIBUTE',
      'LEGACY_RECTANGULAR_STROKE',
      'APERTURE_REASSIGNMENT',
      'MACRO_VARIABLE_REASSIGNMENT',
    ]) {
      const warning = { severity: 'warning', code, message: 'Deprecated' } as const;
      expect(isDiagnosticVisible(warning)).toBe(false);
      expect(isDiagnosticVisible(warning, false)).toBe(true);
      expect(isDiagnosticVisible({ ...warning, severity: 'error' })).toBe(true);
    }
    for (const code of ['CHECKSUM_MISMATCH', 'FUTURE_WARNING'])
      expect(isDiagnosticVisible({ severity: 'warning', code, message: 'Keep visible' })).toBe(
        true,
      );
  });

  it('shows accepted import recoveries as notes only and keeps errors visible', () => {
    for (const code of [
      'ARC_ROUNDING',
      'ARC_QUADRANT_ROUNDING',
      'FIELD_ORDER',
      'LEGACY_MACRO_OUTLINE_NOOP',
      'LEGACY_MACRO_OUTLINE_RETRACE',
      'LEGACY_REGION_NOOP',
      'LEGACY_REGION_RETRACE',
      'STANDARD_GERBER_CONTEXT',
    ]) {
      const warning = { severity: 'warning', code, message: 'Import note' } as const;
      expect(diagnosticDisplaySeverity(warning)).toBe('info');
      expect(isDiagnosticVisible(warning)).toBe(false);
      expect(isDiagnosticVisible(warning, false)).toBe(false);
      expect(isDiagnosticVisible({ ...warning, severity: 'error' })).toBe(true);
    }
    expect(
      isDiagnosticVisible({ severity: 'error', code: 'INVALID_ARC', message: 'Rejected' }),
    ).toBe(true);
  });
});

const source = readFileSync('tests/fixtures/legacy/l001.gbr', 'utf8');
describe('configured macro reassignment', () => {
  it('defaults to allowed and evaluates each RHS before replacing the prior value', () => {
    const expected = JSON.parse(readFileSync('tests/fixtures/legacy/l001.json', 'utf8'));
    const result = interpretGerber(source);
    expect(result.geometry?.areaMm2).toBeCloseTo(expected.area_mm2, 10);
    expect(result.geometry?.boundsMm).toEqual({ min: { x: 1, y: 0 }, max: { x: 9, y: 8 } });
    expect(result.diagnostics.filter((d) => d.code === 'MACRO_VARIABLE_REASSIGNMENT')).toHaveLength(
      2,
    );
    for (const warning of result.diagnostics.filter(
      (d) => d.code === 'MACRO_VARIABLE_REASSIGNMENT',
    )) {
      expect(warning.span).toBeDefined();
      expect(source.slice(warning.span?.startOffset, warning.span?.endOffset)).toContain('$1=');
    }
  });
  it('false restores rejection, for supplied modifiers and previously assigned locals', () => {
    for (const body of [
      source,
      source.replace('Mutable,2', 'Mutable').replace('$1=$1+2', '$1=4'),
    ]) {
      const result = interpretGerber(body, { allowMacroVariableReassignment: false });
      expect(result.geometry).toBeNull();
      expect(
        result.diagnostics.some((d) =>
          d.message.includes('allowMacroVariableReassignment is false'),
        ),
      ).toBe(true);
    }
    expect(interpretGerber(source).geometry).not.toBeNull();
  });
  it('keeps exact large variable identities during reassignment', () => {
    const result = interpretGerber(
      '%FSLAX36Y36*%%MOMM*%%AMLarge*$9007199254740992=1*$9007199254740993=4*$9007199254740992=$9007199254740992+1*1,1,$9007199254740992,0,0*%%ADD10Large*%D10*X0Y0D03*M02*',
    );
    expect(result.geometry?.areaMm2).toBeCloseTo(Math.PI, 10);
  });
  it('uses the file configuration for direct import and accepts Gerber text regardless of .txt', async () => {
    expect(gerberOptions.allowMacroVariableReassignment).toBe(true);
    const layers = await importFiles(
      [{ name: 'solder-paste.txt', size: source.length, text: async () => source }],
      () => 'paste',
    );
    expect(layers[0]?.state).toBe('ready');
    expect(layers[0]?.geometry?.areaMm2).toBeCloseTo(16 * Math.PI, 10);
    const bad = await importFiles(
      [{ name: 'notes.txt', size: 5, text: async () => 'notes' }],
      () => 'notes',
    );
    expect(bad[0]?.state).toBe('error');
  });
  it('validates JSON-file contexts without relying on compile-time literal types', () => {
    const facts = JSON.parse(readFileSync('tests/fixtures/legacy/l024.json', 'utf8'));
    expect(validateInterpretationOptions(facts.options).standardGerber?.format.x).toEqual([2, 3]);
    expect(() => validateInterpretationOptions({ allowMacroVariableReassignement: false })).toThrow(
      'Unknown',
    );
    expect(() => validateInterpretationOptions({ standardGerber: false })).toThrow();
  });
  it('rejects malformed configuration instead of weakening flags or guessing extents', () => {
    expect(() =>
      validateInterpretationOptions({ allowMacroVariableReassignment: 'yes' }),
    ).toThrow();
    expect(
      interpretGerber(source, { allowMacroVariableReassignment: 'yes' } as never).geometry,
    ).toBeNull();
    expect(() =>
      validateInterpretationOptions({
        negativeImageBoundsMm: { min: { x: 1, y: 0 }, max: { x: 0, y: 1 } },
      }),
    ).toThrow();
    expect(() =>
      validateInterpretationOptions({
        standardGerber: { units: 'mm', format: { x: [2, 3] }, apertures: {} },
      } as never),
    ).toThrow();
  });
});
