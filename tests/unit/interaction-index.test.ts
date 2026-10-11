import type { BoundsMm } from '@gerber-studio/shared';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { interactionRoots } from '../../packages/geometry/src/interactions';

// Independent connected-component oracle uses all pairs and a graph traversal.
function graphRoots(bounds: readonly BoundsMm[], margin: number): number[] {
  const edges = bounds.map(() => [] as number[]);
  bounds.forEach((a, i) => {
    bounds.forEach((b, j) => {
      if (
        i !== j &&
        a.min.x <= b.max.x + margin &&
        a.max.x + margin >= b.min.x &&
        a.min.y <= b.max.y + margin &&
        a.max.y + margin >= b.min.y
      )
        edges[i]?.push(j);
    });
  });
  const result = bounds.map(() => -1);
  for (let seed = 0; seed < bounds.length; seed++) {
    if (result[seed] !== -1) continue;
    const queue = [seed];
    result[seed] = seed;
    for (const index of queue)
      for (const neighbour of edges[index] ?? []) {
        if (result[neighbour] !== -1) continue;
        result[neighbour] = seed;
        queue.push(neighbour);
      }
  }
  return result;
}
describe('conservative interaction bounds index', () => {
  it('matches independent all-pairs components for deterministic random and degenerate bounds', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(
            fc.integer({ min: -30, max: 30 }),
            fc.integer({ min: -30, max: 30 }),
            fc.integer({ min: 0, max: 12 }),
            fc.integer({ min: 0, max: 12 }),
          ),
          { maxLength: 100 },
        ),
        (rectangles) => {
          const bounds = rectangles.map(([x, y, width, height]) => ({
            min: { x, y },
            max: { x: x + width, y: y + height },
          }));
          expect(interactionRoots(bounds, 2e-6)).toEqual(graphRoots(bounds, 2e-6));
        },
      ),
      { seed: 20261012, numRuns: 300 },
    );
  });
  it('retains 2 nm margin contacts, inclusive edges and later bridges in original groups', () => {
    const bounds = [
      { min: { x: 0, y: 0 }, max: { x: 1, y: 1 } },
      { min: { x: 1.000002, y: 1 }, max: { x: 2, y: 2 } },
      { min: { x: 4, y: 0 }, max: { x: 5, y: 1 } },
      { min: { x: 1, y: 0 }, max: { x: 4, y: 1 } },
      { min: { x: 10, y: 0 }, max: { x: 11, y: 1 } },
    ];
    expect(interactionRoots(bounds, 2e-6)).toEqual([0, 0, 0, 0, 4]);
    expect(interactionRoots(bounds.slice(0, 2), 2e-6)).toEqual([0, 0]);
    expect(interactionRoots(bounds.slice(0, 2), 0)).toEqual([0, 1]);
  });
});
