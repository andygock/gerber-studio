import { readFileSync } from 'node:fs';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';

// Each expected JSON records the independently reviewed physical result and options; the production interpreter is the subject under test, never the source of these values.
describe('independently approved legacy aperture geometry', () => {
  it.each(Array.from({ length: 26 }, (_, i) => i + 1))(
    'L%03i matches frozen physical truth',
    (n) => {
      const stem = `tests/fixtures/legacy/l${String(n).padStart(3, '0')}`;
      const expected = JSON.parse(readFileSync(`${stem}.json`, 'utf8'));
      expect(expected.review_status).toBe('approved');
      const result = interpretGerber(readFileSync(`${stem}.gbr`, 'utf8'), expected.options);
      expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      const geometry = result.geometry;
      if (!geometry?.boundsMm) throw new Error('Missing geometry');
      expect(Math.abs(geometry.areaMm2 - expected.area_mm2)).toBeLessThan(
        expected.area_tolerance_mm2,
      );
      expect(geometry.components).toBe(expected.components);
      expect(geometry.holes).toBe(expected.holes);
      const b = geometry.boundsMm;
      for (const [i, value] of [b.min.x, b.min.y, b.max.x, b.max.y].entries())
        expect(Math.abs(value - expected.bounds_mm[i])).toBeLessThan(expected.tolerance_mm);
      expect(exportSvg(geometry)).toContain('fill-rule="evenodd"');
      expect(exportDxf(geometry, { mode: 'filled' })).toContain('HATCH');
    },
  );
  it('moire ring clears never erase prior macro material and zero components are no-ops', () => {
    const header = '%FSLAX36Y36*%%MOMM*%';
    const combined = interpretGerber(
      `${header}%AMCombined*1,1,8,0,0*6,0,0,6,.5,.5,2,.2,6,0*%%ADD10Combined*%D10*X0Y0D03*M02*`,
    );
    expect(combined.geometry?.areaMm2).toBeCloseTo(16 * Math.PI, 9);
    expect(combined.geometry?.holes).toBe(0);
    const zero = interpretGerber(
      `${header}%AMZero*6,0,0,0,0,0,0,0,0,0*22,1,0,1,0,0,0*%%ADD10Zero*%D10*X0Y0D03*M02*`,
    );
    expect(zero.geometry?.areaMm2).toBe(0);
    // Section 8.2 defines primitive 2 as an alias of primitive 20.
    const zeroLines =
      `${header}%AMZeroLines*21,1,4,2,0,0,0*2,1,0,-2,0,2,0,30*2,0,0,-2,0,2,0,30*%` +
      '%ADD10ZeroLines*%D10*X0Y0D03*M02*';
    const legacy = interpretGerber(zeroLines);
    expect(legacy.geometry?.areaMm2).toBe(8);
    expect(legacy.geometry?.components).toBe(1);
    expect(legacy.geometry?.holes).toBe(0);
    expect(interpretGerber(zeroLines, { allowLegacySyntax: false }).geometry).toBeNull();
  });
  it('samples a large rectangular semicircular sweep within its work budget', () => {
    const source =
      '%FSLAX36Y36*%%MOMM*%%ADD10R,2X1*%D10*G75*G03*X100000000Y0D02*X-100000000Y0I-100000000J0D01*M02*';
    const result = interpretGerber(source);
    expect(result.diagnostics.map(({ code }) => code)).toEqual(['LEGACY_RECTANGULAR_STROKE']);
    expect(result.geometry?.components).toBe(1);
    expect(result.geometry?.holes).toBe(0);
    const bounds = result.geometry?.boundsMm;
    if (!bounds) throw new Error('Missing sweep bounds');
    // The fixed-orientation rectangular tool adds 1 mm to each X extreme
    // and 0.5 mm to each Y extreme of the analytic upper semicircle.
    expect(Math.abs(bounds.min.x + 101)).toBeLessThan(0.0005);
    expect(Math.abs(bounds.max.x - 101)).toBeLessThan(0.0005);
    expect(Math.abs(bounds.min.y + 0.5)).toBeLessThan(0.0005);
    expect(Math.abs(bounds.max.y - 100.5)).toBeLessThan(0.0005);
    const bounded = interpretGerber(source, { maxExpandedExposures: 998 });
    expect(bounded.geometry).toBeNull();
    expect(bounded.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'RESOURCE_LIMIT',
        message: expect.stringContaining('1111 segments (limit 998)'),
        span: expect.any(Object),
      }),
    );
    expect(interpretGerber(source, { allowLegacySyntax: false }).geometry).toBeNull();
  });
  it.each(['C,2X2X1', 'R,2X1X1X1', 'O,4X2X4X1', 'P,4X4X0X3X3'])(
    'rejects uncontained %s rectangular holes',
    (definition) => {
      expect(
        interpretGerber(`%FSLAX36Y36*%%MOMM*%%ADD10${definition}*%D10*X0Y0D03*M02*`).geometry,
      ).toBeNull();
    },
  );
});
