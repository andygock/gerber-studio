import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname } from 'node:path';
import { performance } from 'node:perf_hooks';
import { selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';

const output = process.argv[2] ?? 'artifacts/import-performance/profile.json';
const prefix = '%FSLAX36Y36*%%MOMM*%';
const coordinate = (n: number) => Math.round(n * 1_000_000);
const sparse = `${prefix}%ADD10R,1X1*%D10*${Array.from({ length: 10_000 }, (_, i) => `X${coordinate((i % 100) * 2)}Y${coordinate(Math.floor(i / 100) * 2)}D03*`).join('')}M02*`;
// Independent analytical workload: 80 × 30 mm plane minus 600 disjoint radius-0.3 mm holes.
const plane = `${prefix}%ADD10R,80X30*%%ADD11C,0.6*%D10*X40000000Y15000000D03*%LPC*%D11*${Array.from({ length: 600 }, (_, i) => `X${coordinate((i % 40) * 2 + 1)}Y${coordinate(Math.floor(i / 40) * 2 + 1)}D03*`).join('')}M02*`;
const regions = `${prefix}%ADD10R,80X30*%D10*X40000000Y15000000D03*%LPC*%${Array.from(
  { length: 600 },
  (_, i) => {
    const x = (i % 40) * 2 + 1,
      y = Math.floor(i / 40) * 2 + 1;
    return `G36*${[
      [x - 0.3, y - 0.3],
      [x + 0.3, y - 0.3],
      [x + 0.3, y + 0.3],
      [x - 0.3, y + 0.3],
      [x - 0.3, y - 0.3],
    ]
      .map(
        ([a = 0, b = 0], index) =>
          `X${coordinate(a)}Y${coordinate(b)}D${index === 0 ? '02' : '01'}*`,
      )
      .join('')}G37*`;
  },
).join('')}M02*`;
const cases = [
  { name: 'approved-grid', source: readFileSync('tests/fixtures/m08/f042.gbr', 'utf8') },
  { name: 'approved-annuli', source: readFileSync('tests/fixtures/m08/f044.gbr', 'utf8') },
  { name: 'sparse-10000-squares', source: sparse },
  { name: 'plane-600-holes', source: plane },
  { name: 'plane-600-rectangular-regions', source: regions },
];
const results = [];
for (const { name, source } of cases) {
  const samples = [];
  for (let run = 0; run < 3; run++) {
    const durations: Record<string, number> = {};
    let stage = 'Starting',
      changed = performance.now();
    const start = changed;
    const result = interpretGerber(source, {}, (progress) => {
      const next = progress.stage.replace(/^Geometry group \d+\/\d+ · /, '');
      if (next === stage) return;
      const now = performance.now();
      durations[stage] = (durations[stage] ?? 0) + now - changed;
      stage = next;
      changed = now;
    });
    const end = performance.now();
    durations[stage] = (durations[stage] ?? 0) + end - changed;
    if (!result.geometry) throw new Error(`${name}: ${JSON.stringify(result.diagnostics)}`);
    if (name === 'sparse-10000-squares' && result.geometry.areaMm2 !== 10_000)
      throw new Error('Sparse workload must contain 10000 square millimetres.');
    if (
      name === 'plane-600-holes' &&
      (result.geometry.holes !== 600 ||
        Math.abs(result.geometry.areaMm2 - (2400 - 600 * Math.PI * 0.3 ** 2)) > 1e-7)
    )
      throw new Error('Plane workload differs from independently calculated hole count/area.');
    if (
      name === 'plane-600-rectangular-regions' &&
      (result.geometry.holes !== 600 ||
        Math.abs(result.geometry.areaMm2 - (2400 - 600 * 0.6 ** 2)) > 1e-7)
    )
      throw new Error('Region workload differs from independently calculated hole count/area.');
    const itemsStart = performance.now();
    const items = selectionItems(result.geometry);
    samples.push({
      elapsedMs: end - start,
      stagesMs: durations,
      itemPreparationMs: performance.now() - itemsStart,
      items: items.length,
    });
  }
  const medianMs = samples.map((sample) => sample.elapsedMs).sort((a, b) => a - b)[1];
  console.log(`${name}: median ${medianMs?.toFixed(2)} ms`);
  results.push({ name, sourceLength: source.length, medianMs, samples });
}
mkdirSync(dirname(output), { recursive: true });
writeFileSync(
  output,
  `${JSON.stringify({ node: process.version, cpu: cpus()[0]?.model, runs: 3, scope: 'Local Node interpretation including geometry/provenance; excludes browser transfer, rendering and disk reads. Stage times include final assembly in the last stage. Synthetic workloads are analytical regressions, not approved fixtures.', results }, null, 2)}\n`,
);
