import { interpretGerber, validateFabricationSet } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';

it.each([
  'TA.N,GND',
  'TF.FileFunction,Copper,L0,Top',
  'TA.DrillTolerance,-1,2',
  'TO.CSup,supplier',
  'TO.CMnt,Fiducial',
])('preserves the image while reporting %s', (command) => {
  const result = interpretGerber(
    '%FSLAX26Y26*%%MOMM*%%' + command + '*%%ADD10C,1*%D10*X0Y0D03*M02*',
  );
  expect(result.geometry?.components).toBe(1);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'ATTRIBUTE_SEMANTICS', span: expect.any(Object) }),
  );
});

it('checks manufacturing requirements separately', () => {
  const layer = {
    '.SameCoordinates': [],
    '.FilePolarity': ['Positive'],
    '.FileFunction': ['Copper', 'L1', 'Top'],
  };
  expect(validateFabricationSet([layer])).toEqual([]);
  expect(validateFabricationSet([layer, { ...layer, '.SameCoordinates': ['other'] }])).toHaveLength(
    2,
  );
  expect(validateFabricationSet([{}])).toHaveLength(3);
});

it('checks component placement and drill spans against the copper stack', () => {
  const layers = [
    ['Copper', 'L1', 'Top'],
    ['Copper', 'L2', 'Bot'],
    ['Component', 'L3', 'Bot'],
    ['Plated', '1', '3', 'Blind'],
  ].map((fn) => ({ '.FileFunction': fn, '.FilePolarity': ['Positive'], '.SameCoordinates': [] }));
  expect(validateFabricationSet(layers, true)).toEqual([
    'Missing separate profile.',
    'Layer 3: Component layer references missing copper.',
    'Layer 4: Drill span conflicts with stack.',
  ]);
});

it('accepts omitted inner copper only for an assembly set', () => {
  const layer = (...fn: string[]) => ({
    '.FileFunction': fn,
    '.FilePolarity': [fn[0] === 'Soldermask' ? 'Negative' : 'Positive'],
    '.SameCoordinates': ['Board'],
  });
  const assembly = [
    layer('Profile', 'NP'),
    layer('Copper', 'L1', 'Top'),
    layer('Copper', 'L4', 'Bot'),
    layer('Component', 'L1', 'Top'),
    layer('Component', 'L4', 'Bot'),
    layer('Soldermask', 'Top'),
    layer('Soldermask', 'Bot'),
    layer('Legend', 'Top'),
    layer('Legend', 'Bot'),
    layer('Plated', '1', '4', 'PTH'),
    layer('NonPlated', '1', '4', 'NPTH'),
  ];
  expect(validateFabricationSet(assembly, 'assembly')).toEqual([]);
  expect(validateFabricationSet(assembly.slice(1), 'assembly')).toEqual([]);
  expect(
    validateFabricationSet([...assembly, layer('Component', 'L4', 'Bot')], 'assembly'),
  ).toContain('Layer 12: Multiple component files for the same copper face.');
  expect(validateFabricationSet(assembly, true)).toContain(
    'Duplicate or missing copper layer numbers.',
  );
  expect(
    validateFabricationSet([...assembly, layer('Plated', '1', '2', 'Blind')], 'assembly'),
  ).toEqual([]);
  expect(
    validateFabricationSet(
      [...assembly, layer('Component', 'L2', 'Top'), layer('Plated', '1', '5', 'Blind')],
      'assembly',
    ),
  ).toEqual([
    'Layer 12: Component layer references missing copper.',
    'Layer 13: Drill span conflicts with stack.',
  ]);
});

