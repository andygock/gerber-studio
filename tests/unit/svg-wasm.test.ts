import { readFileSync } from 'node:fs';
import { exportSvgLayers } from '@gerber-studio/exporter-svg';
import { resolveShapes } from '@gerber-studio/geometry';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readSvgWithWasm, validateSvgExport } from '../../apps/web/artwork/svg-wasm';
import { importFiles } from '../../apps/web/import/board';
import { importLimits } from '../../apps/web/import/config';
import { initialiseSvgWasm } from '../svg-wasm-setup';

beforeAll(() => {
  initialiseSvgWasm();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (resource) => {
    if (
      !(resource instanceof URL) ||
      resource.protocol !== 'file:' ||
      !resource.pathname.endsWith('.ttf')
    )
      throw new Error('Expected a bundled SVG font URL.');
    return new Response(new Uint8Array(readFileSync(resource)));
  });
});
afterAll(() => vi.restoreAllMocks());

const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="10mm" viewBox="0 0 20 10">${body}</svg>`;

describe('usvg WebAssembly interchange', () => {
  it('rejects malformed UTF-8 in loose SVG files before the file reader substitutes text', async () => {
    const valid = svg('<title>µ</title><rect width="5" height="2"/>');
    const bytes = new TextEncoder().encode(valid);
    bytes[bytes.indexOf(0xc2) + 1] = 0x41;
    const [layer] = await importFiles(
      [
        {
          name: 'damaged.svg',
          size: bytes.length,
          text: async () => new TextDecoder().decode(bytes),
          arrayBuffer: async () => Uint8Array.from(bytes).buffer,
        },
      ],
      () => 'damaged',
    );
    expect(layer?.state).toBe('error');
    expect(layer?.diagnostics[0]).toMatchObject({ code: 'INVALID_ENCODING' });
  });

  it('imports a boundary containing 190,000 straight segments', async () => {
    const horizontalSteps = '1 '.repeat(190_000);
    const source = svg(`<path d="M0 0h${horizontalSteps}v20000H0Z"/>`).replace(
      'viewBox="0 0 20 10"',
      'viewBox="0 0 200000 100000"',
    );
    const { geometry } = await readSvgWithWasm(source);
    expect(geometry?.components).toBe(1);
    expect(geometry?.boundsMm?.max.x).toBeCloseTo(19, 5);
    expect(geometry?.areaMm2).toBeCloseTo(38, 5);
  });

  it.each([
    '<g font-size="4" font-family="Arial">',
    '<g style="font-size: 4px; font-family: Arial">',
    '<style>.label { font-size: 4px; font-family: Arial }</style><g class="label">',
    '<g style="font: normal 4px Arial">',
  ])('uses inherited font size for em lengths from %s', async (group) => {
    const { geometry } = await readSvgWithWasm(
      svg(`${group}<rect x="2" y="2" width="2em" height="1em"/></g>`),
    );
    expect(geometry?.areaMm2).toBeCloseTo(32, 5);
    expect(geometry?.boundsMm?.max.x).toBeCloseTo(10, 5);
    expect(geometry?.boundsMm?.min.y).toBeCloseTo(-6, 5);
  });

  it('outlines live text and preserves glyph counters', async () => {
    const { geometry, diagnostics } = await readSvgWithWasm(
      svg('<text x="2" y="7" font-size="4" font-family="DejaVu Sans"><tspan>H</tspan>O</text>'),
    );
    // DejaVu Sans H is 201–1339 font units wide and rises 1493 units above the baseline.
    expect(geometry?.boundsMm?.min.x).toBeCloseTo(2 + (201 * 4) / 2048, 5);
    expect(geometry?.components).toBe(2);
    expect(geometry?.holes).toBe(1);
    expect(diagnostics).toBeUndefined();
    const onlyH = await readSvgWithWasm(
      svg('<text x="2" y="7" font-size="4"><tspan>H</tspan></text>'),
    );
    expect(onlyH.geometry?.boundsMm?.max.x).toBeCloseTo(2 + (1339 * 4) / 2048, 5);
    expect(onlyH.geometry?.boundsMm?.min.y).toBeCloseTo(-7, 5);
    expect(onlyH.geometry?.boundsMm?.max.y).toBeCloseTo(-7 + (1493 * 4) / 2048, 5);
  });

  it('shows font substitutions on the imported layer and diagnoses missing glyphs', async () => {
    const source = svg(
      '<text x="2" y="7" font-size="4" font-family="Missing Source Font" font-weight="bold">H</text>',
    );
    const [layer] = await importFiles(
      [{ name: 'label.svg', size: source.length, text: async () => source }],
      () => 'label',
    );
    expect(layer?.state).toBe('ready');
    expect(layer?.diagnostics).toEqual([
      expect.objectContaining({
        severity: 'warning',
        code: 'SVG_FONT_SUBSTITUTION',
        message: expect.stringContaining('DejaVuSans-Bold'),
      }),
    ]);
    await expect(
      readSvgWithWasm(
        svg('<rect width="1" height="1"/><text x="2" y="7" font-size="4">H&#x1F9EA;</text>'),
      ),
    ).rejects.toThrow('U+1F9EA');
  });

  it('outlines text along a local path and round-trips editor-style labels', async () => {
    const { geometry, diagnostics } = await readSvgWithWasm(
      svg(
        '<defs><path id="baseline" d="M2 7H17"/></defs><text style="font: 4px sans-serif; line-height: 1.25; -inkscape-font-specification: sans-serif; font-kerning: none"><textPath href="#baseline">HO</textPath></text>',
      ),
    );
    expect(geometry?.boundsMm?.min.x).toBeCloseTo(2 + (201 * 4) / 2048, 1);
    expect(geometry?.holes).toBe(1);
    expect(diagnostics?.map(({ code }) => code)).toEqual(['SVG_TEXT_PATH_APPROXIMATION']);
    const source = exportSvgLayers(
      [
        {
          geometry: geometry ?? null,
          id: 'label',
          displayName: 'Label',
          colour: '#000000',
          opacity: 1,
          visible: true,
        },
      ],
      { preserveBoard: true },
    );
    // The board serialization treats signed zero as the same straight-edge bulge.
    expect((await readSvgWithWasm(source, false)).geometry).toEqual(
      JSON.parse(JSON.stringify(geometry)),
    );
  });

  it('imports artwork with common SVG accessibility attributes', async () => {
    const source = svg(
      '<g role="group" tabindex="0" aria-label="Copper"><rect x="2" y="3" width="4" height="2"/></g>',
    ).replace('<svg ', '<svg role="img" aria-label="Board" focusable="false" ');
    const [layer] = await importFiles(
      [{ name: 'board.svg', size: source.length, text: async () => source }],
      () => 'board',
    );
    const { geometry } = await readSvgWithWasm(svg('<rect x="2" y="3" width="4" height="2"/>'));
    expect(layer?.state).toBe('ready');
    expect(layer?.geometry).toEqual(geometry);
    expect(layer?.geometry?.areaMm2).toBeCloseTo(8, 5);
  });

  it('ignores XML whitespace settings, editor annotations and non-geometric styling', async () => {
    const source = svg(
      '<defs><rect id="pad" x="2" y="3" width="4" height="2"/></defs><g xml:lang="en-AU" editor:fill="none" pointer-events="none" style="cursor: crosshair; user-select: none"><use xlink:href="#pad"/></g>',
    ).replace(
      '<svg ',
      '<svg xml:space="preserve" xmlns:editor="urn:example:drawing-editor" xmlns:xlink="http://www.w3.org/1999/xlink" editor:version="1" ',
    );
    const [layer] = await importFiles(
      [{ name: 'editor.svg', size: source.length, text: async () => source }],
      () => 'editor',
    );
    const { geometry } = await readSvgWithWasm(svg('<rect x="2" y="3" width="4" height="2"/>'));
    expect(layer?.state).toBe('ready');
    expect(layer?.geometry).toEqual(geometry);
  });

  it('resolves stylesheet strokes, local use and geometric clipping in physical units', async () => {
    const source = readFileSync(
      new URL('../fixtures/svg-interchange/css-stroke-clip.svg', import.meta.url),
      'utf8',
    );
    const { geometry } = await readSvgWithWasm(source);
    expect(geometry?.boundsMm?.min.x).toBeCloseTo(2, 5);
    expect(geometry?.boundsMm?.min.y).toBeCloseTo(-4, 5);
    expect(geometry?.boundsMm?.max.x).toBeCloseTo(6, 5);
    expect(geometry?.boundsMm?.max.y).toBeCloseTo(-2, 5);
    expect(geometry?.areaMm2).toBeCloseTo(8, 5);
    const rasterSource = source.replace(
      'width="20mm" height="10mm"',
      'width="200px" height="100px"',
    );
    const { data, info } = await sharp(Buffer.from(rasterSource))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([200, 100]);
    expect(data.filter((alpha, index) => index % 4 === 3 && alpha === 255)).toHaveLength(800);
  });

  it('uses the nested viewport and rounded geometry of a local symbol', async () => {
    const { geometry } = await readSvgWithWasm(
      svg(
        '<defs><symbol id="part" viewBox="0 0 10 10"><rect width="10" height="10" rx="2"/></symbol></defs><use href="#part" x="4" y="2" width="5" height="5"/>',
      ),
    );
    expect(geometry?.boundsMm?.min.x).toBeCloseTo(4, 5);
    expect(geometry?.boundsMm?.max.y).toBeCloseTo(-2, 5);
    expect(geometry?.areaMm2).toBeCloseTo(21 + Math.PI, 2);
  });

  it('applies SVG winding when subpaths overlap and when a path crosses itself', async () => {
    const d = 'M2 2H4V4H2Z M3 2H5V4H3Z';
    const nonzero = await readSvgWithWasm(svg(`<path d="${d}"/>`));
    const evenodd = await readSvgWithWasm(svg(`<path fill-rule="evenodd" d="${d}"/>`));
    const crossing = await readSvgWithWasm(svg('<path d="M3 3L6 6L6 3L3 6Z"/>'));
    expect(nonzero.geometry?.areaMm2).toBeCloseTo(6, 5);
    expect(evenodd.geometry?.areaMm2).toBeCloseTo(4, 5);
    expect(crossing.geometry?.areaMm2).toBeCloseTo(4.5, 5);
  });

  it('admits a default-filled line as a dashed stroke and intersects the SVG viewport', async () => {
    const dashed = await readSvgWithWasm(
      svg('<line x1="2" y1="4" x2="10" y2="4" stroke="black" stroke-dasharray="2 2"/>'),
    );
    const cropped = await readSvgWithWasm(svg('<rect x="18" y="9" width="5" height="4"/>'));
    expect(dashed.geometry?.components).toBe(2);
    expect(dashed.geometry?.areaMm2).toBeCloseTo(4, 5);
    expect(cropped.geometry?.areaMm2).toBeCloseTo(2, 5);
  });

  it.each([
    ['<rect width="1" height="1"/><foreignObject/>', '<foreignObject>'],
    ['<rect width="1" height="1"/><image href="data:image/png,abc"/>', '<image>'],
    ['<rect width="1" height="1" mask="url(#m)"/>', 'mask'],
    ['<rect width="1" height="1" onload="alert(1)"/>', 'onload'],
    ['<g xml:base="other.svg"><use href="#pad"/></g>', 'xml:base reference override'],
    ['<rect width="1" height="1"/><use href="file.svg#path"/>', 'external'],
    ['<rect width="1" height="1"/><use href="#missing"/>', '#missing'],
    ['<rect id="r" width="1" height="1" clip-path="url(#r)"/>', 'incompatible <rect>'],
    ['<g id="loop"><use href="#loop"/></g>', 'Circular'],
    ['<rect width="1" height="1" style="mix-blend-mode:multiply"/>', 'mix-blend-mode'],
    ['<path d="M0 0 L?"/>', 'Invalid SVG path'],
    ['<rect width="8" height="8"/><rect width="oops" height="3"/>', 'Invalid SVG width'],
  ])('diagnoses incompatible input %s', async (body, message) => {
    await expect(readSvgWithWasm(svg(body))).rejects.toThrow(message);
  });

  it.each(['artwork', 'outlines'] as const)(
    'round-trips %s with overlapping layers at the board datum',
    async (mode) => {
      const first = (await readSvgWithWasm(svg('<rect x="3" y="4" width="5" height="2"/>')))
        .geometry;
      const second = (await readSvgWithWasm(svg('<rect x="4" y="5" width="5" height="3"/>')))
        .geometry;
      const source = exportSvgLayers(
        [
          {
            geometry: first ?? null,
            id: 'first',
            displayName: 'Mask & marks',
            colour: '#115577',
            opacity: 0.7,
            visible: true,
          },
          {
            geometry: second ?? null,
            id: 'second',
            displayName: 'Copper',
            colour: '#aa7733',
            opacity: 1,
            visible: true,
          },
        ],
        { mode, units: 'in', marginMm: 0.5, preserveBoard: true },
      );
      await expect(validateSvgExport(source)).resolves.toBeUndefined();
      const file = { name: 'board.svg', size: source.length, text: async () => source };
      let id = 0;
      const process = async () => {
        const { geometry, svgLayers } = await readSvgWithWasm(source, false);
        return {
          geometry: geometry ?? null,
          ...(svgLayers && { svgLayers }),
          parseResult: null,
          diagnostics: [],
          sourceUnits: 'mm' as const,
          objects: [],
          fileAttributes: {},
        };
      };
      const layers = await importFiles([file], () => `id-${++id}`, 0, { process });
      expect(
        layers.map((layer) => [
          layer.id,
          layer.displayName,
          layer.boundsMm,
          layer.colour,
          layer.opacity,
        ]),
      ).toEqual([
        ['id-1', 'Mask & marks', first?.boundsMm, '#115577', 0.7],
        ['id-2', 'Copper', second?.boundsMm, '#aa7733', 1],
      ]);
      const atLimit = await importFiles([file], () => 'capacity', importLimits.files - 1, {
        process,
      });
      expect(atLimit.map((layer) => layer.state)).toEqual(['error']);
      const edited = source.replace('scale(1,-1)', 'translate(0.25 0) scale(1,-1)');
      const fallback = await readSvgWithWasm(edited);
      expect(fallback.svgLayers).toBeUndefined();
      expect(fallback.diagnostics?.[0]).toMatchObject({ code: 'SVG_BOARD_METADATA_IGNORED' });
      await expect(validateSvgExport(edited)).rejects.toThrow('differs');
    },
  );

  it('imports visible geometry when an editor removes the board metadata elements', async () => {
    const geometry = (await readSvgWithWasm(svg('<rect x="3" y="4" width="5" height="2"/>')))
      .geometry;
    const source = exportSvgLayers(
      [
        {
          geometry: geometry ?? null,
          id: 'rect',
          displayName: 'Board',
          colour: '#115577',
          opacity: 1,
          visible: true,
        },
      ],
      { preserveBoard: true },
    );
    const edited = source.replace(/<metadata>.*?<\/metadata>/gs, '');
    const [layer] = await importFiles(
      [{ name: 'edited.svg', size: edited.length, text: async () => edited }],
      () => 'edited',
    );
    expect(layer?.state).toBe('ready');
    expect(layer?.displayName).toBe('edited.svg');
    expect(layer?.geometry?.areaMm2).toBeCloseTo(10, 5);
    expect(layer?.boundsMm?.min.x).toBeCloseTo(0, 5);
    expect(layer?.boundsMm?.max.y).toBeCloseTo(0, 5);
    expect(layer?.diagnostics[0]).toMatchObject({ code: 'SVG_BOARD_METADATA_IGNORED' });
    await expect(validateSvgExport(edited)).rejects.toThrow('metadata is missing');
    await expect(
      readSvgWithWasm(edited.replace('</svg>', '<script>invalid</script></svg>')),
    ).rejects.toThrow(/script/i);
  });

  it('rejects a board export that could not be imported under the workspace file limit', async () => {
    await expect(validateSvgExport(' '.repeat(importLimits.svgBytes + 1))).rejects.toThrow(
      'interchange limit',
    );
  });

  it('retains analytic circle contours when re-importing a board export', async () => {
    const geometry = resolveShapes([{ kind: 'circle', centre: { x: -12, y: 6 }, radius: 2.54 }]);
    const source = exportSvgLayers(
      [
        {
          geometry,
          id: 'circle',
          displayName: 'Circle',
          colour: '#445566',
          opacity: 1,
          visible: true,
        },
      ],
      { preserveBoard: true, mode: 'outlines' },
    );
    const result = await readSvgWithWasm(source, false);
    expect(result.geometry?.contours).toEqual(geometry.contours);
    expect(result.geometry?.boundsMm).toEqual(geometry.boundsMm);
  });
});
