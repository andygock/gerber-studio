import { readFileSync } from 'node:fs';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { parseGerber } from '@gerber-studio/gerber-parser';
import { describe, expect, it } from 'vitest';
import { evaluateExpression } from '../../packages/gerber-interpreter/src/apertures.js';

const header = '%FSLAX36Y36*%%MOMM*%';
// F020–F041 JSON expectations are frozen reference data reviewed independently of this interpreter; these assertions consume that evidence and must not be used to regenerate or approve it.
describe('independently approved advanced geometry', () => {
  it.each(Array.from({ length: 22 }, (_, i) => i + 20))(
    'F%03i matches analytical truth and topology',
    (n) => {
      const stem = `f${n.toString().padStart(3, '0')}`;
      const source = readFileSync(`tests/fixtures/m06/${stem}.gbr`, 'utf8');
      const expected = JSON.parse(readFileSync(`tests/fixtures/m06/${stem}.json`, 'utf8'));
      const result = interpretGerber(source),
        geometry = result.geometry;
      expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      expect(geometry).not.toBeNull();
      if (!geometry?.boundsMm) throw new Error('Missing geometry.');
      expect(Math.abs(geometry.areaMm2 - expected.area_mm2)).toBeLessThan(
        expected.area_tolerance_mm2,
      );
      expect(geometry.holes).toBe(expected.holes);
      expect(geometry.components).toBe(expected.components);
      const b = geometry.boundsMm;
      for (const [i, v] of [b.min.x, b.min.y, b.max.x, b.max.y].entries())
        expect(Math.abs(v - expected.bounds_mm[i])).toBeLessThan(expected.tolerance_mm);
      expect(geometry.contours.length).toBe(expected.contours);
      expect(exportSvg(geometry)).toContain('fill-rule="evenodd"');
      expect(exportDxf(geometry, { mode: 'filled' })).toContain('HATCH');
      expect(Object.isFrozen(geometry.contours)).toBe(true);
    },
  );
  it('retains typed attribute fields and immutable file/aperture/object snapshots', () => {
    const source = readFileSync('tests/fixtures/m06/f037.gbr', 'utf8'),
      result = interpretGerber(source);
    expect(result.fileAttributes).toEqual({ '.FileFunction': ['Copper', 'L1', 'Top'] });
    expect(result.objects.map((o) => o.apertureAttributes['.AperFunction'])).toEqual([
      ['ComponentPad'],
      ['ViaPad'],
      ['ComponentPad'],
      ['ComponentPad'],
    ]);
    expect(result.objects.map((o) => o.objectAttributes)).toEqual([
      { '.N': ['N1'], '.P': ['U1', '1'] },
      { '.N': ['N2'], '.P': ['U1', '1'] },
      { '.P': ['U1', '1'] },
      {},
    ]);
    expect(Object.isFrozen(result.objects[0]?.objectAttributes['.N'])).toBe(true);
    const parsed = parseGerber('%TF.User,a,,c*%%ABD10*%%ABD11*%%AB*%%AB*%M02*');
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.commands[0]).toMatchObject({
      parameter: { code: 'TF', name: '.User', fields: ['a', '', 'c'] },
    });
  });
  it('shares unchanged attribute snapshots and preserves earlier values after a change', () => {
    const result = interpretGerber(
      `${header}%ADD10C,1*%%TO.Net,first*%D10*X0Y0D03*X2000000Y0D03*%TO.Net,second*%X4000000Y0D03*M02*`,
    );
    expect(result.diagnostics).toEqual([]);
    const [first, second, third] = result.objects;
    expect(first?.objectAttributes).toBe(second?.objectAttributes);
    expect(first?.objectAttributes['.Net']).toEqual(['first']);
    expect(third?.objectAttributes['.Net']).toEqual(['second']);
  });
  it('reports the attribute snapshot entry limit before publishing geometry', () => {
    const attributes = Array.from({ length: 500 }, (_, index) => `%TO.Net${index},original*%`);
    const changes = Array.from({ length: 401 }, (_, index) => `%TO.Net0,${index}*%X0Y0D03*`);
    const result = interpretGerber(
      `${header}%ADD10C,1*%D10*${attributes.join('')}${changes.join('')}M02*`,
    );
    expect(result.geometry).toBeNull();
    expect(result.objects).toHaveLength(400);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'RESOURCE_LIMIT',
        message: expect.stringContaining('Attribute snapshots'),
      }),
    );
  });
  it('uses source units and aperture scale without transforming the drawn centreline', () => {
    const result = interpretGerber(
      '%FSLAX36Y36*%%MOIN*%%ADD10C,0.1*%%LS2*%D10*X0Y0D02*X100000Y0D01*M02*',
    );
    expect(result.geometry?.boundsMm?.max.x).toBeCloseTo(5.08, 10);
    expect(result.geometry?.boundsMm?.min.x).toBeCloseTo(-2.54, 10);
    const repeat = interpretGerber(
      '%FSLAX36Y36*%%MOIN*%%ADD10C,0.1*%D10*%SRX2Y1I0.2J0*%X0Y0D03*%SR*%M02*',
    );
    expect(repeat.geometry?.boundsMm?.max.x).toBeCloseTo(6.35, 10);
  });
  it.each([
    ['Y', [13, 10, 22, 14]],
    ['XY', [13, 6, 22, 12.5]],
    ['N', [5, 10, 22, 14]],
  ] as const)('F033 mirror %s follows independently calculated axis signs', (mirror, expected) => {
    const source = readFileSync('tests/fixtures/m06/f033.gbr', 'utf8').replace(
      '%LMX*%',
      `%LM${mirror}*%`,
    );
    const geometry = interpretGerber(source).geometry;
    if (!geometry?.boundsMm) throw new Error('Missing mirrored geometry.');
    const b = geometry.boundsMm;
    for (const [i, value] of [b.min.x, b.min.y, b.max.x, b.max.y].entries())
      expect(value).toBeCloseTo(expected[i] ?? 0, 10);
    expect(geometry.areaMm2).toBeCloseTo(10, 10);
  });
  it('evaluates arithmetic precedence, unary signs and undefined variables without JS eval', () => {
    expect(evaluateExpression('-($1+2)x3/2+$9', new Map([['1', 4]]))).toBe(-9);
    expect(() => evaluateExpression('1/0', new Map())).toThrow();
    expect(() => evaluateExpression('process.exit()', new Map())).toThrow();
  });
  it('retains exact macro variable identities above the safe integer range', () => {
    const source = readFileSync('tests/fixtures/m06/large-variable-identifiers.gbr', 'utf8');
    const result = interpretGerber(source);
    const expected = JSON.parse(readFileSync('tests/fixtures/expected/f001.json', 'utf8'));
    expect(result.diagnostics).toEqual([]);
    expect(result.geometry?.areaMm2).toBeCloseTo(expected.area_mm2, 10);
    expect(result.geometry?.boundsMm).toEqual({ min: { x: 4, y: 3 }, max: { x: 6, y: 5 } });
    expect(evaluateExpression('$0001+2', new Map([['1', 4]]))).toBe(6);
  });
  it('supports specification whitespace and wrapped macro expressions without losing raw spans', () => {
    const source = `${header}%AMWrapped*\n$3 = $1 x 2 +\n $2 / 2*\n1, 1, $3,\n 0, 0*%\n%ADD10Wrapped,2X4*%D10*X0Y0D03*M02*`;
    const result = interpretGerber(source);
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(result.geometry?.areaMm2).toBeCloseTo(9 * Math.PI, 10);
    const macro = result.parseResult.commands.find(
      (c) => c.kind === 'parameter' && c.parameter.code === 'AM',
    );
    expect(macro?.raw).toContain('$3 = $1 x 2 +\n $2 / 2*');
  });
  it('rejects attribute names reused in another domain and excessive macro coordinates', () => {
    for (const body of [
      '%TF.User,A*%%TA.User,B*%',
      '%TA.User,A*%%TO.User,B*%',
      '%AMFar*1,1,2,100001,0*%%ADD10Far*%D10*X0Y0D03*',
    ])
      expect(interpretGerber(`${header}${body}M02*`).geometry).toBeNull();
  });
  it('thermal gaps are intrinsic to the primitive and do not erase earlier macro material', () => {
    const result = interpretGerber(
      `${header}%AMCombined*1,1,8,0,0*7,0,0,6,4,1,0*%%ADD10Combined*%D10*X0Y0D03*M02*`,
    );
    expect(result.geometry?.areaMm2).toBeCloseTo(16 * Math.PI, 9);
    expect(result.geometry?.holes).toBe(0);
  });
  it('resamples enlarged legacy block sweeps', () => {
    const result = interpretGerber(
      '%FSLAX26Y26*%%MOMM*%%ADD10R,0.2X0.4*%%ABD11*%D10*G75*X1000000Y0D02*G03X0Y1000000I-1000000J0D01*%AB*%%LS2*%D11*X0Y0D03*M02*',
    );
    expect(result.geometry?.boundsMm?.max.x).toBeCloseTo(2.2, 6);
    expect(result.geometry?.boundsMm?.max.y).toBeCloseTo(2.4, 6);
  });
  it('rebuilds enlarged thermal blocks at the final physical scale', () => {
    const source = readFileSync('tests/fixtures/m06/f026.gbr', 'utf8');
    const body = source.replace(
      'D10*\nX0Y0D03*',
      '%ABD11*%\nD10*\nX0Y0D03*\n%AB*%\n%LS2*%\nD11*\nX0Y0D03*',
    );
    const direct = interpretGerber(source.replace('D10*', '%LS2*%D10*')).geometry;
    const scaled = interpretGerber(body).geometry;
    expect(scaled?.contours).toHaveLength(4);
    expect(scaled?.areaMm2).toBeCloseTo(direct?.areaMm2 ?? NaN, 8);
    expect(Math.abs((scaled?.boundsMm?.max.x ?? NaN) - Math.sqrt(35))).toBeLessThan(0.01);
  });
  it.each([
    '%AMBad*$1=2*1,1,$1,0,0*%%ADD10Bad,1*%D10*X0Y0D03*',
    '%AMBad*1,2,2,0,0*%%ADD10Bad*%D10*X0Y0D03*',
    '%AMBad*6,0,0,3,1,1,1,1,1,0*%%ADD10Bad*%D10*X0Y0D03*',
    '%AMBad*4,1,3,0,0,4,0,0,3,1,0,0*%%ADD10Bad*%D10*X0Y0D03*',
    '%SRX10001Y1I1J0*%%SR*%',
    '%ABD10*%%SRX2Y1I1J0*%%SR*%%AB*%',
    '%TF.Test,A*%%TF.Test,B*%',
    '%ADD10C,2X2*%D10*X0Y0D03*',
    '%ADD10R,2X1*%D10*X0Y0D02*X1000000Y0D01*',
    '%ADD10C,1*%D10*%ABD11*%X0Y0D03*%AB*%D10*X1000000D03*',
  ])('invalid/legacy/overflow state explicitly blocks geometry: %s', (body) => {
    const result = interpretGerber(`${header}${body}M02*`, {
      allowMacroVariableReassignment: false,
      allowLegacySyntax: false,
    });
    expect(result.geometry).toBeNull();
    expect(result.diagnostics.some((d) => d.severity === 'error')).toBe(true);
  });
});