it('checks declared mask indices, V-cut sides and project revisions without requiring optional files', () => {
  const layer = (fn: string[], revision = 'a') => ({
    '.FileFunction': fn,
    '.FilePolarity': ['Positive'],
    '.SameCoordinates': [],
    '.ProjectId': ['Board', 'f81d4fae-7dec-11d0-a765-00a0c91e6bf6', revision],
  });
  const profile = layer(['Profile', 'NP']);
  const copper = layer(['Copper', 'L1', 'Top']);
  const mask = layer(['Soldermask', 'Top']);
  const scoring = layer(['Vcut', 'Top']);
  expect(validateFabricationSet([profile, copper], true)).toEqual([]);
  expect(
    validateFabricationSet([profile, copper, mask, scoring, layer(['Vcut', 'Bot'])], true),
  ).toEqual([]);
  expect(
    validateFabricationSet(
      [profile, copper, mask, scoring, layer(['Soldermask', 'Top', '3'], 'b')],
      true,
    ),
  ).toEqual([
    'Conflicting project identifiers or revisions.',
    'V-cut requires either one common file or separate Top and Bot files.',
    'Soldermask Top has duplicate or missing layer indices.',
  ]);
});

it('reports a component pin without a matching main reference', () => {
  const result = interpretGerber(
    '%FSLAX26Y26*%%MOMM*%%TF.FileFunction,Component,L2,Top*%%TA.AperFunction,ComponentPin*%%ADD10C,0.1*%D10*%TO.P,U1,2*%X0Y0D03*M02*',
  );
  expect(result.diagnostics.map((d) => d.message)).toEqual(['Missing ComponentMain for U1.']);
});
it.each([
  'TF.CreationDate,2026-02-30T00:00:00Z',
  'TF.ProjectId,P,id,R',
  'TF.GenerationSoftware,V,A',
  'TA.DrillTolerance,0,1',
])('diagnoses malformed %s', (command) => {
  expect(
    interpretGerber('%FSLAX26Y26*%%MOMM*%%' + command + '*%M02*').diagnostics.some(
      (d) => d.code === 'ATTRIBUTE_SEMANTICS',
    ),
  ).toBe(true);
});

it('checks source centreline closure even with zero material', () => {
  const start =
    '%FSLAX26Y26*%%MOMM*%%TF.FileFunction,Profile,NP*%%ADD10C,0*%D10*G01*X0Y0D02*X1000000D01*Y1000000D01*';
  const issues = (suffix: string) =>
    interpretGerber(start + suffix + 'M02*').diagnostics.filter(
      (d) => d.code === 'MANUFACTURING_PATH',
    );
  expect(issues('')).toHaveLength(1);
  expect(issues('X0Y0D01*')).toEqual([]);
});

// Exercise each standard function independently. Scope and qualifiers are
// semantic metadata, so invalid cases must leave the image language usable.
const functions = {
  FileFunction: [
    'Copper,L01,Top,Signal',
    'Copper,L2,Inr,Plane',
    'Copper,L3,Bot,Hatched',
    'Component,L2,Top',
    'Plated,1,2,PTH,Drill',
    'NonPlated,1,2,NPTH,Rout',
    'Profile,NP',
    'Profile,P',
    ...'Soldermask Legend Carbonmask Goldmask Heatsinkmask Peelablemask Silvermask Tinmask'
      .split(' ')
      .map((v) => v + ',Top,1'),
    ...'Paste Glue Depthrout Pads AssemblyDrawing Vcut'.split(' ').map((v) => v + ',Bot'),
    ...'Viafill Drillmap FabricationDrawing Vcutmap ArrayDrawing'.split(' '),
    'Other,Custom',
    'OtherDrawing,Custom',
  ],
  AperFunction: [
    ...'BackDrill CastellatedDrill WasherPad ComponentPad ConnectorPad HeatsinkPad ViaPad TestPad CastellatedPad ThermalReliefPad AntiPad Conductor EtchedComponent NonConductor CopperBalancing Border ComponentMain ComponentPin Profile NonMaterial Material'.split(
      ' ',
    ),
    'ViaDrill,VII',
    'ComponentDrill,PressFit',
    'MechanicalDrill,Tooling',
    'SMDPad,CuDef',
    'BGAPad,SMDef',
    'FiducialPad,Local',
    'ComponentOutline,Body',
    ...'Other OtherCopper OtherPad OtherDrill'.split(' ').map((v) => v + ',Custom'),
  ],
};
for (const [name, values] of Object.entries(functions)) {
  it.each(values)('checks ' + name + ' %s and its scope', (value) => {
    const scope = name === 'FileFunction' ? 'TF' : 'TA';
    const source = (domain: string) =>
      '%FSLAX26Y26*%%MOMM*%%' + domain + '.' + name + ',' + value + '*%M02*';
    expect(
      interpretGerber(source(scope)).diagnostics.filter((d) => d.code === 'ATTRIBUTE_SEMANTICS'),
    ).toEqual([]);
    expect(
      interpretGerber(source('TO')).diagnostics.some((d) => d.code === 'ATTRIBUTE_SEMANTICS'),
    ).toBe(true);
  });
}

