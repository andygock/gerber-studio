import { readFileSync } from 'node:fs';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { parseGerber } from '@gerber-studio/gerber-parser';
import { describe, expect, it } from 'vitest';
import { importFiles } from '../../apps/web/import/board.js';

it.each([
  '%TF.N,GND*%',
  '%TA.FilePolarity,Positive*%',
  '%TO.UnknownReserved,value*%',
  '%TO.C*%',
  '%TD.UnknownReserved*%',
  'G04 #@! TO.AperFunction,Conductor*',
])('rejects reserved attribute syntax %s in the modern grammar', (command) => {
  const source = command + 'M02*';
  expect(parseGerber(source, { allowLegacySyntax: false }).diagnostics).toEqual([
    expect.objectContaining({
      code: 'INVALID_PARAMETER',
      severity: 'error',
      span: expect.objectContaining({ startOffset: 0, endOffset: command.length }),
    }),
  ]);
  expect(parseGerber(source).diagnostics).toEqual([]);
});

it('accepts named deletion and recognised and custom attribute scopes', () => {
  const source = '%TF.SameCoordinates*%%TAColour,green*%%TO.C,U1*%%TD.C*%%TDColour*%M02*';
  expect(parseGerber(source, { allowLegacySyntax: false }).diagnostics).toEqual([]);
});

it.each(['G36*G37*', 'G36*G01*X0Y0D02*G37*', 'G36*X0Y0D01*G37*'])(
  'requires a D02 to start the region in %s',
  (body) => {
    expect(parseGerber(body + 'M02*', { allowLegacySyntax: false }).diagnostics[0]).toMatchObject({
      code: 'INVALID_REGION',
      span: { startOffset: 4 },
    });
  },
);

it.each(['%TD.N,ignored*%', '%TO.bad.name,x*%', 'G04 #@! TO.,x*'])(
  'diagnoses invalid attribute syntax %s',
  (command) => {
    expect(
      parseGerber(header + command + 'M02*').diagnostics.some(
        (d) => d.code === 'INVALID_PARAMETER',
      ),
    ).toBe(true);
  },
);

const header = '%FSLAX36Y36*%%MOMM*%%ADD10C,2*%D10*';
describe('explicit historical syntax', () => {
  it('accepts a standalone leading delimiter with lossless spans and unchanged F001 geometry', async () => {
    const reference = readFileSync('tests/fixtures/gerber/f001-circle-flash.gbr', 'utf8');
    for (const prefix of ['*\n', ' \r\n*\r\n', '*\r', '*']) {
      const source = prefix + reference;
      for (const input of [source, new TextEncoder().encode(source)]) {
        const parsed = parseGerber(input);
        expect(parsed.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
        expect(parsed.diagnostics[0]).toMatchObject({ code: 'LEGACY_SYNTAX', severity: 'warning' });
        expect(parsed.commands[0]).toMatchObject({ kind: 'comment', text: '', raw: '*' });
        for (const command of parsed.commands)
          expect(source.slice(command.span.startOffset, command.span.endOffset)).toBe(command.raw);
      }
      const actual = interpretGerber(source).geometry,
        expected = interpretGerber(reference).geometry;
      if (!actual || !expected) throw new Error('Missing approved F001 geometry');
      const { sourceOperations: actualSources, ...actualArtwork } = actual;
      const { sourceOperations: expectedSources, ...expectedArtwork } = expected;
      expect(actualArtwork).toEqual(expectedArtwork);
      expect(actualSources?.[0]?.metadata.span.startOffset).toBe(
        (expectedSources?.[0]?.metadata.span.startOffset ?? 0) + prefix.length,
      );
      const [layer] = await importFiles(
        [{ name: 'leading-star.gbr', size: source.length, text: async () => source }],
        () => 'leading-star',
      );
      expect(layer?.state).toBe('ready');
      expect(layer?.geometry?.areaMm2).toBeCloseTo(Math.PI, 10);
      expect(layer?.boundsMm).toEqual({ min: { x: 4, y: 3 }, max: { x: 6, y: 5 } });
      expect(parseGerber(source, { allowLegacySyntax: false }).diagnostics[0]?.severity).toBe(
        'error',
      );
    }
  });
  it('still rejects missing comment terminators and empty commands away from the start', () => {
    for (const source of [
      `*\nG04 missing\n${header}X0Y0D03*M02*`,
      '*\nG04 missing',
      `${header}*X0Y0D03*M02*`,
      `${header}%*%X0Y0D03*M02*`,
      `${header}X0Y0D03*M02**`,
      '*',
    ]) {
      const result = interpretGerber(source);
      expect(result.geometry).toBeNull();
      expect(result.diagnostics.some((d) => d.severity === 'error')).toBe(true);
    }
    expect(
      parseGerber(`*${header}X0Y0D03*M02*`, { maxCommands: 1 }).diagnostics.some(
        (d) => d.code === 'RESOURCE_LIMIT' && d.severity === 'error',
      ),
    ).toBe(true);
  });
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
      const result = interpretGerber(`${header}${control}X0Y0D03*M02*`, {
        skipUnknownCommands: false,
      });
      expect(result.geometry).toBeNull();
      expect(result.diagnostics.some((d) => d.code === 'UNSUPPORTED_G_CODE')).toBe(true);
    }
  });
  it('does not broaden compatibility to arbitrary unknown transforms', () => {
    expect(interpretGerber(`%ICUNKNOWN*%${header}X0Y0D03*M02*`).geometry).toBeNull();
    expect(interpretGerber(`${header}G99X0Y0D03*M02*`).geometry).toBeNull();
  });
});

