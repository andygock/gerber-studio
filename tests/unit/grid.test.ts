import { expect, test } from 'vitest';
import { defaultGrid, gridPlan } from '../../apps/web/viewer/grid';

// Independent camera maths: a 100px view centred at (2,-3), 10px/mm places x=0 at 30px and y=0 at 20px.
test('grid remains at physical zero through pan and adaptive zoom', () => {
  const options = { ...defaultGrid, enabled: true };
  const plan = gridPlan(
    { centre: { x: 2, y: -3 }, pixelsPerMm: 10 },
    { width: 100, height: 100 },
    options,
  );
  expect(plan?.x).toContainEqual({ pixel: 30, major: true });
  expect(plan?.y).toContainEqual({ pixel: 20, major: true });
  expect(plan?.stepMm).toBe(1);
  const distant = gridPlan(
    { centre: { x: 2, y: -3 }, pixelsPerMm: 0.1 },
    { width: 1200, height: 640 },
    options,
  );
  expect(distant?.stepMm).toBe(100);
  expect(distant?.x.length).toBeLessThan(200);
  expect(
    gridPlan({ centre: { x: 0, y: 0 }, pixelsPerMm: 10 }, { width: 100, height: 100 }, defaultGrid),
  ).toBeNull();
});