it.each([
  { step: 100_000, dy: 0, painted: true },
  { step: 100_000, dy: 2_000_000, painted: true },
  { step: 400_000, dy: 2_000_000, painted: false },
])(
  'advises on overlapping copper strokes with pitch $step and rise $dy',
  ({ step, dy, painted }) => {
    const source =
      '%FSLAX26Y26*%%MOMM*%%TF.FileFunction,Copper,L1,Top*%%ADD10C,0.2*%D10*G01*' +
      Array.from({ length: 8 }, (_, i) => {
        const path = [`X0Y${i * step}`, `X2000000Y${i * step + dy}`];
        if (i % 2) path.reverse();
        return `${path[0]}D02*${path[1]}D01*`;
      }).join('') +
      'M02*';
    const result = interpretGerber(source);
    expect(result.geometry?.components).toBe(painted ? 1 : 8);
    expect(result.diagnostics.some((d) => d.code === 'POSSIBLE_PAINTED_POUR')).toBe(painted);
  },
);

it('advises when separate copper regions form a common clearance', () => {
  const header = '%FSLAX66Y66*%%MOMM*%%TF.FileFunction,Copper,L1,Top*%';
  const region = (left: number, bottom: number, right: number, top: number) =>
    `G36*X${left}000000Y${bottom}000000D02*X${right}000000D01*Y${top}000000D01*X${left}000000D01*Y${bottom}000000D01*G37*`;
  const sliced =
    header + region(0, 0, 4, 1) + region(0, 3, 4, 4) + region(0, 1, 1, 3) + region(3, 1, 4, 3);
  const explicit = header + region(0, 0, 4, 4) + '%LPC*%' + region(1, 1, 3, 3);
  const cutIn =
    header +
    'G36*X0Y1000000D02*Y0D01*X4000000D01*Y4000000D01*X0D01*Y1000000D01*' +
    'X1000000D01*Y3000000D01*X3000000D01*Y1000000D01*X1000000D01*X0D01*G37*';
  const describe = (source: string) => {
    const result = interpretGerber(source + 'M02*');
    expect(result.geometry).toMatchObject({ components: 1, holes: 1, areaMm2: 12 });
    return result.diagnostics.filter(({ code }) => code === 'POSSIBLE_SLICED_POUR');
  };
  expect(describe(sliced)).toMatchObject([{ severity: 'warning', span: { startLine: 1 } }]);
  expect(describe(explicit)).toEqual([]);
  expect(describe(cutIn)).toEqual([]);
});

it.each(['Soldermask,Top', 'Paste,Bot', 'Copper,L2,Inr'])('checks pad use on %s', (file) => {
  const source =
    '%FSLAX26Y26*%%MOMM*%%TF.FileFunction,' +
    file +
    '*%%TA.AperFunction,SMDPad,CuDef*%%ADD10C,1*%D10*X0Y0D03*M02*';
  expect(interpretGerber(source).diagnostics.some((d) => d.code === 'OBJECT_SEMANTICS')).toBe(true);
});

const componentMain =
  '%FSLAX26Y26*%%MOMM*%%TF.FileFunction,Component,L1,Top*%' +
  '%TA.AperFunction,ComponentMain*%%ADD10C,0.3*%D10*%TO.C,U1*%';

