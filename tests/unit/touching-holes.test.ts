import { readFileSync } from 'node:fs';
import {
  freezeGeometry,
  type GeometryDocument,
  itemContains,
  resolveExposures,
  selectionItems,
} from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';

describe('authoritative resolved contour parents', () => {
  it('F058 reference hole belongs to one outer even when its first vertex touches both', () => {
    const expected = JSON.parse(readFileSync('tests/fixtures/touching-holes/f058.json', 'utf8'));
    const reference: GeometryDocument = {
      shapes: [],
      contours: expected.boundaries.map(([vertices, depth]: [number[][], number]) => ({
        kind: 'path',
        vertices: vertices.map(([x, y]) => [x, y, 0]),
        depth,
      })),
      contourParents: [null, 0, null],
      boundsMm: null,
      areaMm2: 30.5,
      holes: 1,
      components: 2,
      toleranceMm: 0.000001,
      approximated: false,
    };
    const items = selectionItems(reference);
    expect(items.map((item) => item.geometry.areaMm2)).toEqual([14.5, 16]);
    expect(items.map((item) => item.geometry.holes)).toEqual([1, 0]);
    expect(items.map((item) => itemContains(item, { x: 3, y: 3 }))).toEqual([false, false]);
    expect(items.map((item) => itemContains(item, { x: 6, y: 6 }))).toEqual([false, true]);
    expect(items[0]?.geometry.contourParents).toEqual([null, 0]);
    expect(() => selectionItems({ ...reference, contourParents: [null] })).toThrow(
      /parent topology/,
    );
    expect(() => selectionItems({ ...reference, contourParents: [null, 1, null] })).toThrow(
      /parent topology/,
    );
  });

  it('retains parents across independent interaction partitions and Worker-style transfer', () => {
    const source = readFileSync('tests/fixtures/point-contacts/f054.gbr', 'utf8');
    const ring = interpretGerber(source).geometry;
    if (!ring?.sourceOperations) throw new Error('Missing approved ring provenance');
    const geometry = resolveExposures([
      {
        shape: { kind: 'rectangle', centre: { x: -20, y: -20 }, width: 2, height: 2 },
        polarity: 'dark',
      },
      ...ring.sourceOperations.map(({ shape, polarity }) => ({ shape, polarity })),
    ]);
    expect(geometry.contourParents).toEqual([null, null, 1, null, 3]);
    const transferred = freezeGeometry(structuredClone(geometry));
    expect(Object.isFrozen(transferred.contourParents)).toBe(true);
    expect(selectionItems(transferred).map((item) => item.geometry.holes)).toEqual([0, 1, 1]);
    expect(selectionItems(transferred).reduce((sum, item) => sum + item.geometry.areaMm2, 0)).toBe(
      28,
    );
  });
});
