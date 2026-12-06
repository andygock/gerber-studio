import { resolveExposures } from '@gerber-studio/geometry';
import { interpretGerber, validateInterpretationOptions } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';
import { importFiles } from '../../apps/web/import/board';
import { gerberOptions, validateGerberConfiguration } from '../../apps/web/import/config';

const header = '%FSLAX36Y36*%%MOMM*%%ADD10R,1X1*%D10*';
const flashes = (count: number) =>
  `${header}${Array.from(
    { length: count },
    (_, i) => `X${(i % 100) * 2_000_000}Y${Math.floor(i / 100) * 2_000_000}D03*`,
  ).join('')}M02*`;

// Analytical grid: disjoint 1 mm squares spaced 2 mm apart have area=count and no holes.
describe('configurable expanded exposure limits', () => {
  it('accepts exactly 10000 flashes with an explicit limit and rejects the next flash', () => {
    const options = { maxExpandedExposures: 10_000 };
    const result = interpretGerber(flashes(10000), options);
    expect(result.diagnostics).toEqual([]);
    expect(result.geometry?.areaMm2).toBe(10000);
    expect(result.geometry?.components).toBe(10000);
    expect(result.geometry?.holes).toBe(0);
    expect(result.geometry?.boundsMm).toEqual({
      min: { x: -0.5, y: -0.5 },
      max: { x: 198.5, y: 198.5 },
    });
    const overflow = interpretGerber(flashes(10001), options);
    expect(overflow.geometry).toBeNull();
    expect(overflow.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'RESOURCE_LIMIT',
          message: 'This command would bring the expanded exposure count to 10001 (limit 10000).',
        }),
      ]),
    );
  });

  it('passes a larger configured limit through geometry resolution', () => {
    const result = interpretGerber(flashes(10001), { maxExpandedExposures: 10001 });
    expect(result.diagnostics).toEqual([]);
    expect(result.geometry?.areaMm2).toBe(10001);
    expect(result.geometry?.components).toBe(10001);
  });

  it('applies configured limits to repeat expansion and the cumulative layer total', () => {
    const repeat = '%SRX3Y2I2J2*%X0Y0D03*%SR*%';
    expect(
      interpretGerber(`${header}${repeat}M02*`, { maxExpandedExposures: 6 }).geometry?.areaMm2,
    ).toBe(6);
    const overflow = interpretGerber(`${header}${repeat}M02*`, { maxExpandedExposures: 5 });
    expect(overflow.geometry).toBeNull();
    expect(overflow.diagnostics.some((d) => d.severity === 'error')).toBe(true);
    const cumulative = interpretGerber(`${header}X10000000Y0D03*${repeat}M02*`, {
      maxExpandedExposures: 6,
    });
    expect(cumulative.geometry).toBeNull();
    expect(cumulative.diagnostics.some((d) => d.message.includes('count to 7 (limit 6)'))).toBe(
      true,
    );
    const expanded = interpretGerber(`${header}%SRX3Y1I4J0*%X0Y0D03*X2000000Y0D03*%SR*%M02*`, {
      maxExpandedExposures: 5,
    });
    expect(expanded.geometry).toBeNull();
    expect(
      expanded.diagnostics.some(
        (d) =>
          d.message ===
          'Step-and-repeat would produce 6 exposures (limit 5) from 2 exposures repeated 3 × 1.',
      ),
    ).toBe(true);
  });

  it('accepts a repeat grid at the 40000-exposure default and rejects one more flash', () => {
    const grid = `${header}%SRX200Y200I2J2*%X0Y0D03*%SR*%`;
    const result = interpretGerber(`${grid}M02*`);
    expect(result.diagnostics).toEqual([]);
    expect(result.geometry?.areaMm2).toBe(40_000);
    expect(result.geometry?.components).toBe(40_000);
    expect(result.geometry?.holes).toBe(0);
    const overflow = interpretGerber(`${grid}X0Y0D03*M02*`);
    expect(overflow.geometry).toBeNull();
    expect(overflow.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'RESOURCE_LIMIT',
        message: 'This command would bring the expanded exposure count to 40001 (limit 40000).',
      }),
    );
  });

  it('counts every aperture-block operand and allows the exact configured boundary', () => {
    const block = `${header}%ABD11*%X0Y0D03*X2000000Y0D03*%AB*%D11*X0Y0D03*X0Y2000000D03*M02*`;
    expect(interpretGerber(block, { maxExpandedExposures: 4 }).geometry?.areaMm2).toBe(4);
    const overflow = interpretGerber(block, { maxExpandedExposures: 3 });
    expect(overflow.geometry).toBeNull();
    expect(overflow.diagnostics.some((d) => d.message.includes('count to 4 (limit 3)'))).toBe(true);
  });

  it('imports more than 1000 operations using the bundled TypeScript configuration', async () => {
    expect(gerberOptions.maxExpandedExposures).toBe(40_000);
    expect(
      validateGerberConfiguration({ maxExpandedExposures: 42 }).gerberOptions.maxExpandedExposures,
    ).toBe(42);
    const source = flashes(1001);
    const layers = await importFiles(
      [{ name: 'grid.gbr', size: source.length, text: async () => source }],
      () => 'grid',
    );
    expect(layers[0]?.state).toBe('ready');
    expect(layers[0]?.geometry?.areaMm2).toBe(1001);
  });

  it.each([0, -1, 1.5, '10000', null, true, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid limits: %s',
    (value) => {
      expect(() => validateInterpretationOptions({ maxExpandedExposures: value })).toThrow(
        'positive safe integer',
      );
      const result = interpretGerber(flashes(1), { maxExpandedExposures: value } as never);
      expect(result.geometry).toBeNull();
      expect(result.diagnostics.some((d) => d.code === 'INVALID_CONFIGURATION')).toBe(true);
    },
  );

  it('enforces standalone geometry limits and validates explicit overrides', () => {
    const operations = [
      {
        shape: { kind: 'rectangle', centre: { x: 0, y: 0 }, width: 1, height: 1 },
        polarity: 'dark',
      },
    ] as const;
    expect(resolveExposures(operations, 1).areaMm2).toBe(1);
    expect(() => resolveExposures([...operations, ...operations], 1)).toThrow(
      'At most 1 exposures',
    );
    expect(() => resolveExposures(operations, 0)).toThrow('positive safe integer');
  });
});

it('imports a curved layer with 22000 exposures and over a million tessellated vertices', async () => {
  const source = '%FSLAX36Y36*%%MOMM*%%ADD10C,0.254*%D10*%SRX200Y110I1J1*%X0Y0D03*%SR*%M02*';
  const layers = await importFiles(
    [{ name: 'circles.art', size: source.length, text: async () => source }],
    () => 'circles',
  );
  expect(layers[0]?.state).toBe('ready');
  expect(layers[0]?.geometry).toMatchObject({
    boundsMm: { min: { x: -0.127, y: -0.127 }, max: { x: 199.127, y: 109.127 } },
    components: 22_000,
    holes: 0,
  });
  expect(layers[0]?.geometry?.areaMm2).toBeCloseTo(22_000 * Math.PI * 0.127 ** 2, 8);
});