it.each('CRot CMfr CMPN CVal CMnt CFtp CPgN CPgD CHgt CLbN CLbD CSup'.split(' '))(
  'locates a leaked .%s on the pin and honours TD',
  (name) => {
    const value = name === 'CSup' ? 'supplier,part' : name === 'CMnt' ? 'SMD' : '1';
    const source =
      componentMain +
      '%TO.' +
      name +
      ',' +
      value +
      '*%X0Y0D03*' +
      '%TA.AperFunction,ComponentPin*%%ADD11C,0.1*%D11*%TO.P,U1,2*%X1000000Y0D03*' +
      '%TD.' +
      name +
      '*%X2000000Y0D03*M02*';
    expect(interpretGerber(source).diagnostics).toMatchObject([
      {
        code: 'OBJECT_SEMANTICS',
        message: 'Component characteristics require a ComponentMain flash.',
        span: { startOffset: source.indexOf('X1000000') },
      },
    ]);
  },
);

it.each([
  ['0', '%LR45*%', false],
  ['90', '', true],
  ['30', '%LMX*%%LR30*%', true],
  ['30', '%LMXY*%%LR30*%', false],
] as const)(
  'checks the placed key-pin diamond at %s degrees with %s',
  (angle, transform, valid) => {
    const source =
      componentMain +
      'X0Y0D03*%TA.AperFunction,ComponentPin*%%ADD11P,0.36X4X' +
      angle +
      '*%D11*%TO.P,U1,1*%' +
      transform +
      'X1000000Y0D03*M02*';
    expect(interpretGerber(source).diagnostics.map((d) => d.message)).toEqual(
      valid ? [] : ['ComponentPin requires a pin marker flash and .P.'],
    );
  },
);

it('accepts a copper block pad and checks its terminal reference', () => {
  const source =
    '%FSLAX26Y26*%%MOMM*%%TF.FileFunction,Copper,L1,Top*%%ADD10C,1*%' +
    '%TA.AperFunction,ComponentPad*%%ABD11*%D10*X0Y0D03*%AB*%D11*%TO.C,U1*%%TO.P,U2,1*%X0Y0D03*M02*';
  expect(interpretGerber(source).diagnostics.map((d) => d.message)).toEqual([
    'Pin and component references disagree.',
  ]);
});

it.each([
  ['0.05', 0],
  ['0.1', 4],
] as const)('checks scaled outline width for %s mm', (diameter, count) => {
  const source =
    componentMain +
    'X0Y0D03*%TA.AperFunction,ComponentOutline,Body*%%ADD11C,' +
    diameter +
    '*%D11*%LS2*%G01*X0Y0D02*X1000000D01*Y1000000D01*X0D01*Y0D01*M02*';
  expect(interpretGerber(source).diagnostics.map((d) => d.message)).toEqual(
    Array(count).fill('ComponentOutline requires circular draws and .C.'),
  );
});

it('detects polarity fragments and dangling references even without a copper stack', () => {
  const layer = (fn: string[], polarity = 'Positive') => ({
    '.FileFunction': fn,
    '.FilePolarity': [polarity],
    '.SameCoordinates': [],
  });
  const layers = [
    layer(['Profile', 'NP']),
    layer(['Profile', 'NP'], 'Negative'),
    layer(['Component', 'L2', 'Bot']),
    layer(['Plated', '1', '2', 'PTH']),
  ];
  expect(validateFabricationSet(layers, true)).toEqual([
    'Layer 2: Conflicting polarities for the same layer function.',
    'Missing copper stack.',
    'Multiple separate profiles.',
    'Layer 3: Component layer references missing copper.',
    'Layer 4: Drill span conflicts with stack.',
  ]);
});

it('locates redundant flashes and possible painted pads without mistaking full arcs for dots', () => {
  const s =
    '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Copper,L1,Top*%%ADD10C,0.1*%D10*X0Y0D03*X0Y0D03*G01*X0Y0D01*G75*G03*X0Y0I1000000J0D01*M02*';
  const r = interpretGerber(s);
  expect(r.geometry).not.toBeNull();
  expect(r.diagnostics.map((d) => [d.code, d.span?.startOffset])).toEqual([
    ['POSSIBLE_PAINTED_PAD', s.indexOf('X0Y0D01')],
    ['REDUNDANT_FLASH', s.lastIndexOf('X0Y0D03')],
  ]);
});

