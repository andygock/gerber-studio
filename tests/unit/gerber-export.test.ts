import { readFileSync } from 'node:fs';
import { resolveShapes, selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { strFromU8, unzipSync } from 'fflate';
import gerberToSvg from 'gerber-to-svg';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { artworkSubset, replaceArtworkSubset } from '../../apps/web/artwork/geometry';
import { setGerberAnchor } from '../../apps/web/artwork/gerber-anchors';
import { newArtworkLayer } from '../../apps/web/artwork/layers';
import { mirrorArtwork } from '../../apps/web/artwork/mirror';
import { combineArtwork, transformGeometry } from '../../apps/web/artwork/replacement';
import { exportBatch } from '../../apps/web/export/batch';
import { exportGerber, exportGerberLayers } from '../../apps/web/export/gerber';

it('replays attributed source only for matching unedited material', () => {
  const source = '%FSLAX26Y26*%%MOMM*%%ADD10C,1*%D10*%TO.N,GND*%X0Y0D03*M02*';
  const layer = { source, visible: true, geometry: interpretGerber(source).geometry };
  expect(exportGerberLayers([layer])).toBe(source);
  expect(exportGerberLayers([{ ...layer, artworkEdited: true }])).toContain('TO.N');
  expect(exportGerberLayers([{ ...layer, source: source.replace('C,1', 'C,2') }])).not.toContain(
    'ADD10C,2',
  );
});

it('preserves layer identity and escapes reserved characters after edits', () => {
  const geometry = flashedPads('%ADD10C,1*%D10*X0Y0D03*');
  const attributes = { '.ProjectId': ['A,B%*', 'id', 'rev'], '.MD5': ['obsolete'] };
  const output = exportGerberLayers([{ geometry, attributes, visible: true, artworkEdited: true }]);
  expect(interpretGerber(output).fileAttributes['.ProjectId']).toEqual(attributes['.ProjectId']);
  expect(output).not.toContain('.MD5');
});

const flashedPads = (commands: string) => {
  const geometry = interpretGerber(`%FSLAX66Y66*%\n%MOMM*%\n${commands}\nM02*\n`).geometry;
  if (!geometry) throw new Error('Missing Gerber reference fixture geometry.');
  return geometry;
};
const offCentreFlash = () =>
  flashedPads(
    '%AMOFFSET*4,1,4,1,-1,5,-1,5,1,1,1,1,-1,0*%\n%ADD10OFFSET*%\nD10*\nX4000000Y5000000D03*',
  );

// Approved independent source fixtures supply numerical truth; the unrelated reader also checks output.
describe('resolved Gerber export', () => {
  it('preserves centred and off-centre source flashes, including singleton apertures', async () => {
    const rectangle = flashedPads('%ADD10R,4X2*%\nD10*\nX10000000Y20000000D03*');
    const source = offCentreFlash();
    const output = exportGerber(source);
    expect(exportGerber(rectangle)).toContain('X10000000Y20000000D03*');
    expect(output).toContain('X4000000Y5000000D03*');
    const bounds = { min: { x: 5, y: 4 }, max: { x: 9, y: 6 } };
    expect(interpretGerber(output).geometry?.boundsMm).toEqual(bounds);
    const reader = gerberToSvg(output);
    const svg: string[] = [];
    const warnings: unknown[] = [];
    reader.on('warning', (warning: unknown) => warnings.push(warning));
    for await (const part of reader) svg.push(String(part));
    expect(warnings).toEqual([]);
    expect(svg.join('')).toContain('width="4mm" height="2mm" viewBox="5000 4000 4000 2000"');
  });

  it('keeps a vertical obround as a standard centred flash', () => {
    const source = flashedPads('%ADD10O,2X6*%\nD10*\nX10000000Y20000000D03*');
    const output = exportGerber(source);
    expect(output).toContain('O,2.000000X6.000000*%');
    expect(output).toContain('X10000000Y20000000D03*');
    expect(interpretGerber(output).geometry?.boundsMm).toEqual({
      min: { x: 9, y: 17 },
      max: { x: 11, y: 23 },
    });
  });

  it('moves, rotates and mirrors a reference with its pad', () => {
    const source = offCentreFlash();
    const [pad] = selectionItems(source);
    if (!pad) throw new Error('Missing source pad.');
    const mirrored = mirrorArtwork(
      source,
      [pad.id],
      [
        { x: 10, y: 0 },
        { x: 10, y: 1 },
      ],
      false,
    );
    const moved = transformGeometry(mirrored, { angle: 0, translation: { x: 2, y: -3 } });
    expect(exportGerber(moved)).toContain('X18000000Y2000000D03*');
    const rotated = transformGeometry(source, { angle: Math.PI / 2, translation: { x: 0, y: 0 } });
    expect(exportGerber(rotated)).toContain('X-5000000Y4000000D03*');
  });

  it('uses the area centroid of edited pads with holes and preserves unrelated flashes', () => {
    const outer = flashedPads(
      '%ADD10R,6X4*%\nD10*\nX3000000Y2000000D03*\n%ADD11R,1X1*%\nD11*\nX10000000Y10000000D03*',
    );
    const hole = resolveShapes([
      { kind: 'rectangle', centre: { x: 4, y: 2 }, width: 2, height: 2 },
    ]);
    const edited = combineArtwork([
      { geometry: outer, polarity: 'dark' },
      { geometry: hole, polarity: 'clear' },
    ]);
    const output = exportGerberLayers([{ geometry: edited, visible: true, artworkEdited: true }]);
    expect(output).toContain('X2800000Y2000000D03*');
    expect(output).toContain('X10000000Y10000000D03*');
    expect(output).not.toContain('X3000000Y2000000D03*');
    const restored = interpretGerber(output).geometry;
    expect(restored?.areaMm2).toBe(21);
    expect(restored?.holes).toBe(1);
    expect(restored && exportGerber(restored)).toContain('X2800000Y2000000D03*');
  });

  it('uses separate centroids after splitting and one centroid after merging', () => {
    const original = offCentreFlash();
    const cutter = resolveShapes([
      { kind: 'rectangle', centre: { x: 7, y: 5 }, width: 2, height: 4 },
    ]);
    const split = combineArtwork([
      { geometry: original, polarity: 'dark' },
      { geometry: cutter, polarity: 'clear' },
    ]);
    const splitText = exportGerber(split, true);
    expect(splitText).toContain('X5500000Y5000000D03*');
    expect(splitText).toContain('X8500000Y5000000D03*');
    const extension = resolveShapes([
      { kind: 'rectangle', centre: { x: 9, y: 5 }, width: 2, height: 2 },
    ]);
    const merged = combineArtwork([
      { geometry: original, polarity: 'dark' },
      { geometry: extension, polarity: 'dark' },
    ]);
    const mergedText = exportGerber(merged, true);
    expect(mergedText.match(/D03\*/g)).toHaveLength(1);
    expect(mergedText).toContain('X7500000Y5000000D03*');
  });

  it('exports a custom curved pad reference and preserves it across an aperture-block re-import', () => {
    const source = resolveShapes([
      {
        kind: 'capsule',
        start: { x: 3, y: 4 },
        end: { x: 3, y: 6 },
        radius: 1,
      },
    ]);
    const edited = setGerberAnchor(source, 0, { x: 2, y: 5 });
    const output = exportGerber(edited);
    expect(output).toContain('%ABD');
    expect(output).toContain('X2000000Y5000000D03*');
    const restored = interpretGerber(output).geometry;
    expect(restored?.boundsMm).toEqual(source.boundsMm);
    expect(restored && exportGerber(restored)).toContain('X2000000Y5000000D03*');
  });

  it('centres a newly drawn triangle and preserves a custom circular flash point', () => {
    const triangle = resolveShapes([
      {
        kind: 'region',
        contours: [
          [
            [20, 0, 0],
            [26, 0, 0],
            [20, 3, 0],
          ],
        ],
      },
    ]);
    expect(exportGerberLayers([{ geometry: triangle, visible: true }])).toContain(
      'X22000000Y1000000D03*',
    );
    const circle = resolveShapes([{ kind: 'circle', centre: { x: 3, y: 5 }, radius: 1 }]);
    const output = exportGerber(setGerberAnchor(circle, 0, { x: 2, y: 4 }));
    expect(output).toContain('X2000000Y4000000D03*');
    expect(interpretGerber(output).geometry?.boundsMm).toEqual(circle.boundsMm);
  });

  it('restores a nested island after clear-hole regions', () => {
    const original = interpretGerber(readFileSync('tests/fixtures/m03/f014.gbr', 'utf8')).geometry;
    if (!original) throw new Error('Missing approved F014 geometry.');
    const restored = interpretGerber(exportGerber(original)).geometry;
    expect(restored?.areaMm2).toBe(68);
    expect(restored?.holes).toBe(1);
    expect(restored?.components).toBe(2);
  });
  it('packages separate Gerber images or one unioned image through ZIP export', async () => {
    const ring = interpretGerber(
      readFileSync('tests/fixtures/gerber/f004-clear-hole.gbr', 'utf8'),
    ).geometry;
    if (!ring) throw new Error('Missing approved F004 geometry.');
    const fill = resolveShapes([
      { kind: 'rectangle', centre: { x: 5, y: 5 }, width: 4, height: 4 },
    ]);
    const layers = [
      newArtworkLayer('ring', 'ring.gbr', ring),
      newArtworkLayer('fill', 'fill.gbr', fill),
    ];
    for (const arrangement of ['individual', 'grouped'] as const) {
      const files = unzipSync(
        await exportBatch(layers, { format: 'gbr', arrangement, svg: {}, dxf: {} }),
      );
      const images = Object.entries(files).filter(([name]) => name.endsWith('.gbr'));
      expect(images.length).toBe(arrangement === 'individual' ? 2 : 1);
      expect(
        images.map(([, bytes]) => interpretGerber(strFromU8(bytes)).geometry?.areaMm2),
      ).toEqual(arrangement === 'individual' ? [48, 16] : [64]);
      expect(JSON.parse(strFromU8(files['report.json'] ?? new Uint8Array())).options.format).toBe(
        'gbr',
      );
    }
  });
  for (const [name, area, holes] of [
    ['f001-circle-flash.gbr', Math.PI, 0],
    ['f004-clear-hole.gbr', 48, 1],
    ['f006-layer-inch-circle.gbr', Math.PI * 2.54 ** 2, 0],
  ] as const) {
    it(`retains physical artwork from ${name}`, async () => {
      const source = readFileSync(`tests/fixtures/gerber/${name}`, 'utf8');
      const original = interpretGerber(source).geometry;
      if (!original?.boundsMm) throw new Error('Fixture missing geometry.');
      const output = exportGerber(original);
      const restored = interpretGerber(output);
      expect(restored.geometry?.areaMm2).toBeCloseTo(area, 6);
      expect(restored.geometry?.holes).toBe(holes);
      for (const side of ['min', 'max'] as const)
        for (const axis of ['x', 'y'] as const)
          expect(restored.geometry?.boundsMm?.[side][axis]).toBeCloseTo(
            original.boundsMm[side][axis],
            8,
          );
      const converter = gerberToSvg(output);
      const warnings: unknown[] = [];
      converter.on('warning', (warning: unknown) => warnings.push(warning));
      const chunks: string[] = [];
      for await (const chunk of converter) chunks.push(String(chunk));
      expect(warnings).toEqual([]);
      const { data, info } = await sharp(Buffer.from(chunks.join('')))
        .resize(800, 800)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      // F004's hole occupies exactly half the width/height: centre transparent, rim opaque.
      if (holes) {
        expect(data[(400 * info.width + 400) * 4 + 3]).toBe(0);
        expect(data[(100 * info.width + 100) * 4 + 3]).toBe(255);
      }
    });
  }
  it('unions complete layers before writing holes', () => {
    const ring = interpretGerber(
      readFileSync('tests/fixtures/gerber/f004-clear-hole.gbr', 'utf8'),
    ).geometry;
    if (!ring) throw new Error('Fixture missing geometry.');
    const fill = resolveShapes([
      { kind: 'rectangle', centre: { x: 5, y: 5 }, width: 4, height: 4 },
    ]);
    const result = interpretGerber(
      exportGerberLayers([
        { geometry: fill, visible: true },
        { geometry: ring, visible: true },
      ]),
    );
    expect(result.geometry?.areaMm2).toBe(64);
    expect(result.geometry?.holes).toBe(0);
  });
  it('fails on grid collapse instead of exporting changed topology', () => {
    const base = resolveShapes([{ kind: 'circle', centre: { x: 0, y: 0 }, radius: 1 }]);
    const tiny = {
      ...base,
      contours: [{ kind: 'circle' as const, centre: { x: 0, y: 0 }, radius: 1e-10, depth: 0 }],
    };
    expect(() => exportGerber(tiny)).toThrow('collapses');
  });
});

it('keeps region snapshots through translation without inventing a pad', () => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%TA.AperFunction,Conductor*%%TO.N,GND*%G01*G36*X0Y0D02*X2000000Y0D01*X0Y2000000D01*X0Y0D01*G37*M02*';
  const base = interpretGerber(source).geometry;
  if (!base) throw new Error('Missing region');
  const translated = transformGeometry(base, { angle: 0, translation: { x: 1, y: 2 } });
  const output = exportGerber(translated, true);
  expect(output).not.toContain('D03*');
  const result = interpretGerber(output);
  expect(result.geometry?.areaMm2).toBeCloseTo(2);
  expect(result.objects[0]?.objectAttributes['.N']).toEqual(['GND']);
  expect(result.objects[0]?.apertureAttributes['.AperFunction']).toEqual(['Conductor']);
});

