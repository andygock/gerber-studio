import { resolveExposures } from '@gerber-studio/geometry';
import type { DrawingDefinition } from '@gerber-studio/shared';
import { expect, it } from 'vitest';
import { freezeDrawings, replayDrawings } from '../../apps/web/artwork/drawing';

// Analytic overlapping 4×4 boxes have an independently known 2×4 intersection.
const a: DrawingDefinition = {
  id: 'a',
  enabled: true,
  polarity: 'dark',
  primitive: { kind: 'rectangle', origin: { x: 0, y: 0 }, width: 4, height: 4, angle: 0 },
};
const b: DrawingDefinition = {
  ...a,
  id: 'b',
  primitive: { kind: 'rectangle', origin: { x: 2, y: 0 }, width: 4, height: 4, angle: 0 },
};
for (const [operation, area] of [
  ['union', 24],
  ['subtract', 8],
  ['intersect', 8],
  ['xor', 16],
] as const)
  it(`retains editable operands for ${operation}`, () => {
    const result: DrawingDefinition = {
      ...a,
      id: 'result',
      boolean: { operation, operands: ['a', 'b'] },
    };
    const definitions = freezeDrawings([a, b, result]);
    expect(replayDrawings(resolveExposures([]), definitions).areaMm2).toBeCloseTo(area);
    if (operation === 'union')
      expect(
        replayDrawings(resolveExposures([]), [
          a,
          {
            ...b,
            primitive: {
              ...b.primitive,
              kind: 'rectangle',
              origin: { x: 2, y: 0 },
              width: 6,
              height: 4,
              angle: 0,
            },
          },
          result,
        ]).areaMm2,
      ).toBeCloseTo(32);
  });
it('refuses missing operands and cyclic persisted graphs', () => {
  expect(() =>
    freezeDrawings([{ ...a, boolean: { operation: 'union', operands: ['a', 'missing'] } }]),
  ).toThrow();
  expect(() =>
    freezeDrawings([a, { ...b, boolean: { operation: 'union', operands: ['a', 'b'] } }]),
  ).toThrow(/Circular/);
});