it('diagnoses repeated copper draws within one polarity run', () => {
  const start = '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Copper,L1,Top*%%ADD10C,0.2*%D10*G01*';
  const segment = 'X0Y0D02*X2000000D01*';
  const source =
    start +
    segment +
    'X1000000Y3000000D03*' +
    segment +
    '%LPC*%' +
    segment +
    '%LPD*%' +
    segment +
    'M02*';
  const diagnostics = interpretGerber(source).diagnostics;
  expect(diagnostics.map(({ code }) => code)).toEqual(['REDUNDANT_DRAW']);
  expect(diagnostics[0]?.span?.startOffset).toBe(
    source.indexOf('X2000000D01*', start.length + segment.length),
  );
});

const copperHeader = '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Copper,L1,Top*%';
const originFlash = 'X0Y0D03*';

it('compares flash attributes by value and distinguishes aperture reassignments', () => {
  const attributes =
    copperHeader +
    '%ADD10C,1*%D10*%TONet,A*%%TOGroup,1*%' +
    originFlash +
    '%TD*%%TOGroup,1*%%TONet,A*%' +
    originFlash +
    '%TONet,B*%' +
    originFlash +
    'M02*';
  const reassigned =
    copperHeader +
    '%ADD10C,0.5*%D10*' +
    originFlash +
    '%ADD10C,1*%D10*' +
    originFlash.repeat(2) +
    'M02*';
  for (const [source, duplicate] of [
    [attributes, attributes.indexOf(originFlash, attributes.indexOf(originFlash) + 1)],
    [reassigned, reassigned.lastIndexOf(originFlash)],
  ] as const) {
    const result = interpretGerber(source);
    expect(result.geometry?.areaMm2).toBeCloseTo(Math.PI / 4, 12);
    expect(result.diagnostics.filter(({ code }) => code === 'REDUNDANT_FLASH')).toEqual([
      expect.objectContaining({ span: expect.objectContaining({ startOffset: duplicate }) }),
    ]);
  }
});

it('compares fractional repeat positions with source decimals instead of rounded positions', () => {
  const source =
    copperHeader + '%ADD10C,0.1*%D10*%SRX2Y1I0.2J0*%X100000Y0D03*%SR*%X300000Y0D03*M02*';
  const result = interpretGerber(source);
  expect(result.geometry?.components).toBe(2);
  expect(result.geometry?.boundsMm?.min.x).toBeCloseTo(0.05, 12);
  expect(result.geometry?.boundsMm?.max.x).toBeCloseTo(0.35, 12);
  expect(result.geometry?.areaMm2).toBeCloseTo(Math.PI / 200, 12);
  expect(result.diagnostics).toEqual([
    expect.objectContaining({
      code: 'REDUNDANT_FLASH',
      span: expect.objectContaining({ startOffset: source.indexOf('X300000') }),
    }),
  ]);
  const distinct = source.replace('X300000', 'X0.30000000000000000001');
  expect(interpretGerber(distinct).diagnostics.map(({ code }) => code)).not.toContain(
    'REDUNDANT_FLASH',
  );
});

it.each([
  ['MM', '%MIA1B0*%%SFA2B1*%', '0.4', '100000', '-100000'],
  ['IN', '', '0.2', '100000', '300000'],
])(
  'checks repeat positions in physical coordinates with units %s',
  (units, legacy, pitch, x, copy) => {
    const source =
      copperHeader.replace('%MOMM*%', `%MO${units}*%`) +
      `${legacy}%ADD10C,0.1*%D10*%SRX2Y1I${pitch}J0*%X${x}Y0D03*%SR*%X${copy}Y0D03*M02*`;
    const result = interpretGerber(source);
    expect(result.geometry?.components).toBe(2);
    expect(result.diagnostics.filter(({ code }) => code === 'REDUNDANT_FLASH')).toEqual([
      expect.objectContaining({
        span: expect.objectContaining({ startOffset: source.lastIndexOf(`X${copy}`) }),
      }),
    ]);
  },
);

