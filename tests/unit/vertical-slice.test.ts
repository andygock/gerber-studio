import { readFileSync } from 'node:fs';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { parseGerber } from '@gerber-studio/gerber-parser';
import { describe, expect, it } from 'vitest';
import { importFiles, selectedFiles, withLayers } from '../../apps/web/import/board.js';

const names = [
  'f001-circle-flash',
  'f002-rect-flash',
  'f003-round-track',
  'f004-clear-hole',
  'f005-layer-mm-rectangle',
  'f006-layer-inch-circle',
];
const source = (name: string) => readFileSync(`tests/fixtures/gerber/${name}.gbr`, 'utf8');
const file = (name: string, text: string) => ({ name, size: text.length, text: async () => text });
let counter = 0;
const id = () => `test-${counter++}`;

describe('approved geometry vertical slice', () => {
  for (const name of names)
    it(`${name}: independent bounds, area, topology and deterministic exports`, () => {
      const expected = JSON.parse(
        readFileSync(`tests/fixtures/expected/${name.slice(0, 4)}.json`, 'utf8'),
      );
      const result = interpretGerber(source(name));
      expect(result.diagnostics).toEqual([]);
      const geometry = result.geometry;
      expect(geometry).not.toBeNull();
      if (!geometry?.boundsMm) throw new Error('Missing geometry');
      const b = geometry.boundsMm;
      [b.min.x, b.min.y, b.max.x, b.max.y].forEach((value, index) => {
        expect(value).toBeCloseTo(expected.bounds_mm[index], 10);
      });
      expect(geometry.areaMm2).toBeCloseTo(expected.area_mm2, 9);
      expect(geometry.holes).toBe(expected.holes);
      expect(Object.isFrozen(geometry.shapes[0])).toBe(true);
      expect(exportSvg(geometry)).toBe(exportSvg(geometry));
      expect(exportDxf(geometry)).toBe(exportDxf(geometry));
    });
  it('blocks missing EOF and malformed coordinates', () => {
    for (const text of [
      source(names[0] ?? '').replace('M02*', ''),
      source(names[0] ?? '').replace('05000000', '999999999'),
    ]) {
      const result = interpretGerber(text);
      expect(result.geometry).toBeNull();
      expect(result.diagnostics.some((d) => d.severity === 'error' && d.span)).toBe(true);
    }
  });
});

