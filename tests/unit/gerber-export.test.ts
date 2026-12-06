import { readFileSync } from 'node:fs';
import { resolveShapes, selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { strFromU8, unzipSync } from 'fflate';
import gerberToSvg from 'gerber-to-svg';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { artworkSubset, replaceArtworkSubset } from '../../apps/web/artwork/geometry';
import { gerberBoundaryKey, setGerberAnchor } from '../../apps/web/artwork/gerber-anchors';
import { newArtworkLayer } from '../../apps/web/artwork/layers';
import { mirrorArtwork } from '../../apps/web/artwork/mirror';
import { combineArtwork, transformGeometry } from '../../apps/web/artwork/replacement';
import { exportBatch } from '../../apps/web/export/batch';
import { exportGerber, exportGerberLayers } from '../../apps/web/export/gerber';
import { importFiles } from '../../apps/web/import/board';

it.each(
  ['MM', 'IN'].flatMap((unit) =>
    [120_000_000_000, 999_999_999_999].flatMap((word) =>
      [-1, 1].map((sign) => ({ unit, word: sign * word })),
    ),
  ),
)('imports and regenerates FS66 $unit at $word on both axes', async ({ unit, word }) => {
  const mmPerUnit = unit === 'MM' ? 1 : 25.4;
  const centre = (word / 1e6) * mmPerUnit;
  const radius = mmPerUnit / 2;
  const text = `%FSLAX66Y66*%%MO${unit}*%%ADD10C,1*%D10*X${word}Y${-word}D03*M02*`;
  const [layer] = await importFiles(
    [{ name: 'remote-pad.gbr', size: text.length, text: async () => text }],
    () => 'pad',
  );
  expect(layer?.state).toBe('ready');
  if (!layer?.geometry) throw new Error('Missing imported pad');
  const output = exportGerberLayers([{ ...layer, artworkEdited: true }]);
  const regenerated = interpretGerber(output, { allowLegacySyntax: false });
  expect(regenerated.diagnostics).toEqual([]);
  for (const geometry of [layer.geometry, regenerated.geometry]) {
    expect(geometry?.components).toBe(1);
    expect(geometry?.holes).toBe(0);
    expect(geometry?.areaMm2).toBeCloseTo(Math.PI * radius ** 2, 4);
    const bounds = geometry?.boundsMm;
    if (!bounds) throw new Error('Missing pad bounds');
    expect(Math.abs(bounds.min.x - (centre - radius))).toBeLessThan(0.0005);
    expect(Math.abs(bounds.max.x - (centre + radius))).toBeLessThan(0.0005);
    expect(Math.abs(bounds.min.y - (-centre - radius))).toBeLessThan(0.0005);
    expect(Math.abs(bounds.max.y - (-centre + radius))).toBeLessThan(0.0005);
  }
});

it.each([-999_999_999_999, 999_999_999_999])(
  'regenerates an inch rectangle flash whose footprint extends beyond FS66 (%s)',
  (word) => {
    const input = `%FSLAX66Y66*%%MOIN*%%ADD10R,1X2*%D10*X${word}Y${-word}D03*M02*`;
    const original = interpretGerber(input, { allowLegacySyntax: false });
    if (!original.geometry) throw new Error(JSON.stringify(original.diagnostics));
    const output = exportGerber(original.geometry);
    expect(output).toContain(`X${word}Y${-word}D03*`);
    const result = interpretGerber(output, { allowLegacySyntax: false });
    expect(result.diagnostics).toEqual([]);
    const centre = (word / 1e6) * 25.4;
    const bounds = result.geometry?.boundsMm;
    if (!bounds) throw new Error('Missing rectangle bounds');
    expect(Math.abs(bounds.min.x - (centre - 12.7))).toBeLessThan(0.0005);
    expect(Math.abs(bounds.max.y - (-centre + 25.4))).toBeLessThan(0.0005);
    expect(result.geometry?.areaMm2).toBeCloseTo(2 * 25.4 ** 2, 4);
  },
);

it('keeps the specified inch component marker sizes when regenerating an edited layer', async () => {
  const source =
    '%FSLAX66Y66*%%MOIN*%%TF.FileFunction,Component,L1,Top*%' +
    '%TA.AperFunction,ComponentMain*%%ADD10C,0.012*%' +
    '%TA.AperFunction,ComponentPin*%%ADD11P,0.014X4*%%ADD12C,0.004*%%TD*%' +
    '%TO.C,U1*%D10*X12000000000Y1000000D03*D11*%TO.P,U1,1*%X12000100000D03*' +
    'D12*%TO.P,U1,2*%X12000200000D03*M02*';
  const [layer] = await importFiles(
    [{ name: 'components.gbr', size: source.length, text: async () => source }],
    () => 'components',
  );
  if (!layer?.geometry) throw new Error('Missing component geometry');
  const result = interpretGerber(exportGerberLayers([{ ...layer, artworkEdited: true }]), {
    allowLegacySyntax: false,
  });
  expect(result.diagnostics).toEqual([]);
  expect(result.sourceUnits).toBe('in');
  expect(
    result.objects
      .filter((object) => object.objectAttributes['.P'])
      .map(({ objectAttributes }) => objectAttributes['.P']),
  ).toEqual(
    expect.arrayContaining([
      ['U1', '1'],
      ['U1', '2'],
    ]),
  );
  // The diamond area is d²/2 and the other two markers are circles.
  const area = 25.4 ** 2 * (0.014 ** 2 / 2 + Math.PI * (0.006 ** 2 + 0.002 ** 2));
  expect(result.geometry?.areaMm2).toBeCloseTo(area, 8);
});

it('rejects regenerated material whose narrow notch fails the strict contour clearance check', () => {
  const geometry = resolveShapes([
    {
      kind: 'region',
      contours: [
        [
          [0, 0, 0],
          [4, 0, 0],
          [4, 4, 0],
          [2.00025, 4, 0],
          [2.00025, 1, 0],
          [1.99975, 1, 0],
          [1.99975, 4, 0],
          [0, 4, 0],
        ],
      ],
    },
  ]);
  expect(geometry.components).toBe(1);
  expect(geometry.areaMm2).toBeCloseTo(16 - 3 * 0.0005, 10);
  expect(() => exportGerberLayers([{ geometry, visible: true }])).toThrow('1 µm clearance');
});

it.each(
  (['x1', 'x2'] as const).flatMap((profile) =>
    ([0, 1, 2, 3] as const).map((turns) => ({ profile, turns })),
  ),
)(
  'regenerates a rectangular contour with narrow cuts in $profile after $turns quarter turns',
  async ({ profile, turns }) => {
    const geometry = resolveShapes([
      {
        kind: 'region',
        contours: [
          (
            [
              [0, 0, 0],
              [4, 0, 0],
              [4, 0.75, 0],
              [3.5, 0.75, 0],
              [3.5, 1.25, 0],
              [4, 1.25, 0],
              [4, 4, 0],
              [2.000376, 4, 0],
              [2.000376, 1, 0],
              [1.999625, 1, 0],
              [1.999625, 4, 0],
              [0, 4, 0],
            ] as const
          ).map(([x, y]) => {
            const rotations = [
              [x, y, 0],
              [-y, x, 0],
              [-x, -y, 0],
              [y, -x, 0],
            ] as const;
            const [u, v] = rotations[turns];
            return [u || 0, v || 0, 0];
          }),
        ],
      },
    ]);
    const output = exportGerberLayers([{ geometry, visible: true }], profile);
    const narrowSide = /(^21,0,(?:[\d.]+,)?)0\.0007510,/m;
    expect(output).toMatch(narrowSide);
    expect(output).not.toContain('%LPC*%');
    const read = (text: string) => interpretGerber(text, { allowLegacySyntax: false });
    const original = read(output);
    expect(original.diagnostics).toEqual([]);
    expect(original.geometry).toMatchObject({
      components: 1,
      holes: 0,
      boundsMm: geometry.boundsMm,
    });
    expect(original.geometry?.areaMm2).toBeCloseTo(16 - 0.25 - 3 * 0.000751, 10);
    expect(original.geometry?.contours.map(gerberBoundaryKey)).toEqual(
      geometry.contours.map(gerberBoundaryKey),
    );
    const [imported] = await importFiles([new File([output], 'notched.gbr')], () => 'notched');
    expect(imported?.state).toBe('ready');
    expect(imported?.geometry?.contours.map(gerberBoundaryKey)).toEqual(
      geometry.contours.map(gerberBoundaryKey),
    );

    // An independent width perturbation of 0.5 µm still leaves a positive cut.
    for (const width of [0.000251, 0.001251]) {
      const altered = read(output.replace(narrowSide, `$1${width.toFixed(7)},`));
      expect(altered.diagnostics).toEqual([]);
      expect(altered.geometry).toMatchObject({ components: 1, holes: 0 });
      expect(altered.geometry?.areaMm2).toBeCloseTo(16 - 0.25 - 3 * width, 10);
    }
  },
);

it('replays verified source with a sliced-pour advisory', () => {
  const rectangle = (x: number, y: number, r: number, t: number) =>
    `G36*X${x}000000Y${y}000000D02*X${r}000000D01*Y${t}000000D01*X${x}000000D01*Y${y}000000D01*G37*`;
  const source =
    '%FSLAX66Y66*%%MOMM*%%TF.FileFunction,Copper,L1,Top*%G01*' +
    rectangle(0, 0, 4, 1) +
    rectangle(0, 3, 4, 4) +
    rectangle(0, 1, 1, 3) +
    rectangle(3, 1, 4, 3) +
    'M02*';
  const { geometry, diagnostics } = interpretGerber(source, { allowLegacySyntax: false });
  expect(diagnostics.map(({ code }) => code)).toEqual(['POSSIBLE_SLICED_POUR']);
  expect(exportGerberLayers([{ source, geometry, visible: true }])).toBe(source);
});

it('regenerates a sampled square stroke from edited material within half a micrometre', () => {
  const source =
    '%FSLAX66Y66*%%MOMM*%%ADD10C,0.010*%D10*G01*X0Y0D02*X5000000D01*Y5000000D01*X0D01*Y0D01*M02*';
  const baseline = interpretGerber(source).geometry;
  if (!baseline?.approximated) throw new Error('Missing sampled stroke');
  const edit = transformGeometry(baseline, { angle: 0, translation: { x: 2, y: 3 } });
  const output = exportGerberLayers([{ geometry: edit, visible: true }]);
  const restored = interpretGerber(output, { allowLegacySyntax: false });
  expect(restored.diagnostics).toEqual([]);
  expect(restored.geometry?.components).toBe(1);
  expect(restored.geometry?.holes).toBe(1);
  const radius = 0.005;
  const area = 25 + 20 * radius + Math.PI * radius ** 2 - (5 - 2 * radius) ** 2;
  const perimeter = 20 + 2 * Math.PI * radius + 4 * (5 - 2 * radius);
  expect(Math.abs((restored.geometry?.areaMm2 ?? 0) - area)).toBeLessThan(perimeter * 0.0005);
  const outer = restored.geometry?.contours.find(({ depth }) => depth === 0);
  if (outer?.kind !== 'path') throw new Error('Missing square stroke boundary');
  for (const [i, [x, y]] of outer.vertices.entries()) {
    const next = outer.vertices[(i + 1) % outer.vertices.length];
    if (!next) throw new Error('Missing square stroke edge');
    for (const t of [0, 0.5, 1]) {
      const u = x + (next[0] - x) * t;
      const v = y + (next[1] - y) * t;
      // The exterior is the locus at distance 5 µm from the 5 × 5 mm track bounds.
      const distance = Math.hypot(Math.max(0, 2 - u, u - 7), Math.max(0, 3 - v, v - 8));
      expect(Math.abs(distance - radius)).toBeLessThanOrEqual(0.0005);
    }
  }
});

it('reports provisional artwork when exporting an imported Gerber with an unknown command', () => {
  const source =
    '%TF.FilePolarity,Positive*%%FSLAX36Y36*%%MOMM*%%ADD10C,1*%D10*X0Y0D03*%ZZnew*%M02*';
  const { geometry, diagnostics } = interpretGerber(source);
  const reports: string[] = [];
  const output = exportGerberLayers(
    [{ source, geometry, diagnostics, visible: true }],
    'x2',
    (message) => reports.push(message),
  );
  expect(output).not.toContain('ZZnew');
  expect(reports).toContain(
    'Gerber output contains provisional artwork. Unsupported source commands were skipped.',
  );
  expect(interpretGerber(output, { skipUnknownCommands: false }).geometry?.contours).toEqual(
    geometry?.contours,
  );
});

it('reports mixed drawing data on export and retains declarations on verified X2 replay', () => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Copper,L1,Top*%' +
    '%TA.AperFunction,NonMaterial*%%ADD10C,1*%D10*X0Y0D03*M02*';
  const { geometry, diagnostics, fileAttributes } = interpretGerber(source);
  const reports: string[] = [];
  const output = exportGerberLayers(
    [{ source, geometry, diagnostics, attributes: fileAttributes, visible: true }],
    'x2',
    (message) => reports.push(message),
  );
  expect(output).toBe(source);
  expect(reports).toEqual([
    'Gerber output includes declared drawing elements from manufacturing layers.',
  ]);
});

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
  const attributes = {
    '.ProjectId': ['A,B%*', 'f81d4fae-7dec-11d0-a765-00a0c91e6bf6', 'rev'],
    '.MD5': ['obsolete'],
  };
  const output = exportGerberLayers([{ geometry, attributes, visible: true, artworkEdited: true }]);
  expect(interpretGerber(output).fileAttributes['.ProjectId']).toEqual(attributes['.ProjectId']);
  expect(output).not.toContain('.MD5');
});

