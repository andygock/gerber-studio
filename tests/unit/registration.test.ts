import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';
import type { Layer } from '../../apps/web/layers/order';
import { validateGerberRegistration } from '../../apps/web/layers/registration';

// Independent position and diameter arithmetic, 2026-12-06. The embedded component marker
// is at (2, 2) mm, equal to (1/10, 1/10) in only after moving it to (2.54, 2.54) mm.
// The 0.499999 mm radius copper land centred at (2.54, 2.54) mm misses (2, 2) mm by
// sqrt(2) × 0.54 − 0.499999 mm. The bore at (2, 2) mm spans L1–L4, so L4–L3 is a
// proper sub-span, and nominal backdrill diameters of 0.4 mm and 0.5 mm differ by 0.1 mm.
function layer(name: string, role: string, body: string, units = 'MM', frame = 'frame'): Layer {
  const source = `%FSLAX36Y36*%%MO${units}*%%TF.FileFunction,${role}*%%TF.FilePolarity,Positive*%%TF.SameCoordinates,${frame}*%${body}M02*`;
  const result = interpretGerber(source);
  expect(result.geometry).not.toBeNull();
  return {
    id: name,
    sourceName: name,
    displayName: name,
    source,
    sourceUnits: result.sourceUnits,
    attributes: result.fileAttributes,
    diagnostics: result.diagnostics,
    state: 'ready',
    parseResult: result.parseResult,
    geometry: result.geometry,
    boundsMm: result.geometry?.boundsMm ?? null,
    objectMetadata: result.objects,
    visible: true,
    colour: '#000000',
    opacity: 1,
  };
}

const component = (xy: number) =>
  layer(
    'Component',
    'Component,L2,Bot',
    `%TA.AperFunction,ComponentMain*%%ADD10C,0.3*%%TA.AperFunction,ComponentPin*%%ADD11C,0.1*%%TO.C,U1*%D10*X${xy}Y${xy}D03*%TO.P,U1,2*%D11*X${xy}Y${xy}D03*`,
  );
const copper = (frame = 'frame') =>
  layer(
    'Copper',
    'Copper,L2,Inr',
    '%ADD10C,0.039370*%%TO.P,U1,2*%D10*X100000Y100000D03*',
    'IN',
    frame,
  );
const plated = () =>
  layer(
    'Plated',
    'Plated,1,4,PTH',
    '%TA.AperFunction,ViaDrill*%%ADD10C,0.4*%D10*X2000000Y2000000D03*',
  );
const backdrill = (diameter: string, span = '4,3,Blind', x = '2000000') =>
  layer(
    'Backdrill',
    `NonPlated,${span}`,
    `%TA.AperFunction,BackDrill*%%ADD10C,${diameter}*%D10*X${x}Y2000000D03*`,
  );

it('matches mixed units on the copper layer referenced by an embedded component', () => {
  expect(validateGerberRegistration([component(2540000), copper()])).toEqual([]);
  expect(validateGerberRegistration([component(2000000), copper()])).toEqual([
    expect.stringContaining('U1 pin 2 falls outside its declared pads on copper L2'),
  ]);
  expect(validateGerberRegistration([component(2540000), copper('other')])).toEqual([
    expect.stringContaining('inconclusive'),
  ]);
  expect(validateGerberRegistration([component(2540000)])).toEqual([
    expect.stringContaining('inconclusive'),
  ]);
});

it('matches a backdrill to a coaxial plated bore with the same nominal diameter and a larger span', () => {
  expect(validateGerberRegistration([plated(), backdrill('0.4')])).toEqual([]);
  expect(validateGerberRegistration([plated(), backdrill('0.5')])).toEqual([
    expect.stringContaining('nominal diameter differs'),
  ]);
  expect(validateGerberRegistration([plated(), backdrill('0.4', '4,1,NPTH')])).toEqual([
    expect.stringContaining('proper sub-span'),
  ]);
  expect(validateGerberRegistration([plated(), backdrill('0.4', undefined, '2002000')])).toEqual([
    expect.stringContaining('no plated bore at this position'),
  ]);
  expect(validateGerberRegistration([backdrill('0.4')])).toEqual([
    expect.stringContaining('inconclusive'),
  ]);
  expect(
    validateGerberRegistration([{ ...plated(), artworkEdited: true }, backdrill('0.4')]),
  ).toEqual([expect.stringContaining('inconclusive')]);
});
