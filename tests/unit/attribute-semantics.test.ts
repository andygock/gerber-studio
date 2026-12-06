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