it('keeps custom metadata and omits deprecated or invalid attributes during regeneration', () => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%TF.ProjectId,Board,bad,rev*%%TA.AperFunction,Drawing*%%ADD10C,1*%' +
    '%TOCustom,valid*%%TO.UnknownReserved,bad*%D10*X0Y0D03*M02*';
  const original = interpretGerber(source);
  const output = exportGerberLayers([
    { visible: true, geometry: original.geometry, attributes: original.fileAttributes, source },
  ]);
  expect(output).not.toMatch(/ProjectId|Drawing|UnknownReserved/);
  const regenerated = interpretGerber(output, { allowLegacySyntax: false });
  expect(regenerated.diagnostics).toEqual([]);
  expect(regenerated.objects[0]?.objectAttributes.Custom).toEqual(['valid']);
  expect(regenerated.geometry?.contours).toEqual(original.geometry?.contours);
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

it('regenerates legacy routed strokes with their explicit same-point moves', () => {
  const source =
    '%FSLAX24Y24*%%MOMM*%%TF.FileFunction,Plated,1,2,PTH,Rout*%%ADD10C,0.2*%D10*G01*' +
    'X10000Y10000D02*X30000D01*Y20000D01*D02*Y30000D01*M02*';
  const original = interpretGerber(source);
  const output = exportGerberLayers([
    { source, geometry: original.geometry, attributes: original.fileAttributes, visible: true },
  ]);
  const result = interpretGerber(output, { allowLegacySyntax: false });
  expect(result.diagnostics).toEqual([]);
  expect(result.geometry?.contours).toEqual(original.geometry?.contours);
  const ids = result.geometry?.sourceOperations?.map(({ metadata }) => metadata.routPath);
  expect(ids).toHaveLength(3);
  expect(ids?.[0]).toEqual(ids?.[1]);
  expect(ids?.[1]).not.toEqual(ids?.[2]);
  expect(output).toContain('X3000000Y2000000D02*');
});

it.each(['x1', 'x2'] as const)(
  'translates nested block flashes without moving their local operands in %s',
  (profile) => {
    const source =
      '%FSLAX36Y36*%%MOMM*%\n' +
      '%ADD10C,1*%\n%ABD11*%D10*X1000000Y0D03*%AB*%\n' +
      '%ABD12*%D11*X0Y2000000D03*%AB*%\n' +
      '%TO.N,GND*%D12*X3000000Y4000000D03*M02*';
    const original = interpretGerber(source);
    if (!original.geometry) throw new Error('Missing nested flash');
    const geometry = transformGeometry(original.geometry, {
      angle: 0,
      translation: { x: 5, y: -2 },
    });
    const output = exportGerberLayers(
      [
        {
          visible: true,
          artworkEdited: true,
          geometry,
          attributes: original.fileAttributes,
          source,
        },
      ],
      profile,
    );
    expect(output).toContain('%ABD11*%D10*X1000000Y0D03*%AB*%');
    expect(output).toContain('%ABD12*%D11*X0Y2000000D03*%AB*%');
    expect(output).toContain('D12*X8000000Y2000000D03*');
    const result = interpretGerber(output, { allowLegacySyntax: false });
    expect(result.diagnostics).toEqual([]);
    expect(result.geometry?.contours).toEqual([
      { kind: 'circle', centre: { x: 9, y: 4 }, radius: 0.5, depth: 0 },
    ]);
    expect(result.objects[0]?.objectAttributes['.N']).toEqual(
      profile === 'x2' ? ['GND'] : undefined,
    );
  },
);

it('translates a zero-width profile on the original tool stream', () => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Profile,NP*%%ADD10C,0*%D10*G01*X0Y0D02*X1000000D01*Y1000000D01*X0Y0D01*M02*';
  const original = interpretGerber(source);
  if (!original.geometry) throw new Error('Missing profile');
  const geometry = transformGeometry(original.geometry, {
    angle: 0,
    translation: { x: -1, y: 3 },
  });
  const output = exportGerberLayers([
    { visible: true, artworkEdited: true, geometry, attributes: original.fileAttributes, source },
  ]);
  expect(output).toContain('X-1000000Y3000000D02*X0D01*Y4000000D01*X-1000000Y3000000D01*');
  const result = interpretGerber(output, { allowLegacySyntax: false });
  expect(result.diagnostics).toEqual([]);
  expect(result.geometry?.previewHairlines).toEqual(geometry.previewHairlines);
});

