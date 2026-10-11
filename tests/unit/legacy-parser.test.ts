import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { parseGerber } from '@gerber-studio/gerber-parser';
import { describe, expect, it } from 'vitest';

const header = '%FSLAX36Y36*%%MOMM*%%ADD10C,2*%D10*';
describe('explicit historical syntax', () => {
  it('retains typed image parameters, raw spelling and spans', () => {
    const source =
      '%ICAS*%%ASAYBX*%%INboard*%%LNpads*%%IPNEG*%%IR90*%%MIA1B0*%%SFA2B3*%%OFA1B-2*%M00*';
    const result = parseGerber(source);
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(
      result.commands.map((c) => (c.kind === 'parameter' ? c.parameter.code : c.kind)),
    ).toEqual(['IC', 'AS', 'IN', 'LN', 'IP', 'IR', 'MI', 'SF', 'OF', 'end']);
    for (const command of result.commands)
      expect(source.slice(command.span.startOffset, command.span.endOffset)).toBe(command.raw);
    expect(
      parseGerber(source, { allowLegacySyntax: false }).diagnostics.some(
        (d) => d.severity === 'error',
      ),
    ).toBe(true);
  });
  it('recognises stops, sequence fields, explicit decimals and historical G spellings', () => {
    const result = parseGerber('%FSDAN2X36Y36*%G71*G91*G54D10*M01*N001g001x2.0y3.0d03*m0002*');
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(result.commands.find((c) => c.raw.startsWith('N001'))).toMatchObject({
      kind: 'operation',
      coordinates: { x: '2.0', y: '3.0' },
      gCodes: ['001'],
      dCode: '03',
    });
  });
  it('implements neutral/unit/notation controls and unambiguous coordinates', () => {
    const result = interpretGerber(
      '%ICAS*%%FSDAX36Y36*%G71*%ADD10C,2*%G54D10*G90*M01*G55X2.0Y3.0D03*M00*',
    );
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(result.geometry?.boundsMm).toEqual({ min: { x: 1, y: 2 }, max: { x: 3, y: 4 } });
    expect(
      interpretGerber('%FSDAX36Y36*%%MOMM*%%ADD10C,2*%D10*X2Y3D03*M02*').diagnostics.some(
        (d) => d.code === 'AMBIGUOUS_COORDINATE',
      ),
    ).toBe(true);
  });
  it('accepts omitted-axis identity image parameters from the deprecated grammar', () => {
    const result = interpretGerber(`%MI*%%SF*%%OF*%${header}X0Y0D03*M02*`);
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(result.geometry?.areaMm2).toBeCloseTo(Math.PI, 10);
    expect(result.geometry?.boundsMm).toEqual({ min: { x: -1, y: -1 }, max: { x: 1, y: 1 } });
    expect(
      parseGerber('%MI*%%SF*%%OF*%M02*', { allowLegacySyntax: false }).diagnostics.some(
        (d) => d.severity === 'error',
      ),
    ).toBe(true);
  });
  it('recognises unambiguous comment aliases without swallowing unknown numeric controls', () => {
    for (const comment of ['G4note*', 'G004note*', 'G4 123*', 'G04123*']) {
      const result = interpretGerber(`${header}${comment}X0Y0D03*M02*`);
      expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      expect(result.geometry).not.toBeNull();
    }
    for (const control of ['G40*', 'G41*', 'G42*', 'G0040*']) {
      const result = interpretGerber(`${header}${control}X0Y0D03*M02*`);
      expect(result.geometry).toBeNull();
      expect(result.diagnostics.some((d) => d.code === 'UNSUPPORTED_G_CODE')).toBe(true);
    }
  });
  it('does not broaden compatibility to arbitrary unknown transforms', () => {
    expect(interpretGerber(`%ICUNKNOWN*%${header}X0Y0D03*M02*`).geometry).toBeNull();
    expect(interpretGerber(`${header}G99X0Y0D03*M02*`).geometry).toBeNull();
  });
});
