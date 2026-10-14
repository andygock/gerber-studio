import { readFileSync } from 'node:fs';
import { resolveShapes } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { strFromU8, unzipSync } from 'fflate';
import gerberToSvg from 'gerber-to-svg';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { newArtworkLayer } from '../../apps/web/artwork/layers';
import { exportBatch } from '../../apps/web/export/batch';
import { exportGerber, exportGerberLayers } from '../../apps/web/export/gerber';

// Approved independent source fixtures supply numerical truth; the unrelated reader also checks output.
describe('resolved Gerber export', () => {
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