it('regenerates a rotated zero-width profile as a circular tool centreline', () => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Profile,NP*%%ADD10C,0*%D10*G75*G03*X1000000Y0D02*I-1000000J0D01*M02*';
  const original = interpretGerber(source);
  if (!original.geometry) throw new Error('Missing profile');
  const geometry = transformGeometry(original.geometry, {
    angle: Math.PI / 6,
    translation: { x: 3, y: 4 },
  });
  const output = exportGerberLayers([
    { visible: true, artworkEdited: true, geometry, attributes: original.fileAttributes, source },
  ]);
  expect(output).toContain('%ADD10C,0*%');
  expect(output).not.toContain('G36*');
  const result = interpretGerber(output, { allowLegacySyntax: false });
  expect(result.diagnostics).toEqual([]);
  expect(result.geometry?.contours).toEqual([]);
  const path = result.geometry?.gerberProfilePaths?.[0];
  expect(path).toHaveLength(2);
  for (const [x, y, bulge] of path ?? []) {
    expect(Math.hypot(x - 3, y - 4)).toBeCloseTo(1, 6);
    expect(bulge).toBeCloseTo(1);
  }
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

it('retains verified source tools and attributes when a translated draw has a redundancy advisory', () => {
  const draw = 'X0Y0D02*X2000000D01*';
  const source =
    '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Copper,L1,Top*%%ADD10C,0.2*%D10*G01*' +
    '%TONet,A*%%TOGroup,1*%' +
    draw +
    '%TD*%%TOGroup,1*%%TONet,A*%' +
    draw +
    'M02*';
  const original = interpretGerber(source);
  if (!original.geometry) throw new Error('Missing draw');
  const geometry = transformGeometry(original.geometry, {
    angle: 0,
    translation: { x: 1, y: 3 },
  });
  const output = exportGerberLayers([
    { source, geometry, attributes: original.fileAttributes, artworkEdited: true, visible: true },
  ]);
  expect(output).toBe(
    source
      .replace('%FSLAX36Y36*%', '%FSLAX66Y66*%')
      .replaceAll(draw, 'X1000000Y3000000D02*X3000000D01*'),
  );
});

it.each([false, true])('retains text on disjoint strokes after translation (block %s)', (block) => {
  const strokes =
    'G01*G36*X0Y0D02*X1000000D01*Y2000000D01*X0D01*Y0D01*X3000000Y0D02*X4000000D01*Y2000000D01*X3000000D01*Y0D01*G37*';
  const source =
    '%FSLAX36Y36*%%MOMM*%%TA.FlashText,II,B*%' +
    (block ? '%ABD11*%' + strokes + '%AB*%D11*X0Y0D03*' : strokes) +
    'M02*';
  const base = interpretGerber(source).geometry;
  if (!base) throw new Error('Missing text');
  const moved = transformGeometry(base, { angle: 0, translation: { x: 5, y: 7 } });
  const result = interpretGerber(exportGerber(moved, true, 'x2'), { allowLegacySyntax: false });
  expect(result.diagnostics).toEqual([]);
  expect(result.geometry?.components).toBe(2);
  expect(result.geometry?.areaMm2).toBeCloseTo(4);
  expect(result.objects.map((o) => o.apertureAttributes['.FlashText'])).toEqual([
    ['II', 'B'],
    ['II', 'B'],
  ]);
});

it.each([0, 999, -999, 999999.874999, -999999.874999])(
  'keeps a circular conductor region at %s mm on regeneration',
  (x) => {
    const source =
      '%FSLAX36Y36*%%MOMM*%%TA.AperFunction,Conductor*%%TO.N,GND*%G75*G03*G36*X125000Y0D02*X125000Y0I-125000J0D01*G37*M02*';
    const base = interpretGerber(source).geometry;
    if (!base) throw new Error('Missing disc');
    const output = exportGerber(
      transformGeometry(base, { angle: 0, translation: { x, y: -x } }),
      true,
      'x2',
    );
    expect(output).not.toContain('D03*');
    const result = interpretGerber(output, {
      allowLegacySyntax: false,
      maxCoordinateMm: 1_000_000,
    });
    expect(result.diagnostics).toEqual([]);
    expect(result.objects[0]?.objectAttributes['.N']).toEqual(['GND']);
    expect(result.geometry?.holes).toBe(0);
    expect(result.geometry?.areaMm2).toBeCloseTo(Math.PI / 64, 6);
    const bounds = result.geometry?.boundsMm;
    if (!bounds) throw new Error('Missing bounds');
    for (const [edge, delta] of [
      [bounds.min, -0.125],
      [bounds.max, 0.125],
    ] as const) {
      expect(Math.abs(edge.x - (x + delta))).toBeLessThanOrEqual(0.0005);
      expect(Math.abs(edge.y - (-x + delta))).toBeLessThanOrEqual(0.0005);
    }
  },
);

it('retains the complete source net list across a clear through-cut', () => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%ADD10R,1X4*%%TA.AperFunction,Conductor*%%TO.N,A,B*%G01*G36*X0Y0D02*X3000000D01*Y2000000D01*X0D01*Y0D01*G37*%TD*%%LPC*%D10*X1500000Y1000000D03*M02*';
  const base = interpretGerber(source).geometry;
  if (!base) throw new Error('Missing cut region');
  const output = exportGerber(
    transformGeometry(base, { angle: 0, translation: { x: 5, y: 7 } }),
    true,
    'x2',
  );
  const result = interpretGerber(output, { allowLegacySyntax: false });
  expect(result.diagnostics).toEqual([]);
  expect(result.geometry?.components).toBe(2);
  expect(result.geometry?.areaMm2).toBeCloseTo(4);
  expect(result.objects.map((o) => o.objectAttributes['.N'])).toEqual([['A', 'B']]);
});

