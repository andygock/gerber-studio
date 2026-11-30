// S001 algebra defines transform bounds/areas independently of the replacement operation being tested.
import { readFileSync } from 'node:fs';
import { containsPoint, resolveShapes, selectionItems } from '@gerber-studio/geometry';
import { describe, expect, it } from 'vitest';
import { readDxf, resolveDxf } from '../../apps/web/artwork/dxf';
import { mirrorArtwork } from '../../apps/web/artwork/mirror';
import {
  alignmentTransform,
  defaultAlignment,
  prepareReplacement,
  referenceInstance,
  transformGeometry,
} from '../../apps/web/artwork/replacement';

const rectangle = (x: number, y: number, width: number, height: number) => ({
  kind: 'rectangle' as const,
  centre: { x, y },
  width,
  height,
});
const input = readDxf(readFileSync('tests/fixtures/stencil/windows.dxf', 'utf8'));
const windows = resolveDxf(input, 'mm', input.layers);
describe('S001 rigid alignment and pattern replacement', () => {
  it('uses independent two-point mapping without scaling', () => {
    const config = {
      ...defaultAlignment,
      mode: 'twoPoint' as const,
      sourceA: { x: 10, y: 20 },
      sourceB: { x: 30, y: 20 },
      targetA: { x: 100, y: 50 },
      targetB: { x: 100, y: 70 },
    };
    const transform = alignmentTransform(windows, windows, config);
    expect(transform.angle).toBeCloseTo(Math.PI / 2, 12);
    expect(transform.translation).toEqual({ x: 120, y: 40 });
    const moved = transformGeometry(windows, transform);
    expect(moved.boundsMm).toEqual({ min: { x: 112, y: 40 }, max: { x: 120, y: 52 } });
    expect(moved.areaMm2).toBe(48);
    expect(moved.holes).toBe(3);
    expect(() =>
      alignmentTransform(windows, windows, { ...config, targetB: { x: 100, y: 71 } }),
    ).toThrow('scaling');
  });
  it('mirrors exact arcs and keeps holes immutable', () => {
    const semicircle = resolveShapes([
      {
        kind: 'region',
        contours: [
          [
            [0, 0, 1],
            [4, 0, 0],
          ],
        ],
      },
    ]);
    const moved = transformGeometry(semicircle, { angle: 0, translation: { x: 0, y: 0 } }, true);
    expect(moved.areaMm2).toBeCloseTo(2 * Math.PI, 10);
    expect(moved.boundsMm?.min.x).toBe(-4);
    expect(moved.boundsMm?.min.y).toBeCloseTo(-2, 10);
    expect(semicircle.boundsMm?.max.x).toBe(4);
  });
  it('reflects only the selected semicircle and retains its analytic arc', () => {
    const base = resolveShapes([
      {
        kind: 'region',
        contours: [
          [
            [0, 0, 1],
            [4, 0, 0],
          ],
        ],
      },
      { kind: 'circle', centre: { x: 10, y: 0 }, radius: 1 },
    ]);
    const item = selectionItems(base).find(({ bounds }) => bounds.max.x === 4);
    if (!item) throw new Error('Missing reference semicircle.');
    // Reflect about y = 1. Its lower half-disk becomes the upper half of a circle centred at (2, 2).
    const result = mirrorArtwork(
      base,
      [item.id],
      [
        { x: 0, y: 1 },
        { x: 1, y: 1 },
      ],
      false,
    );
    const [semicircle, circle] = [...selectionItems(result)].sort(
      (a, b) => a.centre.x - b.centre.x,
    );
    expect(semicircle?.bounds.min.y).toBeCloseTo(2, 12);
    expect(semicircle?.bounds.max.y).toBeCloseTo(4, 12);
    expect(semicircle?.geometry.areaMm2).toBeCloseTo(2 * Math.PI, 12);
    const contour = semicircle?.geometry.contours[0];
    expect(
      contour?.kind === 'path' && contour.vertices.some(([, , bulge]) => Math.abs(bulge) === 1),
    ).toBe(true);
    expect(circle?.bounds).toEqual({ min: { x: 9, y: -1 }, max: { x: 11, y: 1 } });
    expect(result.approximated).toBe(false);
  });
  it('replaces two rotated sets and retains neighbouring openings', () => {
    const base = resolveShapes([
      rectangle(0, 0, 4, 2),
      rectangle(10, 0, 2, 4),
      rectangle(20, 0, 2, 2),
    ]);
    const items = selectionItems(base),
      a = items.find((i) => i.centre.x === 0),
      b = items.find((i) => i.centre.x === 10);
    if (!a || !b) throw new Error('Missing independent rectangles.');
    const ids = [a.id],
      pattern = resolveShapes([rectangle(0, 0, 2, 1)]);
    const result = prepareReplacement({
      base,
      pattern,
      referenceIds: ids,
      instances: [
        referenceInstance(ids),
        {
          ...referenceInstance([b.id]),
          transform: { angle: Math.PI / 2, translation: { x: 10, y: 0 } },
        },
      ],
      alignment: defaultAlignment,
      boundary: null,
      minimumWebMm: 0,
    });
    expect(result.geometry.areaMm2).toBe(8);
    expect(result.removed.areaMm2).toBe(16);
    expect(result.inserted.areaMm2).toBe(4);
    expect(result.geometry.components).toBe(3);
    expect(containsPoint(result.geometry, { x: 10, y: 0.9 })).toBe(true);
    expect(base.areaMm2).toBe(20);
  });
  it('clears only selected objects unless a physical boundary is explicitly supplied', () => {
    const base = resolveShapes([rectangle(0, 0, 2, 2), rectangle(3, 0, 2, 2)]),
      items = selectionItems(base),
      id = items.find((i) => i.centre.x === 0)?.id;
    if (!id) throw new Error('Missing target.');
    const request = {
      base,
      pattern: resolveShapes([rectangle(0, 0, 1, 1)]),
      referenceIds: [id],
      instances: [referenceInstance([id])],
      alignment: defaultAlignment,
      minimumWebMm: 0,
    };
    expect(prepareReplacement({ ...request, boundary: null }).geometry.areaMm2).toBe(5);
    const cleared = prepareReplacement({
      ...request,
      boundary: { min: { x: -2, y: -2 }, max: { x: 5, y: 2 } },
    });
    expect(cleared.geometry.areaMm2).toBe(1);
    expect(cleared.removed.areaMm2).toBe(8);
    expect(cleared.sourcePattern).toMatchObject({ areaMm2: 4, components: 1 });
  });
  it('rejects shared/stale/ambiguous matches and reports neighbouring overlap', () => {
    const base = resolveShapes([rectangle(0, 0, 2, 2), rectangle(3, 0, 2, 2)]),
      id = selectionItems(base)[0]?.id ?? '';
    const request = {
      base,
      pattern: resolveShapes([rectangle(0, 0, 6, 2)]),
      referenceIds: [id],
      instances: [referenceInstance([id])],
      alignment: defaultAlignment,
      boundary: null,
      minimumWebMm: 0.2,
    };
    expect(prepareReplacement(request).warnings.some((s) => s.includes('overlaps retained'))).toBe(
      true,
    );
    expect(() =>
      prepareReplacement({
        ...request,
        instances: [referenceInstance([id]), referenceInstance([id])],
      }),
    ).toThrow('share');
    expect(() =>
      prepareReplacement({
        ...request,
        instances: [{ ...referenceInstance([id]), ambiguous: true }],
      }),
    ).toThrow('orientation');
    expect(
      prepareReplacement({
        ...request,
        instances: [{ ...referenceInstance([id]), ambiguous: true, orientationDegrees: 90 }],
      }).sets,
    ).toBe(1);
  });
});
