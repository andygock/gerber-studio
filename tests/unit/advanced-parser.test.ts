import { readFileSync } from 'node:fs';
import { parseGerber } from '@gerber-studio/gerber-parser';
import { describe, expect, it } from 'vitest';

describe('portable typed advanced syntax', () => {
  it('retains repeat decimal lexemes and typed counts without geometry dependencies', () => {
    const result = parseGerber('%SRX2Y3I1.25J0*%%SR*%M02*');
    expect(result.diagnostics).toEqual([]);
    expect(result.commands[0]).toMatchObject({
      parameter: { code: 'SR', repeat: { xCount: 2, yCount: 3, xStep: '1.25', yStep: '0' } },
    });
    expect(result.commands[1]).toMatchObject({ parameter: { code: 'SR', repeat: null } });
  });
  it('accepts nested AB with exact source spans and discriminated fields', () => {
    const source = readFileSync('tests/fixtures/m06/f032.gbr', 'utf8');
    const result = parseGerber(source);
    expect(result.diagnostics).toEqual([]);
    const blocks = result.commands.filter(
      (c) => c.kind === 'parameter' && c.parameter.code === 'AB',
    );
    expect(blocks[0]).toMatchObject({ parameter: { code: 'AB', action: 'open', aperture: '11' } });
    expect(blocks[2]).toMatchObject({ parameter: { code: 'AB', action: 'close', aperture: null } });
    for (const command of result.commands)
      expect(source.slice(command.span.startOffset, command.span.endOffset)).toBe(command.raw);
  });
  it.each(['%ABD10*%%SRX2Y1I1J0*%%SR*%%AB*%', '%SRX2Y1I-1J0*%%SR*%', '%ABD10*%'])(
    'diagnoses illegal or unclosed blocks: %s',
    (source) => {
      expect(parseGerber(`${source}M02*`).diagnostics.some((d) => d.severity === 'error')).toBe(
        true,
      );
    },
  );
  it('preserves X2/X3 fields including empty values and transform state', () => {
    const result = parseGerber('%TF.User,a,,c*%%LMXY*%%LR-90*%%LS2*%M02*');
    expect(result.commands[0]).toMatchObject({
      parameter: { name: '.User', fields: ['a', '', 'c'] },
    });
    expect(result.commands[1]).toMatchObject({ parameter: { mirror: 'XY' } });
    expect(result.commands[2]).toMatchObject({ parameter: { value: -90 } });
    expect(result.commands[3]).toMatchObject({ parameter: { value: 2 } });
  });
});