it('accepts current zero-size markers, wrapped fields and padded repeat counts', () => {
  const result = parseGerber(
    '%FSLAX26Y26*%%MOMM*%%TFUser,one,\r\ntwo*%%ADD10C,0*%D10*%SRX02Y01I1J0*%X0Y0D03*%SR*%M02*',
    { allowLegacySyntax: false },
  );
  expect(result.diagnostics).toEqual([]);
});
it.each([
  '%AMC*1,1,2,0,0*%',
  '%ABD11*%%ADD11C,1*%%AB*%',
  'X0Y0D02*X1000000Y0D01*',
  'X0Y0D02*G75*G03*X2000000Y0I1000000D01*',
  'G01X0Y0D01*',
])('rejects invalid modern state %s', (body) => {
  expect(
    interpretGerber(header + body + 'M02*', { allowLegacySyntax: false }).diagnostics.some(
      (d) => d.severity === 'error',
    ),
  ).toBe(true);
});

it.each([
  '%AMUnused*999,1*%',
  '%AMUnused*1,1,1,0*%',
  '%AMUnused*01,1,1,0,0*%',
  '%AMUnused*$1=1*$01=2*%',
  '%AMUnused*4,1,4,0,0,1,0,1,1,0,0,0*%',
  '%ADD10Unused.bad,1*%',
  'G01G03*',
  'X0Y0D002*',
  'X0I0D01*',
  'G04 invalid %*',
  'G04 \\u012*',
  'G04 \\U00110000*',
])('checks modern grammar even without an instantiated aperture: %s', (body) => {
  expect(
    parseGerber(body + 'M02*', { allowLegacySyntax: false }).diagnostics.some(
      (d) => d.severity === 'error' && !!d.span,
    ),
  ).toBe(true);
});
it('retains folded comment attributes and raw source spans', () => {
  const raw = 'G04 #@! TA.AperFunction,SMDPad,\r\nCuDef*';
  expect(parseGerber(raw + 'M02*', { allowLegacySyntax: false }).commands[0]).toMatchObject({
    raw,
    parameter: { code: 'TA', fields: ['SMDPad', 'CuDef'] },
  });
});

