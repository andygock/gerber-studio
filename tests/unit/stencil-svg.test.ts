// @vitest-environment jsdom
import { containsPoint } from '@gerber-studio/geometry';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { readSvgWithWasm } from '../../apps/web/artwork/svg-wasm';
import { importFiles, withLayers } from '../../apps/web/import/board';
import { gerberOptions } from '../../apps/web/import/config';
import { defaultExportSettings } from '../../apps/web/preferences/settings';
import { decodeProject, encodeProject } from '../../apps/web/project/codec';
import { initialiseSvgWasm } from '../svg-wasm-setup';

beforeAll(initialiseSvgWasm);

const svg = (body: string, attributes = 'width="10mm" height="10mm" viewBox="0 0 10 10"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${body}</svg>`;
const read = async (source: string) => {
  const geometry = (await readSvgWithWasm(source)).geometry;
  if (!geometry) throw new Error('No SVG geometry.');
  return geometry;
};
// Expectations are analytical, authored independently of the importer. librsvg cross-checks the hole.
describe('SVG replacement physical artwork', () => {
  it('imports SVG as a layer and retains XML without false Gerber provenance after project reopen', async () => {
    const source = svg('<rect x="1" y="2" width="4" height="2"/>');
    const layers = await importFiles(
      [{ name: 'rectangle.svg', size: source.length, text: async () => source }],
      () => 'svg-layer',
    );
    expect(layers[0]?.state).toBe('ready');
    expect(layers[0]?.geometry?.areaMm2).toBeCloseTo(8, 5);
    expect(layers[0]?.sourceFormat).toBe('svg');
    expect(layers[0]?.parseResult).toBeNull();
    const bytes = await encodeProject({
      board: withLayers(layers),
      selected: 'svg-layer',
      interpretationOptions: gerberOptions,
      settings: defaultExportSettings,
      viewer: { camera: { centre: { x: 0, y: 0 }, pixelsPerMm: 10 }, pins: [] },
    });
    const result = await decodeProject(bytes);
    expect(result.board.layers[0]?.source).toBe(source);
    expect(result.board.layers[0]?.parseResult).toBeNull();
    expect(result.board.layers[0]?.geometry?.areaMm2).toBeCloseTo(8, 5);
  });
  it('uses physical dimensions, Y-up coordinates and evenodd holes', async () => {
    const source = svg('<path fill-rule="evenodd" d="M1 1H9V9H1Z M3 3H7V7H3Z"/>');
    const geometry = await read(source);
    expect(geometry.areaMm2).toBeCloseTo(48, 5);
    expect(geometry.holes).toBe(1);
    expect(geometry.boundsMm?.min.x).toBeCloseTo(1, 5);
    expect(geometry.boundsMm?.min.y).toBeCloseTo(-9, 5);
    expect(geometry.boundsMm?.max.x).toBeCloseTo(9, 5);
    expect(geometry.boundsMm?.max.y).toBeCloseTo(-1, 5);
    expect(containsPoint(geometry, { x: 5, y: -5 })).toBe(false);
    const { data, info } = await sharp(Buffer.from(source))
      .resize(1000, 1000)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(data[(500 * info.width + 500) * 4 + 3]).toBe(0);
    expect(data[(200 * info.width + 200) * 4 + 3]).toBe(255);
  });
  it('preserves winding and hole ownership for child-first subpaths', async () => {
    const path = 'M2 2V8H8V2Z M4 4H6V6H4Z M0 0H10V10H0Z';
    for (const rule of ['evenodd', 'nonzero']) {
      const document = await read(svg(`<path fill-rule="${rule}" d="${path}"/>`));
      expect(document.areaMm2).toBeCloseTo(68, 5);
      expect(containsPoint(document, { x: 3, y: -3 })).toBe(false);
      expect(containsPoint(document, { x: 5, y: -5 })).toBe(true);
    }
  });

  it('retains opaque paint in named, hex, RGB and HSL forms', async () => {
    for (const fill of [
      'DarkSlateGrey',
      '#AbC',
      '#abcdef',
      'rgb(20%,30%,40%)',
      'hsl(30deg 40% 50%)',
    ]) {
      expect((await read(svg(`<rect width="2" height="2" fill="${fill}"/>`))).areaMm2).toBeCloseTo(
        4,
        5,
      );
    }
  });

  it('ignores transparent paint in attributes and inline styles', async () => {
    for (const fill of ['#0000', '#00000000', 'rgb(0 0 0 / 0)', 'rgba(0,0,0,0)']) {
      for (const paint of [`fill="${fill}"`, `style="fill: ${fill}"`])
        expect(
          (
            await read(
              svg(`<rect width="1" height="1"/><rect x="4" width="2" height="2" ${paint}/>`),
            )
          ).areaMm2,
        ).toBeCloseTo(1, 5);
    }
  });

  it('distinguishes nonzero winding from evenodd nesting', async () => {
    expect((await read(svg('<path d="M0 0H10V10H0Z M2 2H8V8H2Z"/>'))).areaMm2).toBeCloseTo(100, 4);
    const nested = await read(svg('<path d="M0 0H10V10H0Z M2 2V8H8V2Z M4 4H6V6H4Z"/>'));
    expect(nested.areaMm2).toBeCloseTo(68, 5);
    expect(nested.holes).toBe(1);
    expect(nested.components).toBe(2);
  });
  it('keeps inch units, transformed circles and CSS pixel scaling', async () => {
    const inch = await read(
      svg('<circle cx="1" cy="0.5" r="0.1"/>', 'width="2in" height="1in" viewBox="0 0 2 1"'),
    );
    expect(inch.areaMm2).toBeCloseTo(Math.PI * 2.54 ** 2, 2);
    expect(inch.boundsMm?.min.x).toBeCloseTo(22.86, 5);
    const circle = await read(svg('<g transform="translate(3 4) rotate(90)"><circle r="1"/></g>'));
    expect(circle.areaMm2).toBeCloseTo(Math.PI, 2);
    expect(circle.boundsMm?.min.x).toBeCloseTo(2, 5);
    expect(circle.boundsMm?.min.y).toBeCloseTo(-5, 5);
    expect(circle.boundsMm?.max.x).toBeCloseTo(4, 5);
    expect(circle.boundsMm?.max.y).toBeCloseTo(-3, 5);
    const pixel = await read(svg('<rect width="96" height="96"/>', 'width="96" height="96"'));
    expect(pixel.areaMm2).toBeCloseTo(25.4 ** 2, 8);
  });
  it('bounds cubic, quadratic and elliptical curve approximation', async () => {
    const quadratic = await read(svg('<path d="M0 0Q2 4 4 0Z"/>'));
    expect(quadratic.areaMm2).toBeCloseTo(16 / 3, 2);
    expect(quadratic.approximated).toBe(true);
    expect(quadratic.toleranceMm).toBeGreaterThanOrEqual(0.001);
    expect((await read(svg('<path d="M0 0C0 4 4 4 4 0Z"/>'))).areaMm2).toBeCloseTo(9.6, 2);
    expect((await read(svg('<path d="M0 2A2 2 0 0 1 4 2Z"/>'))).areaMm2).toBeCloseTo(
      2 * Math.PI,
      2,
    );
  });
  it('unions separate overlapping elements instead of cancelling material', async () => {
    expect(
      (await read(svg('<rect width="2" height="2"/><rect x="1" width="2" height="2"/>'))).areaMm2,
    ).toBeCloseTo(6, 5);
  });
  it('rejects unsupported or ambiguous geometry rather than dropping it', async () => {
    for (const body of [
      '<foreignObject/>',
      '<use href="#a"/>',
      '<rect width="2" height="2" clip-path="url(#a)"/>',
      '<style>path{fill:none}</style>',
    ])
      await expect(read(svg(body))).rejects.toThrow();
    await expect(read('<!DOCTYPE svg><svg/>')).rejects.toThrow('XML');
    await expect(read('<svg><path></svg>')).rejects.toThrow('XML');
  });
});

it('exports outlined quadratic and cubic glyph strokes as strict Gerber geometry', async () => {
  const { interpretGerber } = await import('@gerber-studio/gerber-interpreter');
  const { exportGerber } = await import('../../apps/web/export/gerber');
  const outlines = await read(svg('<path d="M0 0Q2 4 4 0Z M5 0C5 4 9 4 9 0Z"/>'));
  const result = interpretGerber(exportGerber(outlines), { allowLegacySyntax: false });
  expect(result.diagnostics).toEqual([]);
  expect(result.geometry?.components).toBe(2);
  expect(result.geometry?.areaMm2).toBeCloseTo(outlines.areaMm2, 5);
  expect(Math.abs(outlines.areaMm2 - (16 / 3 + 9.6))).toBeLessThan(0.01);
});
