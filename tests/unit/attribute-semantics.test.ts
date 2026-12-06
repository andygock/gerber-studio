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

it('advises on a repeated overlapping copper fill without rejecting the image', () => {
  const source =
    '%FSLAX26Y26*%%MOMM*%%TF.FileFunction,Copper,L1,Top*%%ADD10C,0.2*%D10*G01*' +
    Array.from({ length: 8 }, (_, i) => 'X0Y' + i * 100000 + 'D02*X2000000D01*').join('') +
    'M02*';
  const result = interpretGerber(source);
  expect(result.geometry?.components).toBe(1);
  expect(result.diagnostics.some((d) => d.code === 'POSSIBLE_PAINTED_POUR')).toBe(true);
});

it.each(['Soldermask,Top', 'Paste,Bot', 'Copper,L2,Inr'])('checks pad use on %s', (file) => {
  const source =
    '%FSLAX26Y26*%%MOMM*%%TF.FileFunction,' +
    file +
    '*%%TA.AperFunction,SMDPad,CuDef*%%ADD10C,1*%D10*X0Y0D03*M02*';
  expect(interpretGerber(source).diagnostics.some((d) => d.code === 'OBJECT_SEMANTICS')).toBe(true);
});
