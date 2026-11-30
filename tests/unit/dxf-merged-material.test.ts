import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  type DxfEntity,
  type DxfPattern,
  readDxf,
  resolveDxf,
  resolveMergedDxf,
} from '../../apps/web/artwork/dxf';
import reference from '../fixtures/dxf-simplification/material-expectations.json';

// Independent plate/circle mathematics and ezdxf approval are recorded before implementation.
it('merges the approved tiled material without filling its four holes', () => {
  const source = readFileSync(reference.source, 'utf8');
  expect(createHash('sha256').update(source).digest('hex')).toBe(reference.sha256);
  const pattern = readDxf(source);
  expect(() => resolveDxf(pattern, 'mm', pattern.layers)).toThrow(/cross or touch/);
  const geometry = resolveMergedDxf(pattern, 'mm', pattern.layers);
  expect(geometry.areaMm2).toBeCloseTo(48 - Math.PI, 5);
  expect(geometry.holes).toBe(reference.holes);
  expect(geometry.components).toBe(reference.components);
  expect(geometry.boundsMm).toEqual({ min: { x: 0, y: 0 }, max: { x: 6, y: 8 } });
  expect(resolveMergedDxf(pattern, 'in', pattern.layers).areaMm2).toBeCloseTo(
    (48 - Math.PI) * 25.4 ** 2,
    3,
  );
  expect(
    resolveMergedDxf(pattern, 'mm', pattern.layers, { mode: 'nested', types: ['CIRCLE'] }).areaMm2,
  ).toBeCloseTo(Math.PI, 8);
});
const rectangle = (x: number, y: number, w: number, h: number): DxfEntity => ({
  layer: '0',
  type: 'LWPOLYLINE',
  tags: [
    [90, '4'],
    [70, '1'],
    ...[
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ].flatMap(
      ([a, b]) =>
        [
          [10, String(a)],
          [20, String(b)],
        ] as const,
    ),
  ],
});
const drawing = (entities: DxfEntity[]): DxfPattern => ({ entities, layers: ['0'], units: 'mm' });
it('refuses touching inner boundaries and ambiguous ownership', () => {
  expect(() =>
    resolveMergedDxf(drawing([rectangle(0, 0, 10, 10), rectangle(0, 2, 2, 2)]), 'mm', ['0']),
  ).toThrow(/ambiguously/);
  expect(() =>
    resolveMergedDxf(
      drawing([rectangle(0, 0, 10, 10), rectangle(5, 0, 10, 10), rectangle(6, 2, 2, 2)]),
      'mm',
      ['0'],
    ),
  ).toThrow(/ambiguous ownership/);
});
it('retains islands within each nesting tree before combining neighbouring material', () => {
  // 100 - 36 + 4 plus a neighbouring 20 square millimetre rectangle.
  const geometry = resolveMergedDxf(
    drawing([
      rectangle(0, 0, 10, 10),
      rectangle(2, 2, 6, 6),
      rectangle(4, 4, 2, 2),
      rectangle(10, 0, 2, 10),
    ]),
    'mm',
    ['0'],
  );
  expect(geometry.areaMm2).toBeCloseTo(88, 8);
  expect(geometry.holes).toBe(1);
  expect(geometry.components).toBe(2);
});
