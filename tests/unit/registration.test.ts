import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';
import { importFiles } from '../../apps/web/import/board';
import type { Layer } from '../../apps/web/layers/order';
import { validateGerberRegistration } from '../../apps/web/layers/registration';

// Independent position and diameter arithmetic, 2026-12-06. The embedded component marker
// is at (2, 2) mm, equal to (1/10, 1/10) in only after moving it to (2.54, 2.54) mm.
// The 0.499999 mm radius copper land centred at (2.54, 2.54) mm misses (2, 2) mm by
// sqrt(2) × 0.54 − 0.499999 mm. The bore at (2, 2) mm spans L1–L4, so L4–L3 is a
// proper sub-span, and nominal backdrill diameters of 0.4 mm and 0.5 mm differ by 0.1 mm.
function layer(
  name: string,
  role: string,
  body: string,
  units = 'MM',
  frame = 'frame',
  polarity = 'Positive',
): Layer & { readonly source: string } {
  const source = `%FSLAX36Y36*%%MO${units}*%%TF.FileFunction,${role}*%%TF.FilePolarity,${polarity}*%%TF.SameCoordinates,${frame}*%${body}M02*`;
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

it('checks isolated stencil material against copper- and mask-defined pad footprints', async () => {
  const pad = (definition: 'CuDef' | 'SMDef') =>
    layer(
      'Copper',
      'Copper,L1,Top',
      `%TA.AperFunction,BGAPad,${definition}*%%ADD10C,1*%%TO.P,U1,A1*%D10*X2000000Y2000000D03*`,
    );
  const stencil = (diameter: number, x = 2000000, frame = 'frame') =>
    layer('Stencil', 'Paste,Top', `%ADD10C,${diameter}*%D10*X${x}Y2000000D03*`, 'MM', frame);
  const mask = (polarity: 'Positive' | 'Negative') =>
    layer(
      'Mask',
      'Soldermask,Top',
      (polarity === 'Positive' ? '%ADD11R,4X4*%D11*X2000000Y2000000D03*%LPC*%' : '') +
        '%ADD10C,0.8*%D10*X2000000Y2000000D03*',
      'MM',
      'frame',
      polarity,
    );
  expect(validateGerberRegistration([pad('CuDef'), stencil(0.8, 2050000)])).toEqual([]);
  expect(validateGerberRegistration([pad('CuDef'), stencil(1)])).toEqual([]);
  expect(validateGerberRegistration([pad('CuDef'), stencil(1.2)])).toEqual([
    expect.stringContaining('extends beyond the declared CuDef paste footprint for U1 pin A1'),
  ]);
  expect(validateGerberRegistration([pad('CuDef'), stencil(1.2, 2000000, 'different')])).toEqual(
    [],
  );
  for (const polarity of ['Positive', 'Negative'] as const) {
    expect(validateGerberRegistration([pad('SMDef'), mask(polarity), stencil(0.6)])).toEqual([]);
    expect(validateGerberRegistration([pad('SMDef'), mask(polarity), stencil(0.9)])).toEqual([
      expect.stringContaining('extends beyond the declared SMDef paste footprint for U1 pin A1'),
    ]);
  }
  expect(validateGerberRegistration([pad('SMDef'), stencil(0.6)])).toEqual([
    expect.stringContaining('needs an effective SMDef footprint'),
  ]);
  const inverse = layer(
    'Negative stencil',
    'Paste,Top',
    '%ADD11R,4X4*%D11*X2000000Y2000000D03*%LPC*%%ADD10C,1.2*%D10*X2000000Y2000000D03*',
    'MM',
    'frame',
    'Negative',
  );
  expect(validateGerberRegistration([pad('CuDef'), inverse])).toEqual([
    expect.stringContaining('extends beyond the declared CuDef paste footprint'),
  ]);
  const ring = layer('Stencil ring', 'Paste,Top', '%ADD10C,1.2X0.4*%D10*X2000000Y2000000D03*');
  expect(validateGerberRegistration([pad('CuDef'), ring])).toEqual([
    expect.stringContaining('extends beyond the declared CuDef paste footprint'),
  ]);
  expect(validateGerberRegistration([pad('CuDef'), stencil(0.8, 2900000)])).toEqual([
    expect.stringContaining('has paste within the boundary tolerance'),
  ]);
  expect(validateGerberRegistration([pad('CuDef'), stencil(0.8, 2902000)])).toEqual([]);
  expect(
    validateGerberRegistration([pad('SMDef'), mask('Negative'), stencil(0.8, 2900000)]),
  ).toEqual([expect.stringContaining('has paste within the boundary tolerance')]);
  let index = 0;
  const imported = await importFiles(
    [pad('SMDef'), mask('Negative'), stencil(0.9)].map(
      ({ sourceName, source }) => new File([source], `${sourceName}.gbr`),
    ),
    () => String(index++),
  );
  expect(imported.every(({ state }) => state === 'ready')).toBe(true);
  expect(validateGerberRegistration(imported)).toEqual([
    expect.stringContaining('extends beyond the declared SMDef paste footprint'),
  ]);
});

it('reports ambiguous stencil apertures and skips deliberately absent paste', () => {
  const pad = layer(
    'Copper',
    'Copper,L1,Top',
    '%TA.AperFunction,SMDPad,CuDef*%%ADD10C,0.6*%D10*X1500000Y2000000D03*X2500000D03*',
  );
  const paste = layer('Stencil', 'Paste,Top', '%ADD10R,1.6X0.5*%D10*X2000000Y2000000D03*');
  expect(validateGerberRegistration([pad, paste])).toEqual([
    expect.stringContaining('may serve more than one declared pad'),
  ]);
  expect(validateGerberRegistration([pad])).toEqual([]);
});

it('checks same-side mask coverage and legend clearance for declared circular SMD pads', () => {
  const pad = (mode: 'CuDef' | 'SMDef') =>
    layer(
      'Copper',
      'Copper,L1,Top',
      `%TA.AperFunction,SMDPad,${mode}*%%ADD10C,1*%D10*X2000000Y2000000D03*`,
    );
  const mask = (x: number, diameter = 1.2) =>
    layer(
      'Mask',
      'Soldermask,Top',
      `%ADD10C,${diameter}*%D10*X${x}Y2000000D03*`,
      'MM',
      'frame',
      'Negative',
    );
  const legend = (x: number, side = 'Top') =>
    layer('Legend', `Legend,${side}`, `%ADD10C,0.2*%D10*X${x}Y2000000D03*`);
  expect(validateGerberRegistration([pad('CuDef'), mask(2050000), legend(2800000)])).toEqual([]);
  expect(validateGerberRegistration([pad('CuDef'), mask(2300000), legend(2550000)])).toEqual([
    expect.stringContaining('does not expose the declared CuDef footprint'),
    expect.stringContaining('Legend overlaps'),
  ]);
  expect(validateGerberRegistration([pad('SMDef'), mask(2000000, 0.8)])).toEqual([]);
  expect(validateGerberRegistration([pad('SMDef'), mask(2000000, 1.2)])).toEqual([
    expect.stringContaining('does not expose the declared SMDef footprint'),
  ]);
  expect(
    validateGerberRegistration([pad('CuDef'), mask(2000000, 1), legend(2550000, 'Bot')]),
  ).toEqual([expect.stringContaining('within the registration tolerance')]);
});

it('checks a mask edge that crosses a rectangular pad with both endpoints outside', () => {
  const pad = layer(
    'Copper',
    'Copper,L1,Top',
    '%TA.AperFunction,SMDPad,CuDef*%%ADD10R,1X0.6*%D10*X2000000Y2000000D03*',
  );
  const mask = (y: number) =>
    layer(
      'Mask',
      'Soldermask,Top',
      `%ADD10R,1.2X0.8*%D10*X2000000Y${y}D03*`,
      'MM',
      'frame',
      'Negative',
    );
  expect(validateGerberRegistration([pad, mask(2000000)])).toEqual([]);
  expect(validateGerberRegistration([pad, mask(2300000)])).toEqual([
    expect.stringContaining('does not expose the declared CuDef footprint'),
  ]);
});

it('checks unaffected pad footprints when copper clears occur elsewhere on the layer', () => {
  const copper = (clearX: number) =>
    layer(
      'Copper',
      'Copper,L1,Top',
      '%TA.AperFunction,SMDPad,CuDef*%%ADD10C,1*%%TD*%%ADD11C,0.2*%' +
        `D10*X2000000Y2000000D03*%LPC*%D11*X${clearX}D03*`,
    );
  const mask = layer(
    'Mask',
    'Soldermask,Top',
    '%ADD10C,1*%D10*X2300000Y2000000D03*',
    'MM',
    'frame',
    'Negative',
  );
  expect(validateGerberRegistration([copper(3500000), mask])).toEqual([
    expect.stringContaining('does not expose the declared CuDef footprint'),
  ]);
  expect(validateGerberRegistration([copper(2300000), mask])).toEqual([
    expect.stringContaining('does not expose the declared CuDef footprint'),
  ]);
});

it('compares paste, mask and legend against surviving copper in the declared pad envelope', () => {
  const definitions =
    '%TA.AperFunction,SMDPad,CuDef*%%ADD10R,2X1*%%TD*%%ADD11R,2X2*%%ADD12R,0.4X0.6*%';
  const pad = 'D10*X2000000Y2000000D03*';
  const cut = '%LPC*%D11*X1000000Y2000000D03*%LPD*%';
  const copper = (body: string) => layer('Copper', 'Copper,L1,Top', definitions + body);
  const paste = (x: number) =>
    layer('Paste', 'Paste,Top', `%ADD10R,0.2X0.2*%D10*X${x}Y2000000D03*`);
  const mask = layer(
    'Mask',
    'Soldermask,Top',
    '%ADD10R,1.2X1.2*%D10*X2500000Y2000000D03*',
    'MM',
    'frame',
    'Negative',
  );
  const legend = layer('Legend', 'Legend,Top', '%ADD10C,0.2*%D10*X1500000Y2000000D03*');
  const clipped = copper(pad + cut);
  expect(clipped.geometry?.areaMm2).toBeCloseTo(1, 12);
  expect(validateGerberRegistration([clipped, mask, legend, paste(2500000)])).toEqual([]);
  expect(validateGerberRegistration([clipped, paste(1500000)])).toEqual([
    expect.stringContaining('extends beyond the declared CuDef paste footprint'),
  ]);
  expect(validateGerberRegistration([copper(cut + pad), mask, paste(1500000)])).toEqual([
    expect.stringContaining('does not expose the declared CuDef footprint'),
  ]);
  const restored = copper(`${pad}${cut}D12*X1500000Y2000000D03*`);
  expect(restored.geometry).toMatchObject({ components: 2, holes: 0 });
  expect(restored.geometry?.areaMm2).toBeCloseTo(1.24, 12);
  expect(validateGerberRegistration([restored, paste(1500000)])).toEqual([]);
  expect(validateGerberRegistration([restored, legend])).toEqual([
    expect.stringContaining('Legend overlaps'),
  ]);
  const erased = copper(`${pad}%LPC*%D11*X2000000Y2000000D03*`);
  expect(validateGerberRegistration([erased, mask])).toEqual([
    expect.stringContaining('has no surviving copper footprint'),
  ]);
});

it('keeps a cleared pad opening and its restored interior island distinct', () => {
  const copper = layer(
    'Copper',
    'Copper,L1,Top',
    '%TA.AperFunction,SMDPad,CuDef*%%ADD10R,4X4*%%TD*%%ADD11R,2X2*%%ADD12R,0.6X0.6*%' +
      'D10*X2000000Y2000000D03*%LPC*%D11*D03*%LPD*%D12*D03*',
  );
  const paste = (x: number) => layer('Paste', 'Paste,Top', `%ADD10C,0.2*%D10*X${x}Y2000000D03*`);
  expect(copper.geometry).toMatchObject({ components: 2, holes: 1 });
  expect(copper.geometry?.areaMm2).toBeCloseTo(12.36, 12);
  expect(validateGerberRegistration([copper, paste(2000000)])).toEqual([]);
  expect(validateGerberRegistration([copper, paste(2600000)])).toEqual([
    expect.stringContaining('extends beyond the declared CuDef paste footprint'),
  ]);
  expect(validateGerberRegistration([copper, paste(3500000)])).toEqual([]);
});

it.each(['%ADD10O,2X1*%', '%ADD10R,2X1*%%LR45*%'])(
  'checks positive mask openings and negative legend over the footprint of %s',
  (aperture) => {
    const pad = (mode = 'CuDef') =>
      layer(
        'Copper',
        'Copper,L1,Top',
        `%TA.AperFunction,SMDPad,${mode}*%${aperture}D10*X2000000Y2000000D03*`,
      );
    const mask = (diameter: number) =>
      layer(
        'Mask',
        'Soldermask,Top',
        `%ADD10R,5X5*%%ADD11C,${diameter}*%D10*X2000000Y2000000D03*%LPC*%D11*X2000000Y2000000D03*`,
      );
    const legend = (diameter: number) =>
      layer(
        'Legend',
        'Legend,Top',
        `%ADD10C,${diameter}*%D10*X2000000Y2000000D03*`,
        'MM',
        'frame',
        'Negative',
      );
    // The obround reaches 1 mm from its centre; the rotated rectangle's
    // corners reach sqrt(5)/2 mm. Both contain a centred 0.4 mm radius disk.
    expect(validateGerberRegistration([pad(), mask(2.4), legend(2.4)])).toEqual([]);
    expect(validateGerberRegistration([pad('SMDef'), mask(0.8)])).toEqual([]);
    expect(validateGerberRegistration([pad(), mask(0.8), legend(0.8)])).toEqual([
      expect.stringContaining('does not expose the declared CuDef footprint'),
      expect.stringContaining('Legend overlaps'),
    ]);
  },
);

it('reports registration as inconclusive for a mask with a skipped command', () => {
  const mask = layer(
    'Mask',
    'Soldermask,Top',
    '%ADD10C,1.2*%D10*%ZZfuture*%X2000000Y2000000D03*',
    'MM',
    'frame',
    'Negative',
  );
  expect(validateGerberRegistration([mask])).toEqual([
    'Registration inconclusive: Mask contains skipped Gerber commands.',
  ]);
});

it('reports registration as inconclusive for a mask with declared drawing elements', () => {
  const mask = layer(
    'Mask',
    'Soldermask,Top',
    '%TA.AperFunction,NonMaterial*%%ADD10C,1.2*%D10*X2000000Y2000000D03*',
    'MM',
    'frame',
    'Negative',
  );
  expect(validateGerberRegistration([mask])).toEqual([
    'Registration inconclusive: Mask contains declared drawing elements.',
  ]);
});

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

it('checks the attributed copper under a component pin after ordered clears', () => {
  const marker = component(2000000);
  const flash = '%TO.P,U1,2*%D10*X2000000Y2000000D03*%TD*%';
  const clear = (x: number) => `%LPC*%D11*X${x}Y2000000D03*%LPD*%`;
  const copper = (body: string) =>
    layer('Copper', 'Copper,L2,Bot', `%ADD10C,1*%%ADD11C,2*%${body}D10*X8000000Y0D03*`);
  const inconclusive = [expect.stringContaining('cannot verify the copper pad for U1 pin 2')];
  expect(validateGerberRegistration([marker, copper(clear(2000000) + flash)])).toEqual([]);
  expect(validateGerberRegistration([marker, copper(flash + clear(2000000))])).toEqual(
    inconclusive,
  );
  expect(validateGerberRegistration([marker, copper(flash + clear(2000000) + flash)])).toEqual([]);
  expect(
    validateGerberRegistration([
      marker,
      copper(`${flash}${clear(2000000)}D10*X2000000Y2000000D03*`),
    ]),
  ).toEqual(inconclusive);
  expect(validateGerberRegistration([marker, copper(flash + clear(3200000))])).toEqual([]);
  expect(validateGerberRegistration([marker, copper(flash + clear(3000000))])).toEqual(
    inconclusive,
  );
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

const boardRectangle = 'G01*X0Y0D02*X6000000D01*Y4000000D01*X0D01*Y0D01*';
const roundCutout = 'G75*G03*X3500000Y2000000D02*I-500000J0D01*';

it('checks declared castellations against outer and cutout profile edges', () => {
  const profile = layer('Board', 'Profile,NP', '%ADD10C,0.1*%D10*' + boardRectangle + roundCutout);
  const castellations = (body: string, frame = 'frame') =>
    layer(
      'Castellations',
      'Plated,1,2,PTH',
      '%TA.AperFunction,CastellatedDrill*%%ADD10C,0.4*%D10*' + body,
      'MM',
      frame,
    );
  // Radius 0.2 mm. Centres at x = 0.1 and -0.1 mm straddle the x = 0
  // centreline, and x = 3.4 mm is 0.1 mm from the circular cutout.
  expect(
    validateGerberRegistration([
      profile,
      castellations('X100000Y1000000D03*X-100000Y2000000D03*X3400000D03*'),
    ]),
  ).toEqual([]);
  expect(
    validateGerberRegistration([profile, castellations('%SRX1Y2I0J1*%X0Y1000000D03*%SR*%')]),
  ).toEqual([]);
  expect(validateGerberRegistration([profile, castellations('X202000Y1000000D03*')])).toEqual([
    expect.stringContaining('does not cross a board edge'),
  ]);
  expect(validateGerberRegistration([profile, castellations('X200000Y1000000D03*')])).toEqual([
    expect.stringContaining('within tolerance of tangency'),
  ]);
  expect(validateGerberRegistration([profile, castellations('X0Y1000000D03*', 'other')])).toEqual([
    expect.stringContaining('no matching coordinate declaration'),
  ]);
  expect(validateGerberRegistration([castellations('X0Y1000000D03*')])).toEqual([
    expect.stringContaining('needs a separate board profile'),
  ]);
});

it('compares labelled profile copies by their centrelines, including split lines and arcs', () => {
  const profile = layer(
    'Board outline',
    'Profile,NP',
    '%ADD10C,0*%D10*' + boardRectangle + roundCutout,
  );
  const outline = 'G01*X6000000Y4000000D02*X3000000D01*X0D01*Y0D01*X6000000D01*Y4000000D01*';
  const cutout = (x: number) =>
    `G75*G02*X${x - 500000}Y2000000D02*X${x + 500000}I500000J0D01*X${x - 500000}I-500000J0D01*`;
  const copy = (body: string, frame = 'frame') =>
    layer(
      'Mask replica',
      'Soldermask,Top',
      '%TA.AperFunction,Profile*%%ADD10C,0.1*%D10*' +
        outline +
        body +
        '%TD.AperFunction*%%ADD11C,0.2*%D11*X1000000Y1000000D03*',
      'MM',
      frame,
      'Negative',
    );
  expect(validateGerberRegistration([profile, copy(cutout(3000000))])).toEqual([]);
  expect(validateGerberRegistration([profile, copy(cutout(3000400))])).toEqual([]);
  expect(validateGerberRegistration([profile, copy(cutout(3002000))])).toEqual([
    expect.stringContaining('profile replica differs'),
  ]);
  expect(validateGerberRegistration([profile, copy(cutout(3001000))])).toEqual([
    expect.stringContaining('Registration inconclusive'),
  ]);
  expect(validateGerberRegistration([profile, copy('')])).toEqual([
    expect.stringContaining('profile replica differs'),
  ]);
  expect(validateGerberRegistration([profile, copy(cutout(3000000), 'other')])).toEqual([
    expect.stringContaining('no matching coordinate declaration'),
  ]);
  expect(validateGerberRegistration([copy(cutout(3000000))])).toEqual([
    expect.stringContaining('separate machine-readable profile'),
  ]);
});

it('compares the effective region boundary of a labelled replica independently of other artwork', () => {
  const outline = 'G01*G36*X0Y0D02*X6000000D01*Y4000000D01*X0D01*Y0D01*G37*';
  const hole = 'G36*X2000000Y1000000D02*X4000000D01*Y2000000D01*X2000000D01*Y1000000D01*G37*';
  const profile = layer('Profile', 'Profile,NP', outline + '%LPC*%' + hole);
  const copper = (polarity: string) =>
    layer(
      'Copper replica',
      'Copper,L1,Top',
      '%TA.AperFunction,Profile*%' +
        outline +
        polarity +
        hole +
        '%TD.AperFunction*%%LPD*%%ADD10C,0.4*%D10*X3000000Y1500000D03*',
    );
  expect(validateGerberRegistration([profile, copper('%LPC*%')])).toEqual([]);
  expect(validateGerberRegistration([profile, copper('%LPD*%')])).toEqual([
    expect.stringContaining('profile replica differs'),
  ]);
});

it('reports incomplete labelled replicas and leaves unlabelled outlines unclassified', () => {
  const profile = layer('Profile', 'Profile,NP', '%ADD10C,0*%D10*' + boardRectangle);
  const open = layer(
    'Incomplete replica',
    'Copper,L1,Top',
    '%TA.AperFunction,Profile*%%ADD10C,0*%D10*G01*X0Y0D02*X6000000D01*Y4000000D01*',
  );
  const unlabelled = layer(
    'Artwork',
    'Copper,L1,Top',
    '%ADD10C,0.1*%D10*' + boardRectangle + roundCutout,
  );
  expect(validateGerberRegistration([profile, open])).toEqual([
    expect.stringContaining('Registration inconclusive'),
  ]);
  expect(validateGerberRegistration([profile, unlabelled])).toEqual([]);
});

it('uses the full profile boundary when outer bounds and contour counts agree', () => {
  const profile = layer('Profile', 'Profile,NP', '%ADD10C,0*%D10*' + boardRectangle);
  const notch = layer(
    'Notched replica',
    'Legend,Top',
    '%TA.AperFunction,Profile*%%ADD10C,0.1*%D10*' +
      'G01*X0Y0D02*X6000000D01*Y4000000D01*X4000000D01*Y3000000D01*X2000000D01*Y4000000D01*X0D01*Y0D01*',
  );
  expect(validateGerberRegistration([profile, notch])).toEqual([
    expect.stringContaining('profile replica differs'),
  ]);
});

it('matches expanded labelled repeat copies to a directly plotted machining profile', () => {
  const panel = layer(
    'Panel outline',
    'Profile,NP',
    '%ADD10C,0*%D10*' +
      boardRectangle +
      'X8000000Y0D02*X14000000D01*Y4000000D01*X8000000D01*Y0D01*',
  );
  const copy = layer(
    'Panel replica',
    'Copper,L1,Top',
    '%TA.AperFunction,Profile*%%ADD10C,0*%D10*%SRX2Y1I8J0*%' + boardRectangle + '%SR*%',
  );
  expect(validateGerberRegistration([panel, copy])).toEqual([]);
});

it('verifies a mixed profile copy by its drawn edge and the material effect of its region', () => {
  const reference = layer(
    'Profile',
    'Profile,NP',
    '%ADD10C,0*%D10*' + boardRectangle + roundCutout,
  );
  const replica = (polarity: 'D' | 'C') =>
    layer(
      'Mixed replica',
      'Copper,L1,Top',
      '%TA.AperFunction,Profile*%%ADD10C,0*%D10*' +
        boardRectangle +
        `%LP${polarity}*%G75*G03*G36*X3500000Y2000000D02*I-500000J0D01*G37*`,
    );
  const inverse = layer(
    'Mixed profile',
    'Profile,NP',
    '%ADD10C,0*%D10*G01*G36*X0Y0D02*X6000000D01*Y4000000D01*X0D01*Y0D01*G37*' + roundCutout,
  );
  expect(validateGerberRegistration([reference, replica('C')])).toEqual([]);
  expect(validateGerberRegistration([inverse, replica('C')])).toEqual([]);
  expect(validateGerberRegistration([reference, replica('D')])).toContainEqual(
    expect.stringContaining('profile replica differs'),
  );
});

it('removes a clear region covered by a later dark region in a mixed profile', () => {
  const outline = 'G01*G36*X0Y0D02*X6000000D01*Y4000000D01*X0D01*Y0D01*G37*';
  const hole = 'G75*G03*G36*X3500000Y2000000D02*I-500000J0D01*G37*';
  const otherIsland = 'G01*X8000000Y0D02*X14000000D01*Y4000000D01*X8000000D01*Y0D01*';
  const reference = layer('Board', 'Profile,NP', '%ADD10C,0*%D10*' + boardRectangle + otherIsland);
  const mixed = (body: string) =>
    layer(
      'Replica',
      'Legend,Top',
      '%TA.AperFunction,Profile*%%ADD10C,0*%D10*' + body + '%LPD*%' + otherIsland,
    );
  expect(
    validateGerberRegistration([reference, mixed('%LPC*%' + hole + '%LPD*%' + outline)]),
  ).toEqual([]);
  expect(validateGerberRegistration([reference, mixed(outline + '%LPC*%' + hole)])).toContainEqual(
    expect.stringContaining('profile replica differs'),
  );
});

it('compares the physical edges of a cut-in region in a mixed profile', () => {
  const tool = '%ADD10C,0*%D10*';
  const outer = 'G01*X0Y0D02*X4000000D01*Y4000000D01*X0D01*Y0D01*';
  const hole = 'G01*X1000000Y1000000D02*X3000000D01*Y3000000D01*X1000000D01*Y1000000D01*';
  const other = 'G01*X8000000Y0D02*X14000000D01*Y4000000D01*X8000000D01*Y0D01*';
  const cutIn =
    'G01*G36*X0Y1000000D02*Y0D01*X4000000D01*Y4000000D01*X0D01*Y1000000D01*' +
    'X1000000D01*Y3000000D01*X3000000D01*Y1000000D01*X1000000D01*X0D01*G37*';
  const reference = layer('Board', 'Profile,NP', tool + outer + hole + other);
  const mixed = layer('Mixed board', 'Profile,NP', tool + cutIn + other);
  const labelled = `%TA.AperFunction,Profile*%${tool}`;
  const replica = layer('Replica', 'Legend,Top', labelled + cutIn + other);
  expect(validateGerberRegistration([reference, replica])).toEqual([]);
  const drill = (x: number) =>
    layer(
      'Drill',
      'Plated,1,2,PTH',
      `%TA.AperFunction,CastellatedDrill*%%ADD10C,0.4*%D10*X${x}Y1000000D03*`,
    );
  expect(validateGerberRegistration([mixed, drill(500000)])).toEqual([
    expect.stringContaining('does not cross a board edge'),
  ]);
  expect(validateGerberRegistration([mixed, drill(1100000)])).toEqual([]);

  const enclosing = 'G01*X-1000000Y-1000000D02*X6000000D01*Y5000000D01*X-1000000D01*Y-1000000D01*';
  const clear = layer('Clear cut-in', 'Legend,Top', `${labelled}${enclosing}%LPC*%${cutIn}`);
  const island = layer('Board with island', 'Profile,NP', tool + enclosing + outer + hole);
  expect(validateGerberRegistration([island, clear])).toEqual([]);

  const smallHole = 'G01*X300000Y800000D02*X700000D01*Y1200000D01*X300000D01*Y800000D01*';
  const twoHoles = layer('Board with two holes', 'Profile,NP', tool + outer + hole + smallHole);
  const crossedBridge = layer('Replica with two holes', 'Legend,Top', labelled + cutIn + smallHole);
  expect(validateGerberRegistration([twoHoles, crossedBridge])).toEqual([]);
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

it.each([
  {
    marker: [
      [3, 2],
      [5, 2],
      [3, 6],
    ],
    evidence: 'an origin offset',
  },
  {
    marker: [
      [6, 1],
      [6, 3],
      [2, 1],
    ],
    evidence: 'a relative rotation',
  },
  {
    marker: [
      [2, 2],
      [6, 2],
      [2, 10],
    ],
    evidence: 'a relative scale difference',
  },
])('identifies $evidence from named bottom-side pins in the top view', ({ marker, evidence }) => {
  const pins = (positions: number[][]) =>
    positions.map(([x = 0, y = 0], i) => `%TO.P,U1,${i + 1}*%X${x * 1e6}Y${y * 1e6}D03*`).join('');
  const pads = layer(
    'Bottom copper',
    'Copper,L4,Bot',
    '%ADD10C,0.4*%D10*' +
      pins([
        [1, 1],
        [3, 1],
        [1, 5],
      ]),
  );
  const placement = (positions: number[][]) =>
    layer(
      'Bottom placement',
      'Component,L4,Bot',
      '%TA.AperFunction,ComponentMain*%%ADD10C,0.3*%%TA.AperFunction,ComponentPin*%%ADD11C,0.1*%' +
        '%TO.C,U1*%D10*X1000000Y1000000D03*D11*' +
        pins(positions),
    );
  expect(
    validateGerberRegistration([
      pads,
      placement([
        [1, 1],
        [3, 1],
        [1, 5],
      ]),
    ]),
  ).toEqual([]);
  expect(validateGerberRegistration([pads, placement(marker)])).toContainEqual(
    expect.stringContaining(`consistent with ${evidence}`),
  );
});
