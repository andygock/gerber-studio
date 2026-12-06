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
