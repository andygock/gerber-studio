import { readdirSync, readFileSync } from 'node:fs';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { parseGerber } from '@gerber-studio/gerber-parser';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import states from '../fixtures/syntax/m02-states.json' with { type: 'json' };

const errors = (source: string) =>
  parseGerber(source, { allowLegacySyntax: false })
    .diagnostics.filter((d) => d.severity === 'error')
    .map((d) => d.code);
// The M02 JSON table is specification-derived parser/interpreter regression input; its syntax coverage does not claim independently approved physical-renderer truth.
describe('independently specified numeric/modal state', () => {
  for (const test of states.cases)
    it(test.name, () => {
      const source = `%${test.format}*%\n%MO${test.units}*%\n%ADD10C,0.01*%\nD10*\n${test.operations}M02*`;
      const result = interpretGerber(source);
      expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      const shapes = result.geometry?.shapes;
      expect(shapes?.length).toBe(test.centres_mm.length);
      shapes?.forEach((shape, n) => {
        if (shape.kind !== 'circle') throw new Error('Expected circle');
        expect(shape.centre.x).toBeCloseTo(test.centres_mm[n]?.[0] ?? 0, 10);
        expect(shape.centre.y).toBeCloseTo(test.centres_mm[n]?.[1] ?? 0, 10);
      });
    });
  it('aperture switching, move/flash modal operations and zero-length circular stroke', () => {
    const result = interpretGerber(
      '%FSLAX26Y26*%%MOMM*%%ADD10C,1*%%ADD11R,2X3*%D10*X1000000Y2000000D02*D01*D11*X5000000Y6000000D03*M02*',
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.geometry?.shapes).toEqual([
      { kind: 'circle', centre: { x: 1, y: 2 }, radius: 0.5 },
      { kind: 'rectangle', centre: { x: 5, y: 6 }, width: 2, height: 3 },
    ]);
  });
  it('exact input-resolution coordinate round trip for signed mm/in values', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -99_999_999, max: 99_999_999 }),
        fc.boolean(),
        (value, inches) => {
          const source = `%FSLAX26Y26*%%MO${inches ? 'IN' : 'MM'}*%%ADD10C,.01*%D10*X${value}Y0D03*M02*`;
          const shape = interpretGerber(source).geometry?.shapes[0];
          if (shape?.kind !== 'circle') throw new Error('Numeric conversion rejected');
          expect(Math.round((shape.centre.x / (inches ? 25.4 : 1)) * 1_000_000)).toBe(value);
        },
      ),
      { seed: 20261011, numRuns: 300 },
    );
  });
  it('bounded interpreter work fails explicitly when shape or source limits are exceeded', () => {
    const operations = Array.from(
      { length: 1001 },
      (_, index) => `X${index * 1_000_000}Y0D03*`,
    ).join('');
    const result = interpretGerber(`%FSLAX46Y46*%%MOMM*%%ADD10C,.01*%D10*${operations}M02*`, {
      maxExpandedExposures: 1000,
    });
    expect(result.geometry).toBeNull();
    expect(result.diagnostics.some((d) => d.code === 'RESOURCE_LIMIT')).toBe(true);
    expect(interpretGerber(' '.repeat(1_000_001)).geometry).toBeNull();
  });
  it.each([
    'M02*',
    '%MOMM*%D10*X1Y1D03*M02*',
    '%FSLAX26Y26*%%MOMM*%D11*X1Y1D03*M02*',
    '%FSLAX26Y26*%%MOMM*%%MOIN*%M02*',
    '%FSLAX26Y26*%%FSLAX26Y26*%%MOMM*%M02*',
  ])('missing/illegal modal state blocks geometry: %s', (source) => {
    expect(interpretGerber(source).geometry).toBeNull();
  });
});

