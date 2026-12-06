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

it('compares electrical labels and unique placements across assembly layers', () => {
  const pad = layer(
    'Copper',
    'Copper,L2,Inr',
    '%ADD10C,1*%D10*%TO.P,U1,2,VCC*%%TO.N,Power*%X0Y0D03*',
  );
  const marker = (net: string) =>
    layer(
      'Front',
      'Component,L2,Top',
      '%TA.AperFunction,ComponentMain*%%ADD10C,0.3*%%TA.AperFunction,ComponentPin*%%ADD11C,0.1*%D10*%TO.C,U1*%X0Y0D03*D11*%TO.P,U1,2,VCC*%%TO.N,' +
        net +
        '*%X0Y0D03*',
    );
  expect(validateGerberRegistration([pad, marker('Power')])).toEqual([]);
  expect(validateGerberRegistration([pad, marker('Ground')])[0]).toContain(
    'conflicting electrical attributes',
  );
  expect(validateGerberRegistration([pad, marker('Power'), component(0)])[0]).toContain(
    'placed on both',
  );
});

it('uses profile centrelines and cutouts for registration in a common declared frame', () => {
  const profile = layer(
    'Board outline',
    'Profile,NP',
    '%ADD10C,0*%D10*G01*X0Y0D02*X6000000D01*Y6000000D01*X0D01*Y0D01*' +
      'G75*G03*X4000000Y3000000D02*I-1000000J0D01*',
  );
  expect(profile.diagnostics).toEqual([]);
  const hole = (x: number, y: number) =>
    layer('Tooling', 'NonPlated,1,2,NPTH', `%ADD10C,0.4*%D10*X${x}Y${y}D03*`);
  expect(validateGerberRegistration([profile, hole(1000000, 3000000)])).toEqual([]);
  expect(validateGerberRegistration([profile, hole(3000000, 3000000)])).toEqual([
    expect.stringContaining('lies outside board material'),
  ]);
  expect(validateGerberRegistration([profile, hole(-100000, 3000000)])).toEqual([]);
  expect(validateGerberRegistration([profile, hole(7000000, 3000000)])).toEqual([
    expect.stringContaining('Tooling lies outside Board outline'),
  ]);
  const mask = layer('Mask', 'Soldermask,Top', '%ADD10C,1*%D10*X10000000Y0D03*', 'MM', 'other');
  expect(validateGerberRegistration([profile, mask])).toEqual([
    expect.stringContaining('no matching coordinate declaration'),
  ]);
});

it('uses dark and clear region polarity to establish board material', () => {
  const outline = (polarity: string) =>
    layer(
      'Board outline',
      'Profile,NP',
      'G01*G36*X0Y0D02*X6000000D01*Y6000000D01*X0D01*Y0D01*G37*' +
        polarity +
        'G36*X2000000Y2000000D02*X4000000D01*Y4000000D01*X2000000D01*Y2000000D01*G37*',
    );
  const tool = layer('Drill', 'NonPlated,1,2,NPTH', '%ADD10C,0.4*%D10*X3000000Y3000000D03*');
  expect(validateGerberRegistration([outline('%LPD*%'), tool])).toEqual([]);
  expect(validateGerberRegistration([outline('%LPC*%'), tool])).toEqual([
    expect.stringContaining('lies outside board material'),
  ]);
});

it('identifies a relative reflection from three non-collinear pin references across declarations', () => {
  const body = (positions: readonly (readonly [number, number])[]) =>
    positions.map(([x, y], i) => `%TO.P,U1,${i + 1}*%X${x * 1e6}Y${y * 1e6}D03*`).join('');
  const pads = layer(
    'Copper',
    'Copper,L1,Top',
    '%ADD10C,0.4*%D10*' +
      body([
        [1, 1],
        [3, 1],
        [1, 4],
      ]),
  );
  const markers = (y: number) =>
    layer(
      'Placement',
      'Component,L1,Top',
      '%TA.AperFunction,ComponentMain*%%ADD10C,0.3*%%TA.AperFunction,ComponentPin*%%ADD11C,0.1*%' +
        '%TO.C,U1*%D10*X1000000Y9000000D03*D11*' +
        body([
          [1, 9],
          [3, 9],
          [1, y],
        ]),
      'MM',
      'other',
    );
  expect(validateGerberRegistration([pads, markers(6)])).toEqual([
    expect.stringContaining('inconclusive'),
    expect.stringContaining('consistent with a reflection'),
  ]);
  expect(validateGerberRegistration([pads, markers(8)])).toEqual([
    expect.stringContaining('inconclusive'),
  ]);
});
