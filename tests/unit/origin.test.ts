import { expect, test } from 'vitest';
import { originPlacement } from '../../apps/web/viewer/origin';

// Independent physical-to-screen expectations use the same published camera frame, not rendered pixels.
test('keeps the actual origin distinct from a docked off-screen orientation icon', () => {
  const view = { width: 100, height: 100 };
  expect(originPlacement({ centre: { x: 2, y: -3 }, pixelsPerMm: 10 }, view)).toEqual({
    point: { x: 30, y: 20 },
    visible: true,
    glyph: { x: 30, y: 20 },
  });
  const outside = originPlacement({ centre: { x: 100, y: 100 }, pixelsPerMm: 10 }, view);
  expect(outside.point).toEqual({ x: -950, y: 1050 });
  expect(outside.visible).toBe(false);
  expect(outside.glyph).toEqual({ x: 18, y: 78 });
});
