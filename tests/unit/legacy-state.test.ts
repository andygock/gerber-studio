import { readFileSync } from 'node:fs';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';

const header = '%FSLAX36Y36*%%MOMM*%%ADD10C,1*%D10*';
describe('legacy physical state and fail-closed context', () => {
  it('requires an explicit frame for IPNEG and crops all restorations to it', () => {
    const source = readFileSync('tests/fixtures/legacy/l022.gbr', 'utf8');
    expect(
      interpretGerber(source).diagnostics.some((d) => d.code === 'NEGATIVE_IMAGE_BOUNDS_REQUIRED'),
    ).toBe(true);
    const frame = { min: { x: -5, y: -5 }, max: { x: 5, y: 5 } };
    const restored = interpretGerber(`${header}%IPNEG*%X0Y0D03*%LPC*%X20000000Y0D03*M02*`, {
      negativeImageBoundsMm: frame,
    });
    expect(restored.geometry?.boundsMm).toEqual(frame);
    expect(restored.geometry?.areaMm2).toBeCloseTo(100 - Math.PI / 4, 9);
    expect(
      interpretGerber(`%IPNEG*%${header}%LPC*%X0Y0D03*M02*`, { negativeImageBoundsMm: frame })
        .geometry,
    ).toBeNull();
  });
  it('allows legacy notation controls before the format declaration', () => {
    const result = interpretGerber(`G90*${header}X0Y0D03*M02*`);
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(result.geometry?.areaMm2).toBeCloseTo(Math.PI / 4, 10);
  });
  it('requires explicit external units/format/apertures for Standard Gerber', () => {
    const result = interpretGerber(readFileSync('tests/fixtures/legacy/l024.gbr', 'utf8'));
    expect(result.geometry).toBeNull();
    expect(result.diagnostics.some((d) => d.message.includes('standardGerber'))).toBe(true);
  });
  it.each(['X0Y0D02*X1000000*', 'X0Y0D03*X1000000*', 'X0Y0D02*D01*D10*X1000000*'])(
    'clears deprecated D01 modality on any other D code: %s',
    (body) => {
      expect(
        interpretGerber(`${header}${body}M02*`).diagnostics.some(
          (d) => d.code === 'INVALID_OPERATION',
        ),
      ).toBe(true);
    },
  );
  it('supports modal D01 and keeps incremental omitted-axis displacement zero', () => {
    const result = interpretGerber(`${header}G91*X0Y0D02*X1000000Y0D01*X1000000*M02*`);
    expect(result.geometry?.boundsMm?.max.x).toBe(2.5);
    expect(Math.abs((result.geometry?.areaMm2 ?? 0) - (2 + Math.PI / 4))).toBeLessThan(0.02);
  });
  it('maps arc direction under MI and leaves aperture-block local geometry unscaled', () => {
    const reflected = interpretGerber(
      `%MIA1B0*%${header}G75*X4000000Y0D02*G03X0Y4000000I-4000000J0D01*M02*`,
    );
    expect(reflected.geometry?.boundsMm?.min.x).toBeCloseTo(-4.5, 10);
    expect(reflected.geometry?.boundsMm?.min.y).toBeCloseTo(-0.5, 10);
    expect(reflected.geometry?.boundsMm?.max.x).toBeCloseTo(0.5, 10);
    expect(reflected.geometry?.boundsMm?.max.y).toBeCloseTo(4.5, 10);
    const block = interpretGerber(
      `%MIA1B0*%%SFA2B3*%${header}%ABD11*%X1000000Y2000000D03*%AB*%D11*X2000000Y3000000D03*M02*`,
    );
    expect(block.geometry?.boundsMm).toEqual({
      min: { x: -3.5, y: 10.5 },
      max: { x: -2.5, y: 11.5 },
    });
  });
  it('retains and warns about obsolete attribute values', () => {
    const result = interpretGerber(
      `${header}%TA.AperFunction,Drawing*%%ADD11C,2*%D11*X0Y0D03*M02*`,
    );
    expect(result.objects[0]?.apertureAttributes['.AperFunction']).toEqual(['Drawing']);
    expect(result.diagnostics.some((d) => d.code === 'LEGACY_ATTRIBUTE')).toBe(true);
  });
  it('rejects late/repeated image controls instead of transforming earlier objects differently', () => {
    expect(interpretGerber(`${header}X0Y0D03*%SFA2B1*%M02*`).geometry).toBeNull();
    expect(interpretGerber(`%IPPOS*%%IPNEG*%${header}X0Y0D03*M02*`).geometry).toBeNull();
  });
});