it.each([false, true])(
  'rotates component orientation anticlockwise after an optional flip about X (%s)',
  (flip) => {
    const source =
      '%FSLAX36Y36*%%MOMM*%%TF.FileFunction,Component,L1,Top*%%TA.AperFunction,ComponentMain*%%ADD10C,0.3*%D10*%TO.C,U1*%%TO.CRot,30*%X0Y0D03*M02*';
    const base = interpretGerber(source).geometry;
    if (!base) throw new Error('Missing component');
    // Negating X followed by a half turn negates Y, i.e. reflection about X.
    const moved = transformGeometry(
      base,
      { angle: (flip ? Math.PI : 0) + Math.PI / 4, translation: { x: 0, y: 0 } },
      flip,
    );
    expect(
      interpretGerber(exportGerber(moved, true, 'x2')).objects[0]?.objectAttributes['.CRot'],
    ).toEqual([flip ? '15' : '75']);
  },
);

it('regenerates a native arc with overlapping terminal and trace associations', () => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%TA.AperFunction,Conductor*%%ADD10C,0.01*%%TA.AperFunction,ComponentPad*%%ADD11C,0.1*%%TD*%%TO.N,A*%D10*G75*G03*X1000000Y0D02*X1000000Y-1I-1000000J0D01*G01*X2000000Y0D01*D11*%TO.P,J1,1*%X2000000Y0D03*M02*';
  const base = interpretGerber(source).geometry;
  if (!base) throw new Error('Missing trace');
  const result = interpretGerber(exportGerber(base), { allowLegacySyntax: false });
  expect(result.diagnostics).toEqual([]);
  expect(result.geometry?.contours).toEqual(base.contours);
  expect(result.objects.map((o) => o.objectAttributes['.N'])).toEqual([['A'], ['A'], ['A']]);
  expect(result.objects[2]?.objectAttributes['.P']).toEqual(['J1', '1']);
});