describe('AD standard syntax, grammar and source locations', () => {
  for (const test of states.apertures)
    it(`lossless ${test.template} aperture`, () => {
      const result = parseGerber(`%${test.input}*%M02*`);
      expect(result.diagnostics).toEqual([]);
      const command = result.commands[0];
      expect(command?.kind === 'parameter' && command.parameter).toMatchObject({
        code: 'AD',
        template: test.template,
        modifiers: test.modifiers,
      });
      if (!['C', 'R', 'O', 'P'].includes(test.template))
        expect(interpretGerber(`%FSLAX26Y26*%%MOMM*%%${test.input}*%M02*`).geometry).toBeNull();
    });
  for (const input of states.invalid_apertures)
    it(`invalid AD: ${input}`, () => {
      expect(errors(`%${input}*%M02*`)).toContain('INVALID_APERTURE');
    });
  it('CRLF/comments without spaces, grouped extended parameters and exact spans', () => {
    const source = 'G04note*\r\n%MOMM*LPD*%\nM02*';
    const result = parseGerber(source);
    expect(result.diagnostics).toEqual([]);
    expect(result.commands[0]).toMatchObject({
      kind: 'comment',
      text: 'note',
      span: {
        startOffset: 0,
        endOffset: 8,
        startLine: 1,
        startColumn: 1,
        endLine: 1,
        endColumn: 9,
      },
    });
    expect(result.commands[1]).toMatchObject({
      span: { startOffset: 11, endOffset: 16, startLine: 2, startColumn: 2 },
      blockSpan: { startOffset: 10, endOffset: 21 },
    });
    for (const command of result.commands)
      expect(source.slice(command.span.startOffset, command.span.endOffset)).toBe(command.raw);
  });
  it('G02/G03 and I/J lexemes parse, including a retraced wide semicircle', () => {
    const source =
      '%FSLAX26Y26*%%MOMM*%%ADD10C,1*%D10*G75*X0Y0D02*G02X1000000Y0I500000J0D01*G03X0Y0I-500000J0D01*M02*';
    expect(errors(source.replace('G02X', 'G02*X').replace('G03X', 'G03*X'))).toEqual([]);
    expect(
      parseGerber(source).commands.find(
        (command) => command.kind === 'operation' && command.gCodes.includes('02'),
      ),
    ).toMatchObject({ coordinates: { x: '1000000', y: '0', i: '500000', j: '0' }, dCode: '01' });
    const result = interpretGerber(source);
    expect(result.geometry?.areaMm2).toBeCloseTo(0.75 * Math.PI, 1);
  });
  it('retains the hole when round arc ends overlap', () => {
    const result = interpretGerber(
      '%FSLAX26Y26*%%MOMM*%%ADD10C,1.6*%D10*G75*X1000000Y0D02*G03X0Y-1000000I-1000000J0D01*M02*',
    );
    const lens = 1.28 * Math.acos(Math.SQRT2 / 1.6) - Math.sqrt(0.28);
    expect(result.geometry?.holes).toBe(1);
    expect(result.geometry?.areaMm2).toBeCloseTo(3.04 * Math.PI - lens, 8);
  });
  it('reads standard attribute comments and decodes escapes after splitting fields', () => {
    const raw = 'G04 #@! TO.N,A\\u002CB\\U00000025*';
    expect(parseGerber(raw + 'M02*').commands[0]).toMatchObject({
      raw,
      parameter: { code: 'TO', name: '.N', fields: ['A,B%'] },
    });
  });
  it('verifies the file checksum ignoring CR and LF', () => {
    const source =
      '%FSLAX26Y26*%%MOMM*%%ADD10C,1*%D10*X0Y0D03*\r\n%TF.MD5,34f66cbdddf464b9a4bdeac36cdbb11d*%M02*';
    expect(interpretGerber(source).geometry).not.toBeNull();
    const altered = interpretGerber(source.replace('C,1', 'C,2'));
    expect(altered.geometry).not.toBeNull();
    expect(altered.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'CHECKSUM_MISMATCH' }),
    );
    expect(interpretGerber(source.replace('M02', 'G04 extra*M02')).geometry).toBeNull();
  });
  it('preserves UTF-8 attribute fields and comment spans', () => {
    const source = 'G04 µm*%TO.N,電源*%M02*';
    const parsed = parseGerber(new TextEncoder().encode(source));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.commands[1]).toMatchObject({ parameter: { fields: ['電源'] } });
  });
  it('rejects a region line crossing a semicircle', () => {
    const result = interpretGerber(
      '%FSLAX26Y26*%%MOMM*%G75*G36*X1000000Y0D02*G03X-1000000Y0I-1000000J0D01*G01X-2000000Y500000D01*X2000000Y500000D01*X1000000Y0D01*G37*M02*',
    );
    expect(result.geometry).toBeNull();
    expect(result.diagnostics.some((d) => d.code === 'INVALID_REGION')).toBe(true);
  });
  it('rejects crossing region arcs', () => {
    const result = interpretGerber(
      '%FSLAX26Y26*%%MOMM*%G75*G36*X1000000Y0D02*G03X-1000000Y0I-1000000J0D01*G01Y1000000D01*G03X1000000I1000000J0D01*G01Y0D01*G37*M02*',
    );
    expect(result.diagnostics.some((d) => d.code === 'INVALID_REGION')).toBe(true);
  });
  it('bare CR and LF are both line endings, with a CRLF counted once', () => {
    for (const newline of ['\r', '\n', '\r\n']) {
      const result = parseGerber(`G04first*${newline}M02*`);
      expect(result.commands[1]?.span).toMatchObject({
        startLine: 2,
        startColumn: 1,
        endLine: 2,
        endColumn: 5,
      });
    }
  });
  it.each([
    ['X1X2D01*M02*', 'DUPLICATE_FIELD'],
    ['Y1X2D01*M02*', 'FIELD_ORDER'],
    ['D+10*M02*', 'INVALID_D_CODE'],
    ['D04*M02*', 'INVALID_D_CODE'],
    ['G99*M02*', 'UNSUPPORTED_G_CODE'],
    ['I1J2D03*M02*', 'INVALID_ARC_OFFSETS'],
    ['X1D10*M02*', 'INVALID_SELECTION'],
    ['M02*X1D03*', 'AFTER_EOF'],
    ['G36*M02*', 'UNCLOSED_BLOCK'],
    ['G37*M02*', 'INVALID_REGION'],
    ['%LMZ*%M02*', 'INVALID_PARAMETER'],
    ['%LS0*%M02*', 'INVALID_PARAMETER'],
    ['%SR*%M02*', 'INVALID_PARAMETER'],
    ['%AB*%M02*', 'INVALID_PARAMETER'],
    ['%MOMM%', 'INVALID_PARAMETER'],
    ['X1', 'UNTERMINATED_COMMAND'],
    ['%MOMM*%', 'MISSING_EOF'],
    ['M02*\u00e9', 'INVALID_ENCODING'],
  ])('malformed command reports %s -> %s', (source, code) => {
    expect(errors(source)).toContain(code);
  });
  it('recognises typed advanced syntax and permits an empty interpreted image', () => {
    const source =
      '%LMXY*%%LR-90*%%LS2*%%TF.FileFunction,Copper,L1,Top*%%TA.AperFunction,Conductor*%%TO.N,net*%%TD*%%ABD10*%%AB*%%SRX2Y3I1.5J2*%%SR*%M02*';
    expect(errors(source)).toEqual([]);
    expect(interpretGerber(`%FSLAX26Y26*%%MOMM*%${source}`).geometry?.boundsMm).toBeNull();
  });
});