describe('shared picker/drop import and layers', () => {
  it('keeps a provisional layer and its diagnostic when a source command is unknown', async () => {
    const input = source(names[0] ?? '').replace('M02*', '%ZZfuture*%M02*');
    const [layer] = await importFiles([file('future.gbr', input)], id);
    expect(layer?.state).toBe('ready');
    expect(layer?.geometry?.components).toBe(1);
    expect(layer?.diagnostics.some(({ code }) => code === 'UNSUPPORTED_GEOMETRY')).toBe(true);
  });

  it('keeps zero-width frame paths and gaps separate from exported material', async () => {
    const fixture = source('preview-zero-width-frame');
    const [layer] = await importFiles([file('frame.gbr', fixture)], id);
    const geometry = layer?.geometry;
    if (!geometry) throw new Error('Missing frame layer');
    expect(geometry.previewHairlines).toEqual(
      [
        [0, 0, 20, 0],
        [20, 0, 20, 20],
        [20, 20, 0, 20],
        [0, 20, 0, 0],
        [5, 10, 8, 10],
        [12, 10, 15, 10],
      ].map(([x0, y0, x1, y1]) => ({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 } })),
    );
    expect(geometry.boundsMm).toEqual({ min: { x: 9, y: 9 }, max: { x: 11, y: 11 } });
    expect(geometry.areaMm2).toBeCloseTo(Math.PI, 12);
    const material = interpretGerber(
      fixture.replace(/%ADD10C,0\*%[\s\S]*?D11\*/, '%ADD11C,2*%\nD11*'),
    ).geometry;
    if (!material) throw new Error('Missing reference flash');
    expect(exportSvg(geometry)).toBe(exportSvg(material));
    expect(exportDxf(geometry)).toBe(exportDxf(material));
  });

  it('reports a legacy filename without rejecting its Gerber image', async () => {
    const text = source('f005-layer-mm-rectangle');
    const [legacy, standard] = await importFiles(
      [file('top.GTL', text), file('top.GBR', text)],
      id,
    );
    expect(legacy?.geometry?.contours).toEqual(standard?.geometry?.contours);
    expect(legacy?.diagnostics.filter(({ code }) => code === 'GERBER_FILENAME')).toHaveLength(1);
    expect(standard?.diagnostics.some(({ code }) => code === 'GERBER_FILENAME')).toBe(false);
  });

  it('mixed units and duplicate names retain absolute alignment, visibility and order', async () => {
    const files = selectedFiles({
      0: file('same.gbr', source('f005-layer-mm-rectangle')),
      1: file('same.gbr', source('f006-layer-inch-circle')),
      length: 2,
    });
    const layers = await importFiles(files, id);
    expect(layers.map((layer) => layer.state)).toEqual(['ready', 'ready']);
    expect(layers[0]?.id).not.toBe(layers[1]?.id);
    const expected = JSON.parse(readFileSync('tests/fixtures/expected/a001.json', 'utf8'));
    const board = withLayers(layers);
    const b = board.boundsMm;
    if (!b) throw new Error('Missing board bounds');
    [b.min.x, b.min.y, b.max.x, b.max.y].forEach((value, index) => {
      expect(value).toBeCloseTo(expected.shared_world_bounds_mm[index], 10);
    });
    expect(withLayers(layers.map((layer) => ({ ...layer, visible: false }))).boundsMm).toEqual(b);
    expect(withLayers([...layers].reverse()).boundsMm).toEqual(b);
    const repeated = await importFiles(files, id, layers.length);
    expect(withLayers([...layers, ...repeated]).layers).toHaveLength(4);
    expect(new Set([...layers, ...repeated].map((layer) => layer.id)).size).toBe(4);
  });
  it('file errors, archives, unrelated formats and limits do not corrupt valid siblings', async () => {
    const layers = await importFiles(
      [
        file('ok.gbr', source('f001-circle-flash')),
        file('bad.gbr', 'bad'),
        file('board.zip', 'PK\x03\x04'),
        file('board.drl', 'M48'),
        {
          name: 'large.gbr',
          size: 1_000_001,
          text: async () => {
            throw new Error('must not read');
          },
        },
        {
          name: 'unreadable.gbr',
          size: 1,
          text: async () => {
            throw new Error('read failure');
          },
        },
      ],
      id,
    );
    expect(layers.map((layer) => layer.state)).toEqual([
      'ready',
      'error',
      'error',
      'error',
      'error',
      'error',
    ]);
    expect(layers[5]?.diagnostics[0]?.code).toBe('READ_FAILED');
    expect(layers[1]?.geometry).toBeNull();
    expect(
      (await importFiles([file('ok.gbr', source('f001-circle-flash'))], id, 32))[0]?.diagnostics[0]
        ?.code,
    ).toBe('RESOURCE_LIMIT');
  });
});

describe('basic syntax isolation', () => {
  it('retains coordinate lexemes/spans and has no state leakage', () => {
    const a = source('f001-circle-flash');
    const first = parseGerber(a);
    parseGerber('bad*');
    expect(parseGerber(new TextEncoder().encode(a))).toEqual(first);
    for (const command of first.commands)
      expect(a.slice(command.span.startOffset, command.span.endOffset)).toBe(command.raw);
    expect(
      first.commands.find((command) => command.kind === 'operation' && command.coordinates.x)?.raw,
    ).toBe('X05000000Y04000000D03*');
  });
});
