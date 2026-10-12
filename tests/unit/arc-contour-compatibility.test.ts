import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';

const header = '%FSLAX36Y36*%%MOMM*%G75*G01*G36*';
const errors = (result: ReturnType<typeof interpretGerber>) =>
  result.diagnostics.filter((item) => item.severity === 'error');
const bodies = [
  'X0Y0D02*X10000000Y0D01*G03X10000000Y10000000I0J5000000D01*G02X10000000Y0I0J-5000000D01*G01X0Y10000000D01*X0Y0D01*',
  'X0Y0D02*X10000000Y0D01*G03X10000000Y0I0J5000000D01*G02X10000000Y0I0J5000000D01*G01X0Y10000000D01*X0Y0D01*',
  'X10000000Y10000000D02*G02X10000000Y0I0J-5000000D01*G01X0Y10000000D01*X0Y0D01*X10000000Y0D01*G03X10000000Y10000000I0J5000000D01*',
  'X10000000Y0D02*G03X10000000Y0I0J5000000D01*G01X0Y10000000D01*X0Y0D01*X10000000Y0D01*G02X10000000Y0I0J5000000D01*',
];

describe('independent exact arc retrace compatibility', () => {
  it.each(bodies)('cancels reverse semicircle/full-circle pairs, including seams: %s', (body) => {
    const text = `${header}${body}G37*M02*`;
    const result = interpretGerber(text);
    expect(errors(result)).toEqual([]);
    expect(result.geometry?.areaMm2).toBe(50);
    expect(result.geometry?.boundsMm).toEqual({ min: { x: 0, y: 0 }, max: { x: 10, y: 10 } });
    expect(result.geometry?.holes).toBe(0);
    expect(result.geometry?.components).toBe(1);
    const contour = result.geometry?.contours[0];
    if (contour?.kind !== 'path') throw new Error('Missing triangle');
    expect(contour.vertices).toHaveLength(3);
    expect(contour.vertices.every((vertex) => vertex[2] === 0)).toBe(true);
    expect(result.diagnostics.filter((item) => item.code === 'LEGACY_REGION_RETRACE')).toEqual([
      expect.objectContaining({ severity: 'warning', span: expect.any(Object) }),
    ]);
    expect(interpretGerber(text, { allowLegacySyntax: false }).geometry).toBeNull();
  });
  it('preserves current position after seam arc cancellation', () => {
    const body = bodies[2];
    const text = `%FSLAX36Y36*%%MOMM*%%ADD10C,1*%D10*G75*G01*G36*${body}G37*D03*M02*`;
    const result = interpretGerber(text);
    expect(errors(result)).toEqual([]);
    expect(result.geometry?.sourceOperations?.[1]?.shape).toEqual({
      kind: 'circle',
      centre: { x: 10, y: 10 },
      radius: 0.5,
    });
  });
  it('preserves a same-direction circular boundary', () => {
    const text = `${header}X0Y0D02*G03X2000000Y0I1000000J0D01*X0Y0I-1000000J0D01*G37*M02*`;
    const result = interpretGerber(text);
    expect(errors(result)).toEqual([]);
    expect(result.geometry?.areaMm2).toBeCloseTo(Math.PI, 12);
    expect(result.diagnostics.some((item) => item.code === 'LEGACY_REGION_RETRACE')).toBe(false);
  });
  it('preserves a lens formed by different source centres', () => {
    const text = `${header}X0Y0D02*G03X2000000Y0I1000000J0D01*G02X0Y0I-1000000J1000000D01*G37*M02*`;
    const result = interpretGerber(text);
    expect(errors(result)).toEqual([]);
    expect(result.geometry?.areaMm2).toBeCloseTo(1, 12);
    expect(result.geometry?.components).toBe(1);
    expect(result.diagnostics.some((item) => item.code === 'LEGACY_REGION_RETRACE')).toBe(false);
  });
  it('does not cancel fuzzy source arc reconstructions', () => {
    const text = `${header}X0Y0D02*X10000000Y0D01*G03X10000000Y10001000I0J5000000D01*G02X10000000Y0I0J-5001000D01*G01X0Y10000000D01*X0Y0D01*G37*M02*`;
    const result = interpretGerber(text);
    expect(result.diagnostics.some((item) => item.code === 'LEGACY_REGION_RETRACE')).toBe(false);
  });
});