describe('macro tokenisation and parser robustness', () => {
  it('macro statements retain raw expressions and source spans', () => {
    const source = '%AMDisk*\n0 Independent sample*\n$1=2x(3+4)/2*\n1,1,$1,0,0*%M02*';
    const result = parseGerber(source);
    expect(result.diagnostics).toEqual([]);
    const command = result.commands[0];
    if (command?.kind !== 'parameter' || command.parameter.code !== 'AM')
      throw new Error('Expected AM');
    expect(command.parameter.name).toBe('Disk');
    expect(command.parameter.statements.map((statement) => statement.kind)).toEqual([
      'comment',
      'assignment',
      'primitive',
    ]);
    expect(command.parameter.statements[1]).toMatchObject({
      variable: '1',
      expression: '2x(3+4)/2',
    });
    for (const statement of command.parameter.statements)
      expect(source.slice(statement.span.startOffset, statement.span.endOffset)).toBe(
        statement.raw,
      );
    expect(interpretGerber(`%FSLAX26Y26*%%MOMM*%${source}`).geometry?.boundsMm).toBeNull();
  });
  it.each([
    '%AMbad*$1=(2+)*%M02*',
    '%AMbad*1,1,$0,0,0*%M02*',
    '%AMbad*%M02*',
    '%AMbad*garbage*%M02*',
  ])('invalid macro is diagnosed: %s', (source) => {
    expect(errors(source).length).toBeGreaterThan(0);
  });
  it('limits oversized source, commands, warning floods and malformed bytes', () => {
    expect(parseGerber('M02*', { maxSourceLength: 3 }).diagnostics[0]).toMatchObject({
      code: 'RESOURCE_LIMIT',
      message: 'Gerber source length is 4 UTF-16 code units (limit 3). Parsing did not start.',
    });
    expect(parseGerber('G01*\n  G01*M02*', { maxCommands: 1 }).diagnostics[0]).toMatchObject({
      code: 'RESOURCE_LIMIT',
      message: expect.stringContaining('Parsed 1 Gerber commands (limit 1).'),
      span: { startLine: 2, startColumn: 3 },
    });
    expect(parseGerber('M02*\n', { maxCommands: 1 }).diagnostics).toEqual([]);
    expect(
      parseGerber('bad*bad*M02*', { strict: false, maxDiagnostics: 1 }).diagnostics,
    ).toMatchObject([
      {
        severity: 'error',
        code: 'RESOURCE_LIMIT',
        message: expect.stringContaining(
          'Recorded 1 parser diagnostics (limit 1, error count 0, warning count 1). Last recorded diagnostic was LEGACY_SYNTAX at line 1, column 1.',
        ),
      },
    ]);
    expect(
      parseGerber(new Uint8Array([255])).diagnostics.some((d) => d.code === 'INVALID_ENCODING'),
    ).toBe(true);
    expect(() => parseGerber('', { maxSourceLength: 0 })).toThrow(RangeError);
    expect(
      parseGerber('%MOMM*LPD*%M02*', { maxCommands: 1 }).diagnostics.filter(
        (d) => d.code === 'RESOURCE_LIMIT',
      ),
    ).toMatchObject([{ span: { startLine: 1, startColumn: 7 } }]);
    expect(
      parseGerber('%AMdisk*0 one*0 two*%M02*', { maxCommands: 1 }).diagnostics.filter(
        (d) => d.code === 'RESOURCE_LIMIT',
      ),
    ).toMatchObject([
      {
        message: expect.stringContaining('Parsed 1 statements in aperture macro "disk" (limit 1).'),
        span: { startLine: 1, startColumn: 15 },
      },
    ]);
    expect(
      parseGerber('%ZZone*ZZtwo*%', { strict: false, maxDiagnostics: 1 }).diagnostics,
    ).toMatchObject([{ severity: 'error', code: 'RESOURCE_LIMIT' }]);
    expect(
      parseGerber('%ZZ*%', { strict: false, maxDiagnostics: 1 }).diagnostics.some(
        (d) => d.severity === 'error',
      ),
    ).toBe(true);
  });
  it('deterministic arbitrary malformed sources never throw or produce invalid spans', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 400 }), (source) => {
        const first = parseGerber(source);
        expect(parseGerber(source)).toEqual(first);
        for (const command of first.commands) {
          expect(source.slice(command.span.startOffset, command.span.endOffset)).toBe(command.raw);
          expect(command.span.endOffset).toBeLessThanOrEqual(source.length);
        }
      }),
      { seed: 20261011, numRuns: 1000 },
    );
  });
  it('all parser runtime source files are free of platform and converter dependencies', () => {
    for (const path of readdirSync('packages/gerber-parser/src')) {
      const source = readFileSync(`packages/gerber-parser/src/${path}`, 'utf8');
      expect(source).not.toMatch(
        /(?:from|import\s*\()\s*['"](?:node:|react|next|.*geometry|.*exporter|.*interpreter|.*apps\/)/,
      );
      expect(source).not.toMatch(/\b(?:window|document|Buffer|File|Blob|fetch)\b/);
    }
  });
});