it('recognises a fractional arc repeat at a direct and reversed centreline', () => {
  const source =
    copperHeader +
    '%ADD10C,0.2*%D10*G75*%SRX2Y1I4.2J0*%X100000Y1000000D02*G02*X1100000Y0I0J-1000000D01*' +
    '%SR*%X5300000Y0D02*G03*X4300000Y1000000I-1000000J0D01*M02*';
  const result = interpretGerber(source);
  expect(result.geometry?.components).toBe(2);
  expect(result.geometry?.areaMm2).toBeCloseTo(0.22 * Math.PI, 12);
  expect(result.diagnostics).toEqual([
    expect.objectContaining({
      code: 'REDUNDANT_DRAW',
      span: expect.objectContaining({ startOffset: source.indexOf('X4300000') }),
    }),
  ]);
});

it('recognises a complete circular draw from another starting phase', () => {
  const source =
    copperHeader +
    '%ADD10C,0.2*%D10*G75*X1000000Y0D02*G03*X1000000Y0I-1000000J0D01*' +
    'X0Y1000000D02*G02*X0Y1000000I0J-1000000D01*M02*';
  const result = interpretGerber(source);
  expect(result.geometry?.areaMm2).toBeCloseTo(0.4 * Math.PI, 12);
  expect(result.diagnostics.map(({ code, span }) => [code, span?.startOffset])).toEqual([
    ['REDUNDANT_DRAW', source.indexOf('X0Y1000000I0J')],
  ]);
});

it('reports coincident zero-pitch copies once for a repeated block flash', () => {
  const source =
    copperHeader +
    '%ADD10C,1*%%ABD11*%D10*X0Y0D03*X1000000D03*%AB*%D11*%SRX3Y1I0J0*%X0Y0D03*%SR*%M02*';
  const result = interpretGerber(source);
  expect(result.geometry?.areaMm2).toBeCloseTo(Math.PI / 2, 12);
  expect(result.diagnostics.map(({ code, span }) => [code, span?.startOffset])).toEqual([
    ['REDUNDANT_FLASH', source.lastIndexOf('X0Y0D03')],
  ]);
});

it('compares arc repeats at their plotted positions', () => {
  const source =
    copperHeader +
    '%ADD10C,0.2*%D10*G75*%SRX2Y1I4J0*%X0Y1000000D02*G02*X1000000Y0I0J-1000000D01*' +
    '%SR*%X4000000Y1000000D02*X5000000Y0I0J-1000000D01*' +
    'X1000000Y0D02*G03*X0Y1000000I-1000000J0D01*M02*';
  const result = interpretGerber(source);
  expect(result.geometry?.components).toBe(2);
  expect(result.geometry?.areaMm2).toBeCloseTo(0.22 * Math.PI, 12);
  expect(result.diagnostics.map(({ code, span }) => [code, span?.startOffset])).toEqual([
    ['REDUNDANT_DRAW', source.indexOf('X5000000')],
    ['REDUNDANT_DRAW', source.indexOf('X0Y1000000I-1000000')],
  ]);
});

it('detects repeated legacy rectangular sweeps with reversed endpoints', () => {
  const source = copperHeader + '%ADD10R,0.5X0.25*%D10*G01*X0Y0D02*X2000000D01*X0D01*M02*';
  const result = interpretGerber(source);
  expect(result.geometry?.areaMm2).toBe(0.625);
  expect(result.diagnostics.filter(({ code }) => code === 'REDUNDANT_DRAW')).toEqual([
    expect.objectContaining({
      span: expect.objectContaining({ startOffset: source.indexOf('X0D01') }),
    }),
  ]);
});

it('warns once for a repeated complete block flash and accounts for clear exposures in mixed blocks', () => {
  const solid =
    copperHeader +
    '%ADD10C,1*%%ABD11*%D10*X0Y0D03*X1000000D03*%AB*%D11*' +
    originFlash.repeat(2) +
    'M02*';
  const mixed =
    copperHeader +
    '%ADD10C,1*%%ADD12C,0.5*%%ABD11*%D10*X0Y0D03*%LPC*%D12*X0Y0D03*%AB*%%LPD*%D11*' +
    originFlash +
    'D12*' +
    originFlash +
    'D11*' +
    originFlash +
    'M02*';
  const solidImage = interpretGerber(solid);
  const mixedImage = interpretGerber(mixed);
  expect(solidImage.geometry?.areaMm2).toBeCloseTo(Math.PI / 2, 12);
  expect(mixedImage.geometry?.areaMm2).toBeCloseTo((3 * Math.PI) / 16, 12);
  expect(solidImage.diagnostics).toEqual([
    expect.objectContaining({
      code: 'REDUNDANT_FLASH',
      span: expect.objectContaining({ startOffset: solid.lastIndexOf(originFlash) }),
    }),
  ]);
  expect(mixedImage.diagnostics).toEqual([]);
});