it('strips structured and native attributes from verified byte sources without flattening operands', () => {
  const source = '%FSLAX26Y26*%%MOMM*%%ADD10C,1*%D10*G04 #@! TO.N,A*X0Y0D03*%TO.N,B*%X0Y0D03*M02*';
  const layer = {
    source: new TextEncoder().encode(source),
    visible: true,
    geometry: interpretGerber(source).geometry,
  };
  const x1 = exportGerberLayers([layer], 'x1');
  expect(x1).not.toContain('TO.N');
  expect(interpretGerber(x1).objects).toHaveLength(2);
  expect(exportGerberLayers([layer], 'x2')).toBe(source);
});

it('rebases a translated plated slot as a round tool path', () => {
  const source =
    '%FSLAX26Y26*%%MOMM*%%TF.FileFunction,Plated,1,2,PTH,Rout*%%ADD10C,1*%D10*G01*X0Y0D02*X2000000D01*M02*';
  const original = interpretGerber(source);
  if (!original.geometry) throw new Error('Missing slot');
  const geometry = transformGeometry(original.geometry, { angle: 0, translation: { x: 1, y: 3 } });
  const output = exportGerberLayers([
    { visible: true, artworkEdited: true, geometry, attributes: original.fileAttributes, source },
  ]);
  expect(output).toContain('X1000000Y3000000D02*X3000000D01*');
  expect(interpretGerber(output).diagnostics).toEqual([]);
});

