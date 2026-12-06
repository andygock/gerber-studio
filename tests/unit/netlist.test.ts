import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';
import { validateGerberNetlist } from '../../apps/web/layers/netlist';
import type { Layer } from '../../apps/web/layers/order';

// Independent circle arithmetic, 2026-12-06. The copper lands have radius 0.5 mm, centre
// (2, 2) mm and a coaxial bore of radius 0.2 mm. The 0.3 mm ring supports a through connection.
// A land at (4, 2) mm is isolated by at least 1 mm of air. A bore at (2.5, 2) mm crosses the
// land boundary, so circular containment alone cannot verify that contact. No golden changed.
const header = '%FSLAX36Y36*%%MOMM*%%TF.FilePolarity,Positive*%%TF.SameCoordinates*%';
const source = (role: string, body: string) => `${header}%TF.FileFunction,${role}*%${body}M02*`;
const profile = source(
  'Profile,NP',
  '%ADD10C,0*%G01*D10*X0Y0D02*X6000000Y0D01*X6000000Y6000000D01*X0Y6000000D01*X0Y0D01*',
);
const top = source('Copper,L1,Top', '%ADD10C,1*%D10*%TO.P,U1,1*%%TO.N,N1*%X2000000Y2000000D03*');
const bottom = (net: string, x = 2) =>
  source('Copper,L2,Bot', `%ADD10C,1*%D10*%TO.P,U2,1*%%TO.N,${net}*%X${x}000000Y2000000D03*`);
const drill = (x = '2000000') => source('Plated,1,2,PTH', `%ADD10C,0.4*%D10*X${x}Y2000000D03*`);

function layers(...sources: string[]): Layer[] {
  return sources.map((input, index) => {
    const result = interpretGerber(input);
    expect(result.geometry).not.toBeNull();
    return {
      id: String(index),
      sourceName: `layer ${index + 1}`,
      displayName: `layer ${index + 1}`,
      source: input,
      sourceUnits: result.sourceUnits,
      attributes: result.fileAttributes,
      diagnostics: result.diagnostics,
      state: 'ready',
      parseResult: result.parseResult,
      geometry: result.geometry,
      boundsMm: result.geometry?.boundsMm ?? null,
      visible: true,
      colour: '#000000',
      opacity: 1,
    };
  });
}

it('checks a plated through link, an open and a short', () => {
  expect(validateGerberNetlist(layers(profile, top, bottom('N1'), drill()))).toEqual([]);
  expect(validateGerberNetlist(layers(profile, top, bottom('N1', 4), drill()))).toEqual([
    'Netlist open: N1 connects U1 pin 1 and U2 pin 1 in CAD, but their copper is separate.',
  ]);
  expect(validateGerberNetlist(layers(profile, top, bottom('N2'), drill()))).toEqual([
    'Netlist short: U1 pin 1 (N1) and U2 pin 1 (N2) share copper.',
  ]);
});

it('reports unresolved drill contact, edited artwork or an incomplete stack as inconclusive', () => {
  expect(validateGerberNetlist(layers(profile, top, bottom('N1'), drill('2500000')))).toEqual([
    expect.stringContaining('inconclusive'),
  ]);
  const edited = layers(profile, top).map((layer) => ({ ...layer, artworkEdited: true }));
  expect(validateGerberNetlist(edited)).toEqual([expect.stringContaining('inconclusive')]);
  expect(validateGerberNetlist(layers(profile, bottom('N1')))).toEqual([
    expect.stringContaining('inconclusive'),
  ]);
});

it('keeps N/C pins distinct and joins separately flashed copies of the same pin', () => {
  const adjacent = source(
    'Copper,L1,Top',
    '%ADD10C,1*%D10*%TO.N,N/C*%%TO.P,U1,1*%X2000000Y2000000D03*%TO.P,U2,1*%X2500000Y2000000D03*',
  );
  expect(validateGerberNetlist(layers(profile, adjacent))).toEqual([
    'Netlist short: U1 pin 1 (N/C) and U2 pin 1 (N/C) share copper.',
  ]);
  const repeatedPin = source(
    'Copper,L1,Top',
    '%ADD10C,1*%D10*%TO.N,N1*%%TO.P,U1,1*%X2000000Y2000000D03*X4000000Y2000000D03*%TO.P,U2,1*%X4500000Y2000000D03*',
  );
  expect(validateGerberNetlist(layers(profile, repeatedPin))).toEqual([]);
});

it('removes etched devices without removing overlapping ordinary copper', () => {
  // Two 1 mm lands 2 mm apart are isolated after excluding a 0.2 mm etched bridge.
  // A coincident ordinary conductor must still short the two different nets.
  const body =
    '%ADD10C,1*%%ADD11C,0.2*%%TA.AperFunction,EtchedComponent*%%ADD12C,0.2*%%TD*%D10*%TO.P,U1,1*%%TO.N,A*%X2000000Y2000000D03*%TO.P,U2,1*%%TO.N,B*%X4000000Y2000000D03*%TD*%G01*D12*X2000000Y2000000D02*X4000000D01*';
  const check = (extra: string) =>
    validateGerberNetlist(layers(profile, source('Copper,L1,Top', body + extra)));
  expect(check('')).toEqual([]);
  expect(check('D11*X2000000D01*')[0]).toContain('Netlist short');
});

it('connects a plated straight slot strictly enclosed by both lands', () => {
  // Radius 0.1 plus half-length 0.1 gives a 0.2 mm envelope inside the 0.5 mm lands.
  const slot = source(
    'Plated,1,2,PTH,Rout',
    '%ADD10C,0.2*%D10*G01*X1900000Y2000000D02*X2100000D01*',
  );
  expect(validateGerberNetlist(layers(profile, top, bottom('N1'), slot))).toEqual([]);
});
