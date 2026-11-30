import { resolveShapes, transformPoint } from '@gerber-studio/geometry';
import { expect, it } from 'vitest';
import { findLibraryMatches, relativeLibraryMatches } from '../../apps/web/library/matching';

// Reference positions and areas are elementary circle mathematics; the existing matcher establishes
// complete boundary equivalence, while these checks protect the external-template coordinate adapter.
it('matches an external saved source without exposing synthetic IDs and maps relative placement correctly', () => {
  const source = resolveShapes([{ kind: 'circle', centre: { x: 5, y: 4 }, radius: 1 }]);
  const target = resolveShapes(
    [20, 30].map((x) => ({ kind: 'circle' as const, centre: { x, y: 10 }, radius: 1 })),
  );
  const result = findLibraryMatches(source, target, 0.005);
  expect(result.status).toBe('complete');
  expect(result.matches).toHaveLength(2);
  expect(result.matches.flatMap((m) => m.itemIds).every((id) => id.startsWith('item-'))).toBe(true);
  const first = result.matches[0];
  if (!first) throw new Error('Missing actual occurrence');
  const anchor = transformPoint({ x: 5, y: 4 }, first.transform),
    relative = relativeLibraryMatches(result);
  const centres = relative.matches
    .map((m) => transformPoint(anchor, m.transform).x)
    .sort((a, b) => a - b);
  expect(centres[0]).toBeCloseTo(20, 10);
  expect(centres[1]).toBeCloseTo(30, 10);
});
