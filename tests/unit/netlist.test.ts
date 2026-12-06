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

it('reports netlist verification as inconclusive when a drill command was skipped', () => {
  const provisional = drill().replace('M02*', '%ZZfuture*%M02*');
  expect(validateGerberNetlist(layers(profile, top, bottom('N1'), provisional))).toEqual([
    expect.stringContaining('inconclusive'),
  ]);
});

it('keeps drawings on a fabrication layer out of netlist verification, including stored diagnostics', () => {
  const mixed = top.replace(
    'M02*',
    '%TD*%%TA.AperFunction,NonMaterial*%%ADD11C,0.2*%D11*X4500000Y3500000D03*M02*',
  );
  const board = layers(profile, mixed, bottom('N1'), drill());
  const expected = ['Netlist inconclusive: layer 2 contains declared drawing elements.'];
  expect(validateGerberNetlist(board)).toEqual(expected);
  expect(
    validateGerberNetlist(
      board.map((layer) => ({
        ...layer,
        diagnostics: layer.diagnostics.map((item) =>
          item.code === 'MIXED_DRAWING_DATA' ? { ...item, code: 'OBJECT_SEMANTICS' } : item,
        ),
      })),
    ),
  ).toEqual(expected);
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

it('links copies of the same pin when only one flash carries its net', () => {
  const copper = (second: string) =>
    source(
      'Copper,L1,Top',
      '%ADD10C,1*%D10*%TO.N,A*%%TO.P,U1,1*%X2000000Y2000000D03*' +
        second +
        'X4000000Y2000000D03*%TO.P,U2,1*%%TO.N,B*%X4500000Y2000000D03*',
    );
  expect(validateGerberNetlist(layers(profile, copper('%TD.N*%')))).toEqual([
    expect.stringContaining('Netlist short'),
    expect.stringContaining('U1 pin 1 has no .N assignment'),
  ]);
  expect(validateGerberNetlist(layers(profile, copper('%TO.N,*%')))).toEqual([
    expect.stringContaining('U1 pin 1 has conflicting net assignments'),
  ]);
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

it('joins a routed chain while keeping coincident independent cuts and SR copies distinct', () => {
  const land = (number: number, side: string, net: string) =>
    source(
      `Copper,L${number},${side}`,
      `%ADD10R,3X3*%D10*%TO.P,U${number},1*%%TO.N,${net}*%X2000000Y2000000D03*`,
    );
  const route = (commands: string) =>
    source('Plated,1,2,PTH,Rout', '%ADD10C,0.2*%D10*G01*' + commands);
  const chain = 'X1000000Y1000000D02*X3000000D01*Y3000000D01*';
  const board = profile.replaceAll('6000000', '7000000');
  const check = (tool: string, net = 'N1') =>
    validateGerberNetlist(layers(board, land(1, 'Top', 'N1'), land(2, 'Bot', net), tool));
  expect(check(route(chain))).toEqual([]);
  expect(check(route(chain), 'N2')).toEqual([expect.stringContaining('Netlist short')]);
  expect(check(route(chain.replace('Y3000000', 'D02*Y3000000')))).toEqual([
    expect.stringContaining('bores overlap'),
  ]);
  const repeated = route('%SRX2Y1I3J0*%' + chain + '%SR*%');
  const records = interpretGerber(repeated).geometry?.sourceOperations;
  expect(records).toHaveLength(4);
  const ids = records?.map(({ metadata }) => metadata.routPath);
  expect(ids?.[0]).toEqual(ids?.[1]);
  expect(ids?.[2]).toEqual(ids?.[3]);
  expect(ids?.[0]).not.toEqual(ids?.[2]);
  expect(check(repeated)).toEqual([]);
});

it('checks a slot by its rim when its enclosing circle would leave the land', () => {
  const land = (number: number, side: string) =>
    source(
      `Copper,L${number},${side}`,
      `%ADD10R,3X0.6*%D10*%TO.P,U${number},1*%%TO.N,N1*%X2000000Y2000000D03*`,
    );
  const slot = source(
    'Plated,1,2,PTH,Rout',
    '%ADD10C,0.2*%D10*G01*X1000000Y2000000D02*X3000000D01*',
  );
  expect(validateGerberNetlist(layers(profile, land(1, 'Top'), land(2, 'Bot'), slot))).toEqual([]);
});

it('checks plated contact outside a smaller coaxial clearance', () => {
  const land = (number: number, side: string) =>
    source(
      `Copper,L${number},${side}`,
      '%ADD10C,1X0.3*%%ADD11C,0.5*%D10*X2000000Y2000000D03*' +
        `D11*%TO.P,U${number},1*%%TO.N,N1*%X2550000Y2000000D03*`,
    );
  const data = (tool: string) => layers(profile, land(1, 'Top'), land(2, 'Bot'), tool);
  expect(validateGerberNetlist(data(drill()))).toEqual([]);
  expect(validateGerberNetlist(data(drill().replace('C,0.4', 'C,0.2')))).toEqual([
    expect.stringContaining('Netlist open'),
  ]);
  expect(validateGerberNetlist(data(drill().replace('C,0.4', 'C,0.3')))).toEqual([
    expect.stringContaining('uncertain contact'),
  ]);
});

it('associates an annular component pad when the flash origin lies in its hole', () => {
  const annulus = (text: string) => text.replace('ADD10C,1*', 'ADD10C,1X0.3*');
  expect(
    validateGerberNetlist(layers(profile, annulus(top), annulus(bottom('N1')), drill())),
  ).toEqual([]);
});

it('reports separated copper inside the combined perturbation budget as inconclusive', () => {
  const top = (x: number) =>
    source(
      'Copper,L1,Top',
      `%ADD10C,1*%D10*%TO.N,A*%%TO.P,U1,1*%X2000000Y2000000D03*%TO.P,U2,1*%X${x}D03*`,
    );
  expect(validateGerberNetlist(layers(profile, top(3000999)))).toEqual([
    expect.stringContaining('uncertain gap'),
  ]);
  expect(validateGerberNetlist(layers(profile, top(3002000)))).toEqual([
    expect.stringContaining('Netlist open'),
  ]);
});

it('checks a single-operand block terminal without overriding nested net labels', () => {
  const block = (label: string) =>
    top.replace('D10*%TO.P', '%ABD11*%D10*' + label + 'X0Y0D03*%TD*%%AB*%D11*%TO.P');
  expect(validateGerberNetlist(layers(profile, block(''), bottom('N1'), drill()))).toEqual([]);
  expect(validateGerberNetlist(layers(profile, block(''), bottom('N2'), drill()))[0]).toContain(
    'short',
  );
  expect(
    validateGerberNetlist(layers(profile, block('%TO.N,Other*%'), bottom('N1'), drill()))[0],
  ).toContain('inconclusive');
});

it('distinguishes unspecified terminal nets from explicitly netless pads', () => {
  const absent = bottom('N1', 4).replace('%TO.N,N1*%', '');
  expect(validateGerberNetlist(layers(profile, top, absent))).toEqual([
    'Netlist inconclusive: U2 pin 1 has no .N assignment.',
  ]);
  expect(validateGerberNetlist(layers(profile, top, bottom('', 4)))).toEqual([]);
});
