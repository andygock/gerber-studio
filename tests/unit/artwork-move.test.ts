import { readFileSync } from 'node:fs';
import { selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, test } from 'vitest';
import { moveArtwork } from '../../apps/web/artwork/move';

// Approved F004's independent area/topology and translated bounds are specified before implementation.
test('physical movement retains holes, rejects stale selection and validates offsets', () => {
  const source = interpretGerber(
    readFileSync('tests/fixtures/gerber/f004-clear-hole.gbr', 'utf8'),
  ).geometry;
  if (!source) throw new Error('Fixture unavailable');
  const ids = selectionItems(source).map((item) => item.id);
  const moved = moveArtwork(source, ids, { x: 3, y: -2 });
  expect(moved.boundsMm).toEqual({ min: { x: 4, y: -1 }, max: { x: 12, y: 7 } });
  expect(moved.areaMm2).toBe(48);
  expect(moved.holes).toBe(1);
  expect(source.boundsMm?.min).toEqual({ x: 1, y: 1 });
  expect(() => moveArtwork(source, ['stale'], { x: 1, y: 1 })).toThrow();
  expect(() => moveArtwork(source, ids, { x: NaN, y: 0 })).toThrow();
});
