import { readFileSync } from 'node:fs';
import {
  type Contour,
  contourCentroid,
  type GeometryDocument,
  itemContains,
  marqueeItems,
  resolveExposures,
  SelectionIndex,
  selectionItems,
  type Vertex,
} from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';

function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Expected fixture geometry/item.');
  return value;
}

const geometry = (contours: Contour[]): GeometryDocument => ({
  contours,
  shapes: [],
  boundsMm: null,
  areaMm2: 0,
  components: 0,
  holes: 0,
  approximated: false,
  toleranceMm: 0.005,
});
describe('resolved geometry selection', () => {
  it('indexes recorded hole ownership in linear work and reuses immutable item queries', () => {
    const document = resolveExposures(
      Array.from({ length: 1000 }, (_, i) => ({
        polarity: 'dark' as const,
        shape: { kind: 'rectangle' as const, centre: { x: i * 2, y: 0 }, width: 1, height: 1 },
      })),
    );
    let reads = 0;
    const contours = new Proxy(document.contours, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
        return Reflect.get(target, key, receiver);
      },
    });
    const input = Object.freeze({ ...document, contours });
    const items = selectionItems(input);
    expect(items).toHaveLength(1000);
    expect(items.reduce((sum, item) => sum + item.geometry.areaMm2, 0)).toBe(1000);
    expect(reads).toBeLessThan(5000);
    expect(selectionItems(input)).toBe(items);
    expect(reads).toBeLessThan(5000);
  });

  it('does not cache caller-owned mutable contours behind an external shallow freeze', () => {
    const vertices: Vertex[] = [
      [0, 0, 0],
      [2, 0, 0],
      [2, 2, 0],
      [0, 2, 0],
    ];
    const contours: Contour[] = [{ kind: 'path', vertices, depth: 0 }];
    const input = Object.freeze(geometry(contours));
    const before = selectionItems(input);
    expect(before[0]?.geometry.areaMm2).toBe(4);
    vertices[1] = [3, 0, 0];
    vertices[2] = [3, 2, 0];
    expect(selectionItems(input)[0]?.geometry.areaMm2).toBe(6);
    expect(selectionItems(input)).not.toBe(before);
  });
  it('retains holes and treats nested islands and disconnected macro pieces independently', () => {
    const items = selectionItems(
      geometry(
        [3, 2, 1].map((radius, depth) => ({
          kind: 'circle',
          centre: { x: 0, y: 0 },
          radius,
          depth,
        })),
      ),
    );
    expect(items).toHaveLength(2);
    expect(items[0]?.geometry.holes).toBe(1);
    expect(itemContains(required(items[0]), { x: 0, y: 0 })).toBe(false);
    expect(new SelectionIndex(items).hit({ x: 0, y: 0 })?.id).toBe('item-2');
    expect(new SelectionIndex(items).hit({ x: 1.5, y: 0 })).toBeUndefined();
    expect(new SelectionIndex(items).hit({ x: 2.5, y: 0 })?.id).toBe('item-0');
  });
  // For the unit-radius semicircle, the centroid is 4/(3π) from its diameter; this closed-form check guards the curved-boundary centroid path without polygon sampling.
  it('computes independent concave and exact semicircle material centroids', () => {
    const semicircle: Contour = {
      kind: 'path',
      depth: 0,
      vertices: [
        [0, -1, 1],
        [0, 1, 0],
      ],
    };
    expect(contourCentroid(semicircle).x).toBeCloseTo(4 / (3 * Math.PI), 12);
    expect(contourCentroid(semicircle).y).toBeCloseTo(0, 12);
    const items = selectionItems(
      required(interpretGerber(readFileSync('tests/fixtures/selection/f045.gbr', 'utf8')).geometry),
    );
    const concave = required(
      items.find((item) => Math.abs(item.geometry.areaMm2 - 0.75) < 1e-6 && item.centre.x < 0),
    );
    expect(concave.centre.x).toBeCloseTo(-2 - 1 / 12, 9);
    expect(concave.centre.y).toBeCloseTo(9 - 1 / 12, 9);
  });
  it('uses full containment for marquees and exact curves for picking', () => {
    const item = required(
      selectionItems(
        geometry([
          {
            kind: 'path',
            depth: 0,
            vertices: [
              [-0.6, -0.3, 0],
              [0.6, -0.3, 1],
              [0.6, 0.3, 0],
              [-0.6, 0.3, 1],
            ],
          },
        ]),
      )[0],
    );
    expect(itemContains(item, { x: 0.8999, y: 0 })).toBe(true);
    expect(itemContains(item, { x: 0.91, y: 0 })).toBe(false);
    expect(marqueeItems([item], { min: { x: -0.8, y: -1 }, max: { x: 0.8, y: 1 } })).toEqual([]);
    expect(marqueeItems([item], { min: { x: -1, y: -1 }, max: { x: 1, y: 1 } })).toEqual([item.id]);
  });
  it('groups final merged artwork and never mutates canonical geometry', () => {
    const canonical = required(
      interpretGerber('%FSLAX36Y36*%%MOMM*%%ADD10C,2*%D10*X0Y0D03*X1000000Y0D03*M02*').geometry,
    );
    const before = JSON.stringify(canonical);
    expect(selectionItems(canonical)).toHaveLength(1);
    expect(JSON.stringify(canonical)).toBe(before);
  });
});
