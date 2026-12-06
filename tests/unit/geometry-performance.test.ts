import { createRequire } from 'node:module';
import {
  containsPoint,
  freezeGeometry,
  resolveExposures,
  type Shape,
  type Vertex,
} from '@gerber-studio/geometry';
import { describe, expect, it, vi } from 'vitest';

const Clipper = createRequire(new URL('../../packages/geometry/package.json', import.meta.url))(
  'clipper-lib',
) as { Clipper: { prototype: { Execute: (...args: unknown[]) => boolean } } };

const rectangle = (x: number, y: number, width: number, height: number): Shape => ({
  kind: 'rectangle',
  centre: { x, y },
  width,
  height,
});
describe('analytical clipping optimisation regressions', () => {
  it('resolves a bridged EvenOdd closed walk as 600 independently defined square holes', () => {
    // A 100×100 square minus 600 disjoint 1×1 squares is 9400 mm².
    // Every connecting bridge is traversed twice, so it has zero EvenOdd material.
    const vertices: Vertex[] = [
      [0, 0, 0],
      [100, 0, 0],
      [100, 100, 0],
      [0, 100, 0],
      [0, 0, 0],
    ];
    for (let i = 0; i < 600; i++) {
      const x = (i % 30) * 3 + 2,
        y = Math.floor(i / 30) * 3 + 2;
      vertices.push(
        [x, y, 0],
        [x + 1, y, 0],
        [x + 1, y + 1, 0],
        [x, y + 1, 0],
        [x, y, 0],
        [0, 0, 0],
      );
    }
    const geometry = resolveExposures([
      { polarity: 'dark', shape: { kind: 'region', contours: [vertices] } },
    ]);
    expect(geometry.areaMm2).toBe(9400);
    expect(geometry.holes).toBe(600);
    expect(geometry.components).toBe(1);
    expect(geometry.approximated).toBe(false);
    expect(containsPoint(geometry, { x: 2.5, y: 2.5 })).toBe(false);
    expect(containsPoint(geometry, { x: 99, y: 99 })).toBe(true);
    expect(geometry.contourParents?.filter((parent) => parent === null)).toHaveLength(1);
  });

  it('preserves EvenOdd cancellation, reversed loops and ordered restoration', () => {
    const loop: Vertex[] = [
      [0, 0, 0],
      [4, 0, 0],
      [4, 4, 0],
      [0, 4, 0],
    ];
    const twice: Shape = { kind: 'region', contours: [[...loop, ...loop]] };
    expect(resolveExposures([{ polarity: 'dark', shape: twice }]).areaMm2).toBe(0);
    const bridged: Shape = {
      kind: 'region',
      contours: [
        [...loop, [0, 0, 0], [1, 1, 0], [1, 3, 0], [3, 3, 0], [3, 1, 0], [1, 1, 0], [0, 0, 0]],
      ],
    };
    const geometry = resolveExposures([
      { polarity: 'dark', shape: rectangle(2, 2, 6, 6) },
      { polarity: 'clear', shape: bridged },
      { polarity: 'dark', shape: rectangle(0.5, 0.5, 0.5, 0.5) },
    ]);
    expect(geometry.areaMm2).toBe(36 - (16 - 4) + 0.25);
    expect(containsPoint(geometry, { x: 2, y: 2 })).toBe(true);
    expect(containsPoint(geometry, { x: 0.5, y: 0.5 })).toBe(true);
    expect(containsPoint(geometry, { x: 3.5, y: 3.5 })).toBe(false);
  });
  // The area and hole counts are analytical; the Clipper call-count assertion is a separate performance regression guard and intentionally does not serve as geometry truth.
  it('batches strictly convex rectangular regions with unchanged area and hole topology', () => {
    const execute = vi.spyOn(Clipper.Clipper.prototype, 'Execute');
    try {
      const geometry = resolveExposures([
        { polarity: 'dark', shape: rectangle(40, 15, 80, 30) },
        ...Array.from({ length: 600 }, (_, i) => {
          const x = (i % 40) * 2 + 1,
            y = Math.floor(i / 40) * 2 + 1;
          return {
            polarity: 'clear' as const,
            shape: {
              kind: 'region' as const,
              contours: [
                [
                  [x - 0.3, y - 0.3, 0],
                  [x + 0.3, y - 0.3, 0],
                  [x + 0.3, y + 0.3, 0],
                  [x - 0.3, y + 0.3, 0],
                ],
              ] as const,
            },
          };
        }),
      ]);
      expect(geometry.areaMm2).toBeCloseTo(2400 - 600 * 0.6 ** 2, 7);
      expect(geometry.holes).toBe(600);
      expect(geometry.components).toBe(1);
      expect(geometry.approximated).toBe(false);
      expect(execute.mock.calls.length).toBeLessThan(10);
    } finally {
      execute.mockRestore();
    }
  });

  it('keeps concave EvenOdd regions independently evaluated', () => {
    const execute = vi.spyOn(Clipper.Clipper.prototype, 'Execute');
    try {
      const shape: Shape = {
        kind: 'region',
        contours: [
          [
            [0, 0, 0],
            [4, 0, 0],
            [1, 1, 0],
            [0, 4, 0],
          ],
        ],
      };
      const geometry = resolveExposures([
        { polarity: 'dark', shape },
        { polarity: 'dark', shape },
      ]);
      expect(geometry.areaMm2).toBe(4);
      expect(geometry.components).toBe(1);
      expect(execute.mock.calls.length).toBe(2);
    } finally {
      execute.mockRestore();
    }
  });
  it('keeps isolated convex pads exact without invoking Boolean clipping', () => {
    const execute = vi.spyOn(Clipper.Clipper.prototype, 'Execute');
    try {
      const geometry = resolveExposures(
        Array.from({ length: 100 }, (_, index) => ({
          polarity: 'dark' as const,
          shape: rectangle(index * 2, 0, 1, 1),
        })),
      );
      expect(geometry.areaMm2).toBe(100);
      expect(geometry.components).toBe(100);
      expect(geometry.contourParents).toEqual(Array.from({ length: 100 }, () => null));
      expect(execute).not.toHaveBeenCalled();
    } finally {
      execute.mockRestore();
    }
  });
  it('freezes fresh Worker copies and children of externally shallow-frozen objects', () => {
    const geometry = resolveExposures([{ polarity: 'dark', shape: rectangle(0, 0, 2, 2) }]);
    const transferred = structuredClone(geometry);
    Object.freeze(transferred.contours);
    freezeGeometry(transferred);
    const contour = transferred.contours[0];
    expect(Object.isFrozen(contour)).toBe(true);
    if (contour?.kind !== 'path') throw new Error('Missing rectangle contour');
    expect(Object.isFrozen(contour.vertices)).toBe(true);
    expect(Object.isFrozen(contour.vertices[0])).toBe(true);
    expect(Object.isFrozen(transferred.shapes[0])).toBe(true);
  });
  it('cuts 600 disjoint circular holes with bounded clipping calls and exact circle recovery', () => {
    const execute = vi.spyOn(Clipper.Clipper.prototype, 'Execute');
    try {
      const geometry = resolveExposures([
        { polarity: 'dark', shape: rectangle(40, 15, 80, 30) },
        ...Array.from({ length: 600 }, (_, index) => ({
          polarity: 'clear' as const,
          shape: {
            kind: 'circle' as const,
            centre: { x: (index % 40) * 2 + 1, y: Math.floor(index / 40) * 2 + 1 },
            radius: 0.3,
          },
        })),
      ]);
      expect(geometry.areaMm2).toBeCloseTo(2400 - 600 * Math.PI * 0.3 ** 2, 7);
      expect(geometry.holes).toBe(600);
      expect(geometry.components).toBe(1);
      expect(geometry.contours.filter((contour) => contour.kind === 'circle')).toHaveLength(600);
      expect(geometry.approximated).toBe(false);
      expect(execute.mock.calls.length).toBeLessThan(10);
    } finally {
      execute.mockRestore();
    }
  });

  it('unions overlapping clear cuts, preserves restoration and signed compound holes', () => {
    const geometry = resolveExposures([
      { polarity: 'dark', shape: rectangle(0, 0, 10, 10) },
      { polarity: 'clear', shape: rectangle(-1, 0, 4, 4) },
      { polarity: 'clear', shape: rectangle(1, 0, 4, 4) },
      { polarity: 'dark', shape: rectangle(0, 0, 1, 1) },
      {
        polarity: 'dark',
        shape: {
          kind: 'compound',
          contours: [
            { kind: 'circle', centre: { x: 20, y: 0 }, radius: 2, depth: 0 },
            { kind: 'circle', centre: { x: 20, y: 0 }, radius: 1, depth: 1 },
          ],
          approximated: false,
        },
      },
    ]);
    expect(geometry.areaMm2).toBeCloseTo(100 - 24 + 1 + 3 * Math.PI, 9);
    expect(geometry.holes).toBe(2);
    expect(geometry.components).toBe(3);
  });

  it('keeps overlapping EvenOdd regions independent of neighbouring simple operands', () => {
    const region = (x: number): Shape => ({
      kind: 'region',
      contours: [
        [
          [x, 0, 0],
          [x + 4, 0, 0],
          [x + 4, 4, 0],
          [x, 4, 0],
        ],
        [
          [x + 1, 1, 0],
          [x + 3, 1, 0],
          [x + 3, 3, 0],
          [x + 1, 3, 0],
        ],
      ],
    });
    const geometry = resolveExposures([
      { polarity: 'dark', shape: region(0) },
      { polarity: 'dark', shape: region(2) },
      { polarity: 'dark', shape: rectangle(8, 2, 1, 1) },
    ]);
    // Two 12 mm² frames overlap in two 2×1 strips; their union has two 1×2 holes.
    expect(geometry.areaMm2).toBe(21);
    expect(geometry.holes).toBe(2);
    expect(geometry.components).toBe(2);
  });
});
it('combines overlapping EvenOdd rings without cancelling shared material', () => {
  const square = (r: number): Vertex[] => [
    [-r, -r, 0],
    [r, -r, 0],
    [r, r, 0],
    [-r, r, 0],
  ];
  const ring: Shape = { kind: 'region', contours: [square(5), square(3)] };
  const g = resolveExposures([
    { polarity: 'dark', shape: ring },
    { polarity: 'dark', shape: ring },
    { polarity: 'dark', shape: rectangle(0, 0, 2, 2) },
  ]);
  // Identical rings cover 100 - 36 mm² once. The central island adds 4 mm².
  expect(g.areaMm2).toBe(68);
  expect(g.holes).toBe(1);
  expect(g.components).toBe(2);
});