it.each([
  ['--2', '-(-2)'],
  ['3+-1', '3+(-1)'],
  ['-1x-2', '(-1)x(-2)'],
  ['2/--1', '2/(-(-1))'],
])('requires unary signs to start an expression in strict macros (%s)', (old, modern) => {
  const macro = (expression: string) =>
    '%FSLAX66Y66*%%MOMM*%%AMDisk*1,1,' + expression + ',0,0*%%ADD10Disk*%D10*X0Y0D03*M02*';
  const historical = macro(old);
  const strict = interpretGerber(historical, { allowLegacySyntax: false });
  expect(strict.geometry).toBeNull();
  expect(strict.diagnostics).toContainEqual(
    expect.objectContaining({
      code: 'INVALID_EXPRESSION',
      span: expect.objectContaining({ startOffset: historical.indexOf('1,1,') }),
    }),
  );
  for (const [input, allowLegacySyntax] of [
    [historical, true],
    [macro(modern), false],
  ] as const) {
    const result = interpretGerber(input, { allowLegacySyntax });
    expect(result.diagnostics).toEqual([]);
    expect(result.geometry?.areaMm2).toBeCloseTo(Math.PI, 12);
  }
});

it('keeps macro comments single-line while allowing folded modifier fields', () => {
  const comment = '0 diamètre, fractionné*';
  const source = (text: string) => '%AMDisk*' + text + '1,1,\r\n2,0,0*%M02*';
  expect(parseGerber(source(comment), { allowLegacySyntax: false }).diagnostics).toEqual([]);
  const folded = comment.replace(', ', ',\r\n');
  const result = parseGerber(source(folded), { allowLegacySyntax: false });
  expect(result.diagnostics).toEqual([
    expect.objectContaining({
      code: 'INVALID_MACRO',
      span: expect.objectContaining({
        startOffset: '%AMDisk*'.length,
        endOffset: '%AMDisk*'.length + folded.length,
      }),
    }),
  ]);
  expect(parseGerber(source(folded)).diagnostics).toEqual([]);
});

it('admits large finite macro assignments while checking derived dimensions and overflow', async () => {
  const prefix = '%FSLAX66Y66*%%MOMM*%%AMDisk*';
  const suffix = '*%%ADD10Disk*%D10*X2000000Y3000000D03*M02*';
  const input = prefix + '$1=2000000000000*$2=$1/1000000000000*1,1,$2,0,0' + suffix;
  const strict = interpretGerber(input, { allowLegacySyntax: false });
  expect(strict.diagnostics).toEqual([]);
  expect(strict.geometry?.areaMm2).toBeCloseTo(Math.PI, 12);
  const [layer] = await importFiles([new File([input], 'finite.gbr')], () => 'finite');
  expect(layer?.state).toBe('ready');
  expect(layer?.geometry?.boundsMm).toEqual({ min: { x: 1, y: 2 }, max: { x: 3, y: 4 } });
  for (const [statement, message] of [
    ['1,1,2000000000000,0,0', 'physical coordinates and dimensions exceed'],
    [`$1=1/(1${'0'.repeat(308)}x10)*1,1,$1,0,0`, 'Non-finite macro expression result'],
  ] as const) {
    const result = interpretGerber(prefix + statement + suffix, { allowLegacySyntax: false });
    expect(result.geometry).toBeNull();
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ severity: 'error', message: expect.stringContaining(message) }),
    );
  }
});