it.each([
  ['Drill', 1],
  ['Rout', 1],
  ['Mixed', 0],
] as const)('checks the %s label against holes and slots', (label, count) => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Plated,1,2,PTH,' +
    label +
    '*%%ADD10C,0.2*%D10*X0Y0D03*G01*X1000000Y0D02*X2000000D01*M02*';
  const result = interpretGerber(source);
  expect(result.diagnostics.map((d) => d.message)).toEqual(
    Array(count).fill('Drill/rout label conflicts with the object operation. Use Mixed for both.'),
  );
  expect(result.geometry?.boundsMm?.max.y).toBeCloseTo(0.1, 9);
});

it('flags drawing and assembly markers on physical copper', () => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Copper,L1,Top*%%TA.AperFunction,NonMaterial*%%ADD10C,1*%D10*X0Y0D03*%TA.AperFunction,ComponentMain*%%ADD11C,0.3*%D11*X3000000Y0D03*M02*';
  expect(interpretGerber(source).diagnostics.map((d) => d.message)).toEqual([
    'Drawing elements should be supplied separately from manufacturing data.',
    'Component markers belong on a Component layer.',
  ]);
});

it('finds declared drawing objects in a flashed nested block and locates the inner object once', () => {
  const artwork =
    copperHeader +
    '%TA.AperFunction,NonMaterial*%%ADD10C,1*%%TD.AperFunction*%' +
    '%ABD11*%D10*X0Y0D03*%AB*%%ABD12*%D11*X0Y0D03*%AB*%D12*';
  const repeats = '%SRX2Y1I2J0*%X0Y0D03*%SR*%';
  const material = '%ADD13C,1*%D13*X5000000Y0D03*M02*';
  const source = artwork + repeats + material;
  const result = interpretGerber(source);
  expect(result.geometry?.components).toBe(3);
  expect(result.geometry?.areaMm2).toBeCloseTo((3 * Math.PI) / 4, 12);
  expect(result.diagnostics).toEqual([
    expect.objectContaining({
      code: 'MIXED_DRAWING_DATA',
      span: expect.objectContaining({ startOffset: source.indexOf('X0Y0D03') }),
    }),
  ]);
  expect(interpretGerber(artwork + material).diagnostics).toEqual([]);
  const drawing = source.replace('Copper,L1,Top', 'FabricationDrawing');
  expect(interpretGerber(drawing).diagnostics).toEqual([]);
});

it('reserves copper flashes for pads and requires profile replicas to be paths or regions', () => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Copper,L1,Top*%%TA.AperFunction,Conductor*%%ADD10C,1*%D10*X0Y0D03*%TA.AperFunction,Profile*%%ADD11C,1*%D11*X3000000Y0D03*M02*';
  expect(interpretGerber(source).diagnostics.map((d) => d.message)).toEqual([
    'Reserve copper flashes for pads.',
    'Profile requires a closed path or region.',
  ]);
});

it('checks each zero-width profile cutout independently of the outside path', () => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Profile,NP*%%ADD10C,0*%D10*G01*X0Y0D02*X4000000D01*Y4000000D01*X0D01*Y0D01*X1000000Y1000000D02*X2000000D01*Y2000000D01*X1000000D01*Y1000000D01*M02*';
  expect(interpretGerber(source).diagnostics).toEqual([]);
  expect(interpretGerber(source.replace('Y1000000D01*M02', 'M02')).diagnostics).toContainEqual(
    expect.objectContaining({ code: 'MANUFACTURING_PATH', span: expect.any(Object) }),
  );
});

