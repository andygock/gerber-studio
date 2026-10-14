import { expect, it } from 'vitest';
import { parseCoordinate, toLocal, worldFrame } from '../../apps/web/viewer/coordinates';

// Independent rigid-frame maths: a 90° UCS maps local +X to world +Y, +Y to world -X.
it('distinguishes absolute UCS points from relative UCS vectors and polar entry', () => {
  const frame = { origin: { x: 10, y: 20 }, angle: 90 };
  expect(parseCoordinate('#2,3', frame, { x: 100, y: 100 })).toEqual({ x: 7, y: 22 });
  expect(parseCoordinate('@2,3', frame, { x: 100, y: 100 })).toEqual({ x: 97, y: 102 });
  const polar = parseCoordinate('@5<90', worldFrame, { x: 2, y: 3 });
  expect(polar.x).toBeCloseTo(2, 12);
  expect(polar.y).toBe(8);
  const local = toLocal({ x: 7, y: 22 }, frame);
  expect(local.x).toBeCloseTo(2, 12);
  expect(local.y).toBeCloseTo(3, 12);
});
it('rejects malformed and out-of-envelope coordinates without accepting partial numbers', () => {
  for (const text of ['@1,', '#NaN,0', '1,2,3', '@1e309,0', '#1000001,0'])
    expect(() => parseCoordinate(text, worldFrame, { x: 0, y: 0 })).toThrow();
});