it('ignores the unused step of a single-copy SR axis before converting units', () => {
  const unused = '1' + '0'.repeat(308);
  const prefix = '%FSLAX66Y66*%%MOIN*%%ADD10C,0.02*%D10*';
  const body = 'X0Y0D03*%SR*%M02*';
  for (const [repeat, max] of [
    [`X2Y1I0.1J${unused}`, { x: 2.794, y: 0.254 }],
    [`X1Y2I${unused}J0.1`, { x: 0.254, y: 2.794 }],
  ] as const) {
    const result = interpretGerber(`${prefix}%SR${repeat}*%${body}`, { allowLegacySyntax: false });
    expect(result.diagnostics).toEqual([]);
    expect(result.geometry).toMatchObject({ components: 2, holes: 0 });
    expect(result.geometry?.areaMm2).toBeCloseTo(2 * Math.PI * 0.254 ** 2, 12);
    expect(result.geometry?.boundsMm?.max.x).toBeCloseTo(max.x, 12);
    expect(result.geometry?.boundsMm?.max.y).toBeCloseTo(max.y, 12);
  }
  for (const active of [`X2Y1I${unused}J0`, `X1Y2I0J${unused}`]) {
    const source = `${prefix}%SR${active}*%${body}`;
    const result = interpretGerber(source, { allowLegacySyntax: false });
    expect(result.geometry).toBeNull();
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: 'RESOURCE_LIMIT',
        message: 'Active step-and-repeat distance overflows millimetres.',
        span: expect.objectContaining({ startOffset: source.indexOf('%SR*%') }),
      }),
    ]);
  }
});

it('skips unsupported commands by default with source-located warnings', () => {
  const source = '%FSLAX36Y36*%%MOMM*%%ADD10C,1*%D10*X0Y0D03*%ZZfuture*%G99*X2000000D03*M02*';
  const provisional = interpretGerber(source, { allowLegacySyntax: false });
  expect(provisional.geometry?.components).toBe(2);
  expect(provisional.geometry?.areaMm2).toBeCloseTo(Math.PI / 2, 12);
  expect(provisional.geometry?.boundsMm).toEqual({
    min: { x: -0.5, y: -0.5 },
    max: { x: 2.5, y: 0.5 },
  });
  expect(provisional.diagnostics).toEqual(
    ['%ZZfuture*%', 'G99*'].map((raw) =>
      expect.objectContaining({
        severity: 'warning',
        code: 'UNSUPPORTED_GEOMETRY',
        span: expect.objectContaining({
          startOffset: source.indexOf(raw),
          endOffset: source.indexOf(raw) + raw.length,
        }),
      }),
    ),
  );
  expect(interpretGerber(source, { skipUnknownCommands: false }).geometry).toBeNull();
});

it('stops interpretation when diagnostics exhaust the parser budget during recovery', () => {
  const source = `${header}G54D10*G99*X0Y0D03*M02*`;
  const result = interpretGerber(source, { maxDiagnostics: 2 });
  expect(result.geometry).toBeNull();
  expect(result.diagnostics).toEqual([
    expect.objectContaining({ code: 'LEGACY_SYNTAX', severity: 'warning' }),
    expect.objectContaining({
      code: 'RESOURCE_LIMIT',
      severity: 'error',
      message: expect.stringContaining('remaining input was not parsed'),
    }),
  ]);
});

it('skips an extension without changing a known region state', () => {
  const source =
    '%FSLAX36Y36*%%MOMM*%G01*G36*G99*X0Y0D02*' +
    '%ZZfuture*%X1000000D01*Y1000000D01*X0D01*Y0D01*G37*M02*';
  const result = interpretGerber(source, { allowLegacySyntax: false });
  expect(result.diagnostics.map(({ code }) => code)).toEqual([
    'UNSUPPORTED_GEOMETRY',
    'UNSUPPORTED_GEOMETRY',
  ]);
  expect(result.geometry?.areaMm2).toBe(1);
  expect(
    interpretGerber(source.replace('G99*', 'D10*'), { allowLegacySyntax: false }).geometry,
  ).toBeNull();
});