it('checks inch key and ordinary pin markers, including the required pin identifier', () => {
  const source =
    '%FSLAX36Y36*%%MOIN*%%TF.FileFunction,Component,L2,Bot*%%TA.AperFunction,ComponentMain*%%ADD10C,0.012*%%TA.AperFunction,ComponentPin*%%ADD11P,0.014X4*%%ADD12C,0.004*%D10*%TO.C,U1*%X0Y0D03*D11*%TO.P,U1,A1*%X100000Y0D03*D12*%TO.P,U1,A2*%X200000Y0D03*M02*';
  expect(interpretGerber(source).diagnostics).toEqual([]);
  expect(interpretGerber(source.replace(',A2*', ',*')).diagnostics.map((d) => d.message)).toEqual([
    'ComponentPin requires a pin marker flash and .P.',
  ]);
  expect(
    interpretGerber(componentMain.replace('C,0.3', 'C,0.1') + '%LS3*%X0Y0D03*M02*').diagnostics,
  ).toEqual([]);
});

it.each([
  [1000, false],
  [999, true],
  [0, true],
  [-100000, true],
] as const)('checks a circular profile cutout %s nm from a straight edge', (gap, conflict) => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Profile,NP*%%ADD10C,0*%D10*G01*X0Y0D02*X4000000D01*Y4000000D01*X0D01*Y0D01*G75*G03*X' +
    (2000000 + gap) +
    'Y2000000D02*I-1000000J0D01*M02*';
  const result = interpretGerber(source, { allowLegacySyntax: false });
  expect(result.diagnostics.map((d) => d.code)).toEqual(conflict ? ['MANUFACTURING_PATH'] : []);
  if (conflict) expect(result.diagnostics[0]?.span?.startOffset).toBe(source.indexOf('I-1000000'));
});

it('warns about a disconnected terminal macro but permits repeated flashes for one pad', () => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Copper,L1,Top*%%AMpair*1,1,1,0,0,0*1,1,1,2,0,0*%%ADD10pair*%D10*%TO.P,J1,1*%X0Y0D03*M02*';
  expect(interpretGerber(source).diagnostics.map((d) => d.code)).toEqual([
    'POSSIBLE_MULTIPLE_PADS',
  ]);
  expect(
    interpretGerber(source.replace('ADD10pair', 'ADD10C,1').replace('M02', 'X2000000Y0D03*M02'))
      .diagnostics,
  ).toEqual([]);
});

const profileHeader = '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Profile,NP*%%ADD10C,0*%D10*G01*';
const squareProfile = 'X0Y0D02*X4000000D01*Y4000000D01*X0D01*Y0D01*';

it('rejects a profile that exceeds the geometry budget before repeat expansion', () => {
  const source = profileHeader + '%SRX2Y1I5J0*%' + squareProfile + '%SR*%M02*';
  const result = interpretGerber(source, { maxGeometryVertices: 7 });
  expect(result.geometry).toBeNull();
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      severity: 'error',
      code: 'RESOURCE_LIMIT',
      message: expect.stringContaining('Repeated profile paths'),
    }),
  );
});

it.each([
  [1000, false],
  [999, true],
  [-100000, true],
] as const)('checks a profile cutout %s nm from a region edge', (gap, conflict) => {
  const source =
    profileHeader +
    'G36*' +
    squareProfile +
    'G37*G75*G03*X' +
    (2000000 + gap) +
    'Y2000000D02*I-1000000J0D01*M02*';
  expect(
    interpretGerber(source, { allowLegacySyntax: false }).diagnostics.map((d) => d.code),
  ).toEqual(conflict ? ['MANUFACTURING_PATH'] : []);
});

it.each([
  ['4.001', false],
  ['4.000999', true],
  ['4', true],
  ['3.9', true],
] as const)('checks repeated profile loops at %s mm pitch', (pitch, conflict) => {
  const source = profileHeader + '%SRX2Y1I' + pitch + 'J0*%' + squareProfile + '%SR*%M02*';
  expect(
    interpretGerber(source, { allowLegacySyntax: false }).diagnostics.map((d) => d.code),
  ).toEqual(conflict ? ['MANUFACTURING_PATH'] : []);
});