it('retains zero-material profiles and converts inch metadata when regenerating', () => {
  const source =
    '%FSLAX26Y26*%%MOMM*%%TF.FileFunction,Profile,NP*%%ADD10C,0*%D10*G01*X0Y0D02*X1000000D01*Y1000000D01*X0Y0D01*M02*';
  expect(
    exportGerberLayers([{ visible: true, geometry: interpretGerber(source).geometry, source }]),
  ).toBe(source);
  const base = interpretGerber(
    '%FSLAX26Y26*%%MOIN*%%TA.DrillTolerance,0.001,0.002*%%ADD10C,0.1*%D10*%TO.CHgt,0.1*%%TO.CRot,30*%X0Y0D03*M02*',
  ).geometry;
  if (!base) throw new Error('Missing pad');
  const output = exportGerber(
    transformGeometry(base, { angle: Math.PI / 2, translation: { x: 0, y: 1 } }),
  );
  expect(output).toContain('TA.DrillTolerance,0.0254,0.0508');
  expect(output).toContain('TO.CHgt,2.54');
  expect(output).toContain('TO.CRot,120');
});

it('moves a component pin while retaining its invisible fiducial and unchanged tool stream', () => {
  const source =
    '%FSLAX26Y26*%%MOMM*%%TF.FileFunction,Component,L1,Top*%%TA.AperFunction,ComponentMain*%%ADD10C,0.3*%%TA.AperFunction,ComponentPin*%%ADD11P,0.36X4*%%TA.AperFunction,FiducialPad,Local*%%ADD12C,0*%%TD*%%TO.C,J1*%D10*X0Y0D03*D11*%TO.P,J1,1*%X1000000Y0D03*%TD.P*%D12*Y2000000D03*M02*';
  const original = interpretGerber(source);
  const base = original.geometry;
  if (!base) throw new Error('Missing component');
  const item = selectionItems(base).find((p) => p.bounds.min.x > 0);
  if (!item) throw new Error('Missing key pin');
  const ids = [item.id];
  const moved = transformGeometry(artworkSubset(base, ids), {
    angle: 0,
    translation: { x: 1, y: 0 },
  });
  const geometry = replaceArtworkSubset(base, ids, moved);
  const output = exportGerberLayers([
    { visible: true, artworkEdited: true, geometry, attributes: original.fileAttributes, source },
  ]);
  const result = interpretGerber(output, { allowLegacySyntax: false });
  expect(result.diagnostics).toEqual([]);
  expect(result.objects.map((o) => o.flash?.origin)).toEqual([
    { x: 0, y: 0 },
    { x: 2, y: 0 },
    { x: 1, y: 2 },
  ]);
});

it('keeps identical aperture shapes distinct when their functions differ', () => {
  const source =
    '%FSLAX26Y26*%%MOMM*%%TA.AperFunction,ViaPad*%%ADD10C,1*%%TA.AperFunction,ComponentPad*%%ADD11C,1*%%TD*%D10*X0Y0D03*D11*X2000000Y0D03*M02*';
  const geometry = interpretGerber(source).geometry;
  if (!geometry) throw new Error('Missing pads');
  const result = interpretGerber(exportGerber(geometry), { allowLegacySyntax: false });
  expect(result.diagnostics).toEqual([]);
  expect(new Set(result.objects.map((o) => o.aperture)).size).toBe(2);
  expect(result.objects.map((o) => o.apertureAttributes['.AperFunction']?.[0]).sort()).toEqual([
    'ComponentPad',
    'ViaPad',
  ]);
});
