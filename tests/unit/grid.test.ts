import { expect, test } from 'vitest';
import {
  cycleGrid,
  defaultGrid,
  drawGrid,
  gridDisplaySpacing,
  gridFramePlan,
  gridPlan,
  gridUnitPreset,
} from '../../apps/web/viewer/grid';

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

test('decimal inches use ten 0.1-inch subdivisions per inch and cycle off/mm/in', () => {
  const metric = cycleGrid(defaultGrid),
    inch = cycleGrid(metric),
    off = cycleGrid(inch);
  expect(metric).toMatchObject({ enabled: true, units: 'mm' });
  expect(inch).toMatchObject({ enabled: true, units: 'in', spacingMm: 2.54, majorEvery: 10 });
  expect(off.enabled).toBe(false);
  expect(cycleGrid(off)).toMatchObject({ enabled: true, units: 'mm', spacingMm: 1 });
  // Independently: 0.1 in = 2.54 mm, and at 10 px/mm a full inch spans 254 px.
  const plan = gridPlan(
    { centre: { x: 0, y: 0 }, pixelsPerMm: 10 },
    { width: 508, height: 508 },
    inch,
  );
  expect(plan?.stepMm).toBe(2.54);
  expect(plan?.x).toContainEqual({ pixel: 508, major: true });
  expect(gridDisplaySpacing(2.54, 'in')).toBe(0.1);
  expect(gridDisplaySpacing(25.4, 'in')).toBe(1);
  expect(gridUnitPreset(inch, 'mm')).toMatchObject({ spacingMm: 1, majorEvery: 5 });
});

test('UCS grid axes and dots follow independently specified translated/rotated frames', () => {
  const camera = { centre: { x: 0, y: 0 }, pixelsPerMm: 10 },
    viewport = { width: 100, height: 100 },
    grid = { ...defaultGrid, enabled: true };
  const frame = { origin: { x: 2, y: -3 }, angle: 90 };
  const plan = gridFramePlan(camera, viewport, grid, frame);
  expect(plan?.x.some((line) => Math.abs(line.value) < 1e-12 && line.major)).toBe(true);
  expect(plan?.y.some((line) => Math.abs(line.value) < 1e-12 && line.major)).toBe(true);
  const points: number[][] = [];
  const context = {
    fillRect: (...p: number[]) => points.push(p),
    globalAlpha: 1,
  } as unknown as CanvasRenderingContext2D;
  drawGrid(context, camera, viewport, { ...grid, style: 'dots' }, frame);
  expect(
    points.some(
      ([x, y, size]) =>
        Math.abs((x ?? 0) - 70) < 1e-10 && Math.abs((y ?? 0) - 80) < 1e-10 && size === 2,
    ),
  ).toBe(true);
  points.length = 0;
  drawGrid(context, camera, viewport, { ...grid, style: 'dots' }, { ...frame, angle: 45 });
  expect(
    points.some(
      ([x, y]) =>
        Math.abs((x ?? 0) - (70 + 5 * Math.SQRT2)) < 1e-10 &&
        Math.abs((y ?? 0) - (80 - 5 * Math.SQRT2)) < 1e-10,
    ),
  ).toBe(true);
});
