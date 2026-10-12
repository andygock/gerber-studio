import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';

const triangle = [
  [0, 0],
  [2, 0],
  [0, 2],
  [0, 0],
];
const variants = [
  [
    [0, 0],
    [2, 0],
    [2, 0],
    [0, 2],
    [0, 0],
  ],
  [
    [0, 0],
    [2, 0],
    [3, 0],
    [2, 0],
    [0, 2],
    [0, 0],
  ],
  [
    [3, 0],
    [2, 0],
    [0, 2],
    [0, 0],
    [2, 0],
    [3, 0],
  ],
];
const primitive = (points: number[][], exposure = 1) =>
  `4,${exposure},${points.length - 1},${points.flat().join(',')},0*`;
const source = (points: number[][], units = 'MM', transform = '') =>
  `%FSLAX36Y36*%%MO${units}*%%AMOutline*${primitive(points)}%%ADD10Outline*%D10*${transform}X0Y0D03*M02*`;
const errors = (result: ReturnType<typeof interpretGerber>) =>
  result.diagnostics.filter((item) => item.severity === 'error');

describe('independent macro contour compatibility', () => {
  it.each(variants)(
    'preserves triangle material with redundant vertices/retraces (%j)',
    (...points) => {
      const text = source(points);
      const result = interpretGerber(text);
      expect(errors(result)).toEqual([]);
      expect(result.geometry?.areaMm2).toBe(2);
      expect(result.geometry?.holes).toBe(0);
      expect(result.geometry?.boundsMm).toEqual({ min: { x: 0, y: 0 }, max: { x: 2, y: 2 } });
      const warnings = result.diagnostics.filter((item) =>
        item.code.startsWith('LEGACY_MACRO_OUTLINE'),
      );
      expect(warnings).toHaveLength(1);
      expect(warnings[0]?.severity).toBe('warning');
      expect(warnings[0]?.span).toBeTruthy();
      expect(interpretGerber(text, { allowLegacySyntax: false }).geometry).toBeNull();
    },
  );
  it('retains physical units and flash transforms after normalisation', () => {
    const points = variants[1];
    if (!points) throw new Error('Missing retrace case');
    const inch = interpretGerber(source(points, 'IN'));
    expect(errors(inch)).toEqual([]);
    expect(inch.geometry?.areaMm2).toBeCloseTo(2 * 25.4 ** 2, 9);
    const transformed = interpretGerber(source(points, 'MM', '%LMX*%%LR90*%%LS2*%'));
    expect(errors(transformed)).toEqual([]);
    expect(transformed.geometry?.areaMm2).toBeCloseTo(8, 12);
    expect(transformed.geometry?.boundsMm?.min.x).toBeCloseTo(-4, 12);
    expect(transformed.geometry?.boundsMm?.min.y).toBeCloseTo(-4, 12);
  });
  it('keeps clear outline exposure and hole topology', () => {
    const points = [
      [1, 1],
      [3, 1],
      [4, 1],
      [3, 1],
      [1, 3],
      [1, 1],
    ];
    const text = `%FSLAX36Y36*%%MOMM*%%AMCut*21,1,4,4,2,2,0*${primitive(points, 0)}%%ADD10Cut*%D10*X0Y0D03*M02*`;
    const result = interpretGerber(text);
    expect(errors(result)).toEqual([]);
    expect(result.geometry?.areaMm2).toBe(14);
    expect(result.geometry?.holes).toBe(1);
  });
  it('does not warn or alter a valid outline', () => {
    const result = interpretGerber(source(triangle));
    expect(errors(result)).toEqual([]);
    expect(result.diagnostics.some((item) => item.code.startsWith('LEGACY_MACRO_OUTLINE'))).toBe(
      false,
    );
  });
  it.each([
    [
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ],
    [
      [0, 0],
      [1, 0],
      [0, 0],
      [0, 0],
    ],
    [
      [0, 0],
      [4, 0],
      [1, 3],
      [4, 3],
      [0, 1],
      [0, 0],
    ],
    [
      [0, 0],
      [2, 0],
      [0, 2],
      [0.000000001, 0],
    ],
  ])('still rejects empty, crossing and unclosed outlines (%j)', (...points) => {
    const result = interpretGerber(source(points));
    expect(result.geometry).toBeNull();
    expect(errors(result).some((item) => item.code === 'UNSUPPORTED_APERTURE')).toBe(true);
  });
});
