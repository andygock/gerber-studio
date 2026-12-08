// Frozen S001 inputs come from unrelated ezdxf construction; physical expectations are independently derived.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { containsPoint } from '@gerber-studio/geometry';
import { validateDocument } from '@gerber-studio/project/project/geometry-admission';
import { describe, expect, it } from 'vitest';
import { readDxf, resolveDxf } from '../../apps/web/artwork/dxf';
import manifest from '../fixtures/stencil/manifest.json';

const drawing = (name: string) => readFileSync(`tests/fixtures/stencil/${name}.dxf`, 'utf8');
const minimal = (body: string) => `0\nSECTION\n2\nENTITIES\n${body}0\nENDSEC\n0\nEOF\n`;
const path = (points: number[][], closed = 1) =>
  `0\nLWPOLYLINE\n90\n${points.length}\n70\n${closed}\n${points.map(([x, y, b = 0]) => `10\n${x}\n20\n${y}\n42\n${b}\n`).join('')}`;
describe('independent S001 DXF stencil boundaries', () => {
  it('freezes source checksums and mm/in physical truth', () => {
    for (const source of manifest.sources)
      expect(createHash('sha256').update(readFileSync(source.source)).digest('hex')).toBe(
        source.sha256,
      );
    for (const name of ['units-mm', 'units-in']) {
      const input = readDxf(drawing(name));
      const geometry = resolveDxf(input, input.units ?? 'mm', input.layers);
      expect(geometry.areaMm2).toBeCloseTo(1129.03, 8);
      expect(geometry.boundsMm).toEqual({ min: { x: 0, y: 0 }, max: { x: 50.8, y: 25.4 } });
      expect(geometry.holes).toBe(1);
      expect(containsPoint(geometry, { x: 25.4, y: 12.7 })).toBe(false);
      expect(Object.isFrozen(geometry.contours)).toBe(true);
    }
  });
  it('admits concentric circles in either source order', () => {
    for (const radii of [
      [1, 2],
      [2, 1],
    ]) {
      const input = readDxf(
        minimal(radii.map((r) => `0\nCIRCLE\n10\n0\n20\n0\n40\n${r}\n`).join('')),
      );
      const ring = validateDocument(resolveDxf(input, 'mm', input.layers));
      expect(ring.areaMm2).toBeCloseTo(3 * Math.PI, 10);
      expect(ring.contourParents).toEqual([null, 0]);
      expect(containsPoint(ring, { x: 0, y: 0 })).toBe(false);
    }
  });

  it('retains all three nested windows and their solid webs', () => {
    const input = readDxf(drawing('windows')),
      geometry = resolveDxf(input, 'mm', input.layers);
    expect(geometry.areaMm2).toBe(48);
    expect(geometry.holes).toBe(3);
    expect(geometry.components).toBe(1);
    expect(containsPoint(geometry, { x: 4.5, y: 4 })).toBe(true);
    expect(containsPoint(geometry, { x: 2, y: 4 })).toBe(false);
  });
  it('preserves a semicircular bulge with independent ezdxf dimensions', () => {
    const input = readDxf(
        minimal(
          path([
            [0, 0, 1],
            [4, 0, 0],
          ]),
        ),
      ),
      geometry = resolveDxf(input, 'mm', input.layers);
    expect(geometry.areaMm2).toBeCloseTo(2 * Math.PI, 10);
    expect(geometry.boundsMm?.min.y).toBeCloseTo(-2, 10);
  });
  it('rejects open, unsupported, crossing, touching and malformed boundaries', () => {
    for (const body of [
      path(
        [
          [0, 0],
          [2, 0],
          [2, 2],
        ],
        0,
      ),
      '0\nARC\n',
      path([
        [0, 0],
        [2, 2],
        [0, 2],
        [2, 0],
      ]),
      path([
        [0, 0],
        [2, 0],
        [2, 2],
        [0, 2],
      ]) +
        path([
          [2, 0],
          [4, 0],
          [4, 2],
          [2, 2],
        ]),
    ]) {
      const input = readDxf(minimal(body));
      expect(() => resolveDxf(input, 'mm', input.layers)).toThrow();
    }
    expect(() => readDxf('0\nEOF\n')).toThrow();
    expect(() => readDxf('0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n')).toThrow();
  });
  it('does not silently import unselected or unavailable CAD layers', () => {
    const input = readDxf(
      minimal(
        `${path([
          [0, 0],
          [2, 0],
          [2, 2],
          [0, 2],
        ])}0\nTEXT\n8\nNOTES\n1\nannotation\n`,
      ),
    );
    expect(() => resolveDxf(input, 'mm', input.layers)).toThrow('TEXT');
    expect(resolveDxf(input, 'mm', ['0']).areaMm2).toBe(4);
    expect(() => resolveDxf(input, 'mm', ['missing'])).toThrow();
  });
});