it('retains a cut region net beside an unrelated pad without attributing the pad to the pour', () => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%ADD10R,1X4*%%TO.N,A*%G01*G36*X0Y0D02*X3000000D01*Y2000000D01*X0D01*Y0D01*G37*D10*%TO.N,B*%X6000000Y1000000D03*%TD*%%LPC*%X1500000Y1000000D03*M02*';
  const base = interpretGerber(source).geometry;
  if (!base) throw new Error('Missing region');
  const moved = transformGeometry(base, { angle: 0, translation: { x: 5, y: 7 } });
  const result = interpretGerber(exportGerber(moved, true, 'x2'), { allowLegacySyntax: false });
  expect(result.diagnostics).toEqual([]);
  expect(result.objects.map((o) => o.objectAttributes['.N']?.[0]).sort()).toEqual(['A', 'A', 'B']);
});

it('preserves the original inch grid for a near-full native arc', () => {
  const source =
    '%FSLAX36Y36*%%MOIN*%%ADD10C,0.001*%D10*G75*G03*X100000Y0D02*X100000Y-1I-100000J0D01*M02*';
  const base = interpretGerber(source).geometry;
  if (!base) throw new Error('Missing inch arc');
  const output = exportGerber(base);
  expect(output).toContain('%MOIN*%');
  expect(interpretGerber(output, { allowLegacySyntax: false }).geometry?.contours).toEqual(
    base.contours,
  );
});

