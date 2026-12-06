import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { containsPoint } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { unzipSync } from 'fflate';
import { expect, it } from 'vitest';
import { exportGerber } from '../../apps/web/export/gerber';

const path = 'tests/fixtures/official/downloads/gerber-layer-format-test-files_en.zip';
// Redistribution is unconfirmed. Exercise the registered archive locally without downloading it.
it.skipIf(!existsSync(path))(
  'checks official examples, independent landmarks and X1 image pairs',
  () => {
    const bytes = readFileSync(path);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(
      '7e1e6bacdc24deb92fbf08940d37ccd26cff25fc9e5ca608b919d4d542d2698f',
    );
    const files = unzipSync(bytes, { filter: (file) => file.name.endsWith('.gbr') });
    expect(Object.keys(files)).toHaveLength(11);
    const images = new Map<string, string>();
    for (const [path, source] of Object.entries(files)) {
      const name = path.split('/').at(-1) ?? '';
      const result = interpretGerber(source);
      const g = result.geometry;
      if (!g) throw new Error(name + ' ' + JSON.stringify(result.diagnostics.slice(-2)));
      const id = name.replace('_X1', '');
      const digest = createHash('sha256').update(JSON.stringify(g.contours)).digest('hex');
      if (images.has(id)) expect(digest, name).toBe(images.get(id));
      images.set(id, digest);
      if (name === 'A_drill_file.gbr' || name === 'Block_with_different_orientations.gbr') {
        const regenerated = interpretGerber(exportGerber(g)).geometry;
        for (const image of [g, regenerated]) {
          if (!image) throw new Error('Missing regenerated ' + name);
          if (name === 'A_drill_file.gbr') {
            // Four non-overlapping tool groups with 8, 8, 2 and 11 flashes.
            expect(image.components).toBe(29);
            expect(image.holes).toBe(0);
            expect(image.areaMm2).toBeCloseTo(
              Math.PI * (8 * 0.07 ** 2 + 8 * 0.12 ** 2 + 2 * 0.215 ** 2 + 11 * 0.11 ** 2),
              8,
            );
          } else {
            // Each rotated copy contains a ring, a disc and a disconnected bent stroke.
            expect(image.components).toBe(12);
            expect(image.holes).toBe(4);
            expect(containsPoint(image, { x: -2.5, y: -1 })).toBe(false);
            expect(containsPoint(image, { x: 12.5, y: 1 })).toBe(true);
          }
        }
      }
      if (name === 'Two_square_boxes.gbr' || name === 'Polarities_and_Apertures.gbr') {
        const regenerated = interpretGerber(exportGerber(g)).geometry;
        for (const image of [g, regenerated]) {
          if (!image) throw new Error('Missing regenerated ' + name);
          if (name === 'Two_square_boxes.gbr') {
            expect(image.components).toBe(2);
            expect(image.holes).toBe(2);
            const r = 0.005;
            expect(
              Math.abs(image.areaMm2 - 2 * (25 + 20 * r + Math.PI * r * r - (5 - 2 * r) ** 2)),
            ).toBeLessThan(0.00002);
          } else {
            for (const [x, y, dark] of [
              [6, 21, true],
              [12, 26, false],
              [40, 10, false],
              [42.5, 10, true],
            ] as const)
              expect(containsPoint(image, { x, y }), name).toBe(dark);
          }
        }
      }
    }
  },
  120000,
);