it('locates low source resolution at FS and accepts the six-decimal control', () => {
  const lowResolution = '%FSLAX32Y32*%';
  const suffix = '%MOMM*%%ADD10C,1*%D10*';
  const low = interpretGerber(`${lowResolution}${suffix}X125Y0D03*M02*`);
  const modern = interpretGerber(`%FSLAX36Y36*%${suffix}X1250000Y0D03*M02*`);
  expect(low.diagnostics).toEqual([
    expect.objectContaining({
      code: 'LEGACY_FORMAT',
      severity: 'warning',
      span: expect.objectContaining({ startOffset: 0, endOffset: lowResolution.length }),
    }),
  ]);
  expect(modern.diagnostics).toEqual([]);
  expect(modern.geometry?.boundsMm).toEqual({
    min: { x: 0.75, y: -0.5 },
    max: { x: 1.75, y: 0.5 },
  });
  expect(low.geometry?.boundsMm).toEqual(modern.geometry?.boundsMm);
});

it.each(['%FSLAXfoo*%', '%MOna*%', '%LPbad*%', 'X1Y.D03*', 'G01X*', 'M02X0*'])(
  'rejects the malformed known command %s during extension recovery',
  (word) => {
    const source = '%FSLAX36Y36*%%MOMM*%%ADD10C,1*%D10*X0Y0D03*' + word + 'M02*';
    const result = interpretGerber(source);
    expect(result.geometry).toBeNull();
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        span: expect.objectContaining({ startOffset: source.indexOf(word) }),
      }),
    );
  },
);

it('distinguishes an explicitly closed identity repeat from a historical marker', () => {
  const body = header + '%SRX1Y1I0J0*%X0Y0D03*%SR*%';
  expect(interpretGerber(body + 'M02*').diagnostics).toEqual([]);
  expect(interpretGerber(body + 'X1000000D03*M02*').geometry).toBeNull();
});

it.each([
  '%ICAS*%',
  '%FSDAX26Y26*%',
  '%FSLAN2X26Y26*%',
  'X0Y0IJ0D01*',
  'M02*%MOMM*',
  '%ADD2147483648C,1*%',
  'D2147483648*',
  '%ABD2147483648*%%AB*%',
  '%SRX2147483648Y1I0J0*%%SR*%',
  '%ADD10C,1e-3*%',
  '%LS' + '9'.repeat(309) + '*%',
])('rejects malformed or out-of-range modern words: %s', (body) => {
  expect(
    parseGerber(body + 'M02*', { allowLegacySyntax: false }).diagnostics.some(
      (d) => d.severity === 'error',
    ),
  ).toBe(true);
});

it('admits the maximum D-code and twelve-digit FS coordinates independently', () => {
  const source =
    '%FSLAX66Y66*%%MOMM*%%ADD2147483647C,0.1*%D2147483647*X123456789012Y-123456789012D03*M02*';
  expect(parseGerber(source, { allowLegacySyntax: false }).diagnostics).toEqual([]);
});

it('requires AB inside SR to close before the repeat', () => {
  const prefix = '%FSLAX36Y36*%%MOMM*%%SRX2Y1I1J0*%%ABD11*%';
  const strict = { allowLegacySyntax: false };
  expect(parseGerber(prefix + '%AB*%%SR*%M02*', strict).diagnostics).toEqual([]);
  expect(parseGerber(prefix + '%SR*%%AB*%M02*', strict).diagnostics).toContainEqual(
    expect.objectContaining({
      severity: 'error',
      span: expect.objectContaining({ startOffset: prefix.length }),
    }),
  );
});

it('accepts the signed integer ceiling and rejects overflowing macro variables and decimals', () => {
  const strict = { allowLegacySyntax: false };
  const body =
    '%FSLAX36Y36*%%MOMM*%%AMtest*$2147483647=1*1,1,$2147483647,0,0,0*%%ADD2147483647test*%D2147483647*X0Y0D03*M02*';
  expect(parseGerber(body, strict).diagnostics).toEqual([]);
  for (const invalid of [
    body.replaceAll('$2147483647', '$2147483648'),
    body.replace('=1*', '=' + '9'.repeat(309) + '*'),
  ])
    expect(parseGerber(invalid, strict).diagnostics).toContainEqual(
      expect.objectContaining({ severity: 'error', span: expect.any(Object) }),
    );
});