it('keeps region attributes through an editor through-cut with one possible dark contributor', () => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%TA.AperFunction,Conductor*%%TO.N,GND*%%TOZone,plane*%' +
    'G01*G36*X0Y0D02*X3000000D01*Y2000000D01*X0D01*Y0D01*G37*M02*';
  const base = interpretGerber(source).geometry;
  if (!base) throw new Error('Missing region');
  const cutter = resolveShapes([
    { kind: 'rectangle', centre: { x: 1.5, y: 1 }, width: 1, height: 4 },
  ]);
  const geometry = combineArtwork([
    { geometry: base, polarity: 'dark' },
    { geometry: cutter, polarity: 'clear' },
  ]);
  const regenerated = interpretGerber(exportGerber(geometry), { allowLegacySyntax: false });
  expect(regenerated.diagnostics).toEqual([]);
  expect(regenerated.geometry?.areaMm2).toBe(4);
  expect(
    regenerated.objects.map(({ apertureAttributes, objectAttributes }) => [
      apertureAttributes['.AperFunction'],
      objectAttributes['.N'],
      objectAttributes.Zone,
    ]),
  ).toEqual(Array(2).fill([['Conductor'], ['GND'], ['plane']]));
});

it('moves a circular-tool draw independently while keeping other source operations', () => {
  const source =
    '%FSLAX36Y36*%%MOMM*%%TA.AperFunction,Conductor*%%ADD10C,0.2*%%TD*%%ADD11C,1*%' +
    'D10*%TO.N,A*%G01*X0Y0D02*X2000000D01*%TD*%D11*%TO.N,B*%Y3000000D03*M02*';
  const original = interpretGerber(source);
  const base = original.geometry;
  if (!base) throw new Error('Missing trace');
  const trace = selectionItems(base).find(({ bounds }) => bounds.max.y < 1);
  if (!trace) throw new Error('Missing trace selection');
  const moved = transformGeometry(artworkSubset(base, [trace.id]), {
    angle: 0,
    translation: { x: 1, y: -1 },
  });
  const geometry = replaceArtworkSubset(base, [trace.id], moved);
  const output = exportGerberLayers([
    { visible: true, artworkEdited: true, geometry, attributes: original.fileAttributes, source },
  ]);
  expect(output).toContain('X1000000Y-1000000D02*X3000000Y-1000000D01*X2000000Y0D02*');
  const regenerated = interpretGerber(output, { allowLegacySyntax: false });
  expect(regenerated.diagnostics).toEqual([]);
  expect(regenerated.objects[0]?.objectAttributes['.N']).toEqual(['A']);
  expect(regenerated.objects[1]?.flash?.origin).toEqual({ x: 2, y: 3 });
});
