import { readFileSync } from 'node:fs';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { parseGerber } from '@gerber-studio/gerber-parser';
import { describe, expect, it } from 'vitest';
import { importFiles } from '../../apps/web/import/board.js';
import cases from '../fixtures/syntax/field-order-compatibility.json' with { type: 'json' };

describe('independently specified named-coordinate compatibility', () => {
  for (const test of cases.valid)
    it(`preserves named lexemes and spans: ${test.source}`, () => {
      for (const source of [test.source, new TextEncoder().encode(test.source)]) {
        const parsed = parseGerber(source);
        expect(parsed.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
        expect(
          parsed.diagnostics.some((d) => d.code === 'FIELD_ORDER' && d.severity === 'warning'),
        ).toBe(true);
        expect(parsed.commands[0]).toMatchObject({
          kind: 'operation',
          coordinates: test.coordinates,
          dCode: test.dCode,
        });
        for (const command of parsed.commands)
          expect(test.source.slice(command.span.startOffset, command.span.endOffset)).toBe(
            command.raw,
          );
      }
      expect(
        parseGerber(test.source, { allowLegacySyntax: false }).diagnostics.some(
          (d) => d.code === 'FIELD_ORDER' && d.severity === 'error',
        ),
      ).toBe(true);
    });

  for (const test of cases.invalid)
    it(`keeps malformed or ambiguous fields fatal: ${test.source}`, () => {
      for (const strict of [true, false])
        expect(
          parseGerber(test.source, { strict }).diagnostics.some(
            (d) =>
              d.code === test.code &&
              d.severity === (test.code === 'UNKNOWN_COMMAND' && !strict ? 'warning' : 'error'),
          ),
        ).toBe(true);
      expect(
        interpretGerber(`%FSLAX36Y36*%%MOMM*%%ADD10C,1*%D10*X0Y0D02*${test.source}`).geometry,
      ).toBeNull();
    });

  it('preserves approved F001/F008 geometry and importer behaviour', async () => {
    for (const path of [
      'tests/fixtures/gerber/f001-circle-flash.gbr',
      'tests/fixtures/m03/f008.gbr',
    ]) {
      const canonical = readFileSync(path, 'utf8');
      const permuted = canonical
        .replace('X05000000Y04000000', 'Y04000000X05000000')
        .replace('X4000000Y0D02', 'Y0X4000000D02')
        .replace('X0Y4000000I-4000000J0D01', 'J0I-4000000Y4000000X0D01');
      const actual = interpretGerber(permuted);
      const expected = interpretGerber(canonical);
      expect(actual.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      if (!actual.geometry || !expected.geometry) throw new Error('Missing approved geometry');
      const { sourceOperations: actualSources, ...actualGeometry } = actual.geometry;
      const { sourceOperations: expectedSources, ...expectedGeometry } = expected.geometry;
      expect(actualGeometry).toEqual(expectedGeometry);
      expect(actualSources?.map((s) => s.shape)).toEqual(expectedSources?.map((s) => s.shape));
      const [layer] = await importFiles(
        [{ name: 'reordered.gbr', size: permuted.length, text: async () => permuted }],
        () => 'reordered',
      );
      expect(layer?.state).toBe('ready');
      expect(layer?.diagnostics.some((d) => d.code === 'FIELD_ORDER')).toBe(true);
    }
  });

  it('accepts all unique coordinate permutations without weakening resource or duplicate limits', () => {
    const permute = (fields: string[]): string[][] =>
      fields.length
        ? fields.flatMap((field, i) =>
            permute(fields.filter((_, n) => n !== i)).map((tail) => [field, ...tail]),
          )
        : [[]];
    for (const fields of permute(['X0', 'Y4000000', 'I-4000000', 'J0'])) {
      const parsed = parseGerber(`G03${fields.join('')}D01*M02*`);
      expect(parsed.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      expect(parsed.commands[0]).toMatchObject({
        kind: 'operation',
        coordinates: { x: '0', y: '4000000', i: '-4000000', j: '0' },
      });
    }
    expect(
      parseGerber('Y1X2D01*M02*', { maxCommands: 1 }).diagnostics.some(
        (d) => d.code === 'RESOURCE_LIMIT' && d.severity === 'error',
      ),
    ).toBe(true);
    expect(
      parseGerber('J0I1J2D01*M02*').diagnostics.some(
        (d) => d.code === 'DUPLICATE_FIELD' && d.severity === 'error',
      ),
    ).toBe(true);
  });
});
