import { readFileSync } from 'node:fs';
import { dxfLayerNames, exportDxfLayers } from '@gerber-studio/exporter-dxf';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';

const geometry = interpretGerber(readFileSync('tests/fixtures/m03/f014.gbr', 'utf8')).geometry;
const layer = { displayName: 'A/B', geometry, visible: true, colour: '#123456' };
describe('DXF production settings', () => {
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
