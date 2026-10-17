import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  type Contour,
  findPatternMatches,
  type GeometryDocument,
  selectionItems,
} from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';

// Run after building packages. Timings exclude import/selection extraction and
// use medians after warm-up; fingerprints detect behavioural drift, not truth.
const samples = 9;
const circles = (count: number, columns: number): GeometryDocument => ({
  contours: Array.from(
    { length: count },
    (_, i): Contour => ({
      kind: 'circle',
      depth: 0,
      radius: 0.3,
      centre: { x: (i % columns) * 2, y: Math.floor(i / columns) * 2 },
    }),
  ),
  shapes: [],
  boundsMm: null,
  areaMm2: 0,
  components: 0,
  holes: 0,
  approximated: false,
  toleranceMm: 0.005,
});
const curved = interpretGerber(readFileSync('tests/fixtures/selection/f046.gbr', 'utf8')).geometry;
if (!curved) throw new Error('Reference import failed.');
const cases = [
  // Horizontal/vertical unit neighbours, excluding the selected pair itself:
  // 20 × 49 + 19 × 50 - 1 = 1929; a 10000-item row has 9999 - 1 = 9998.
  {
    name: '1000-grid-pair',
    geometry: circles(1000, 50),
    selected: ['item-0', 'item-1'],
    expected: 1929,
  },
  {
    name: '10000-row-pair',
    geometry: circles(10000, 10000),
    selected: ['item-0', 'item-1'],
    expected: 9998,
  },
  { name: 'F046-single', geometry: curved, selected: ['item-0'], expected: 1 },
];
for (const entry of cases) {
  const items = selectionItems(entry.geometry);
  const run = () => findPatternMatches(items, entry.selected, { toleranceMm: 0.005 });
  // Exercise hot verification paths before collecting short-run measurements.
  for (let i = 0; i < 3; i++) run();
  const timings: number[] = [];
  let result = run();
  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    result = run();
    timings.push(performance.now() - start);
  }
  timings.sort((a, b) => a - b);
  assert.equal(result.status, 'complete');
  assert.equal(result.uncertain, 0);
  assert.equal(result.matches.length, entry.expected);
  console.log(
    JSON.stringify({
      name: entry.name,
      medianMs: timings[Math.floor(samples / 2)],
      status: result.status,
      matches: result.matches.length,
      uncertain: result.uncertain,
      hypotheses: result.hypotheses,
      fingerprint: createHash('sha256').update(JSON.stringify(result)).digest('hex'),
    }),
  );
}
