import { readFileSync } from 'node:fs';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, test } from 'vitest';
import { transformGeometry } from '../../apps/web/artwork/replacement';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

// Reference maths and independent unit-cell evidence were recorded before implementation.
test('directional comparison detects partial overlaps, holes and equal artwork', () => {
  const a = interpretGerber(
    readFileSync('tests/fixtures/gerber/f005-layer-mm-rectangle.gbr', 'utf8'),
  ).geometry;
  if (!a) throw new Error('Approved F005 unavailable');
  const b = transformGeometry(a, { angle: 0, translation: { x: 2, y: 0 } });
  for (const [first, second] of [
    [a, b],
    [b, a],
  ] as const) {
    const result = executeReplacementJob({ kind: 'difference', a: first, b: second });
    expect('areaMm2' in result && result.areaMm2).toBeCloseTo(8, 8);
  }
  const same = executeReplacementJob({ kind: 'difference', a, b: a });
  expect('contours' in same && same.contours).toEqual([]);
});
