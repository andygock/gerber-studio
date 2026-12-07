import { readFileSync } from 'node:fs';
import { dxfLayerNames, exportDxfLayers, exportDxfLinework } from '@gerber-studio/exporter-dxf';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';
import { readDxf, resolveDxf, resolveMergedDxf } from '../../apps/web/artwork/dxf';

const geometry = interpretGerber(readFileSync('tests/fixtures/m03/f014.gbr', 'utf8')).geometry;
const layer = { displayName: 'A/B', geometry, visible: true, colour: '#123456' };
describe('DXF production settings', () => {
  it('reopens dense outlines and hatches as material at the original coordinates', () => {
    const circles = Array.from({ length: 2001 }, (_, i) => ({
      kind: 'circle' as const,
      centre: { x: 3 * i, y: 0 },
      radius: 1,
    }));
    const boundsMm = { min: { x: -1, y: -1 }, max: { x: 6001, y: 1 } };
    const source = {
      ...layer,
      geometry: {
        shapes: [],
        contours: circles.map((circle) => ({ ...circle, depth: 0 })),
        contourParents: circles.map(() => null),
        boundsMm,
        areaMm2: 2001 * Math.PI,
        components: 2001,
        holes: 0,
        toleranceMm: 0,
        approximated: false,
      },
    };
    for (const mode of ['outlines', 'filled'] as const) {
      const drawing = readDxf(exportDxfLayers([source], { mode }));
      expect(drawing.entities).toHaveLength(mode === 'outlines' ? 2001 : 1);
      for (const resolve of [resolveDxf, resolveMergedDxf]) {
        const result = resolve(drawing, 'mm', drawing.layers);
        expect(result.boundsMm).toEqual(boundsMm);
        expect(result.components).toBe(2001);
        expect(result.holes).toBe(0);
        expect(result.areaMm2).toBeCloseTo(2001 * Math.PI, 7);
      }
    }
  });

  it('reopens large linework within the shared byte and entity limits', () => {
    const entities = Array.from({ length: 10_000 }, (_, i) => ({
      type: 'LINE' as const,
      start: [i + 0.123456789, 0.123456789] as const,
      end: [i + 0.987654321, 1.987654321] as const,
    }));
    const output = exportDxfLinework([{ name: 'Artwork', entities }]);
    expect(output.length).toBeGreaterThan(1_000_000);
    expect(readDxf(output).entities).toHaveLength(10_000);
    expect(() =>
      exportDxfLinework([{ name: 'Artwork', entities: [...entities, ...entities.slice(0, 1)] }]),
    ).toThrow('DXF exceeds 10000 entities.');
  });

  it('excludes flagged layouts and their unflagged legacy children', () => {
    const source = [
      0,
      'SECTION',
      2,
      'ENTITIES',
      0,
      'CIRCLE',
      8,
      'Board',
      410,
      'Model',
      10,
      3,
      20,
      4,
      40,
      1,
      0,
      'POLYLINE',
      8,
      'Sheet',
      67,
      1,
      66,
      1,
      0,
      'VERTEX',
      8,
      'Sheet',
      10,
      50,
      20,
      60,
      0,
      'VERTEX',
      8,
      'Sheet',
      10,
      51,
      20,
      61,
      0,
      'SEQEND',
      8,
      'Sheet',
      0,
      'INSERT',
      410,
      'Layout1',
      2,
      'PaperBlock',
      66,
      1,
      0,
      'ATTRIB',
      8,
      'Sheet',
      1,
      'Paper label',
      0,
      'SEQEND',
      8,
      'Sheet',
      0,
      'ENDSEC',
      0,
      'EOF',
    ].join('\n');
    const drawing = readDxf(source);
    expect(drawing.layers).toEqual(['Board']);
    expect(drawing.entities.map(({ type }) => type)).toEqual(['CIRCLE']);
    expect(drawing.diagnostics).toEqual([
      expect.objectContaining({
        code: 'DXF_PAPER_SPACE',
        message: expect.stringContaining('Excluded 2'),
      }),
    ]);
    expect(resolveDxf(drawing, 'mm', drawing.layers).boundsMm).toEqual({
      min: { x: 2, y: 3 },
      max: { x: 4, y: 5 },
    });
    expect(() => readDxf(source.replace(/0\nCIRCLE[\s\S]+?(?=0\nPOLYLINE)/, ''))).toThrow(
      'DXF contains only paper-space entities.',
    );
  });

  it('normal HATCH preserves external, hole and nested island paths', () => {
    const out = exportDxfLayers([layer], { mode: 'filled' });
    expect(out).toContain('HATCH');
    expect(out).toContain('91\n3\n');
    expect(out).toContain('92\n3\n');
    expect(out).toContain('92\n18\n');
    expect(out).toContain('92\n2\n');
    expect(out).toBe(exportDxfLayers([layer], { mode: 'filled' }));
  });
  it('sanitises unique CAD names case-insensitively, visibility and units', () => {
    expect(
      dxfLayerNames([
        layer,
        { ...layer, displayName: 'AB' },
        { ...layer, displayName: 'ab' },
        { ...layer, displayName: '0' },
      ]),
    ).toEqual(['AB', 'AB_2', 'ab_3', '0_2']);
    const out = exportDxfLayers([layer, { ...layer, visible: false }], { units: 'in' });
    expect(out).toContain('$INSUNITS\n70\n1\n');
    expect(out.match(/LWPOLYLINE/g)).toHaveLength(3);
    const lines = out.trimEnd().split('\n');
    const xs = lines.filter((_, index) => index % 2 === 1 && lines[index - 1] === '10').map(Number);
    expect(Math.max(...xs) * 25.4).toBeCloseTo(10, 12);
    expect(() => exportDxfLayers([{ ...layer, visible: false }])).toThrow();
    expect(() => exportDxfLayers([{ ...layer, colour: 'url(evil)' }])).toThrow();
  });
});
