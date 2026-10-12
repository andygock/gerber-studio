import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { performance } from 'node:perf_hooks';
import { selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { gerberOptions } from '../apps/web/import/config';

const input = process.argv[2],
  output = process.argv[3];
if (!input || !output)
  throw new Error('Usage: profile-file <local Gerber path> <local report path> [--geometry]');
const source = readFileSync(input, 'utf8');
mkdirSync(dirname(output), { recursive: true });
let stage = 'Starting',
  changed = performance.now(),
  lastPrinted = changed;
const started = changed,
  durations: Record<string, number> = {};
const result = interpretGerber(source, gerberOptions, (progress) => {
  const now = performance.now();
  const next = progress.stage.replace(/^Geometry group \d+\/\d+ · /, '');
  const transitioned = next !== stage;
  if (transitioned) {
    durations[stage] = (durations[stage] ?? 0) + now - changed;
    stage = next;
    changed = now;
  }
  if (transitioned || now - lastPrinted >= 1000) {
    console.log(
      `${Math.round((now - started) / 1000)} s · ${progress.stage} ${progress.completed}/${progress.total}`,
    );
    lastPrinted = now;
  }
});
const interpreted = performance.now();
durations[stage] = (durations[stage] ?? 0) + interpreted - changed;
const counts = <T extends { readonly kind: string }>(values: readonly T[]) =>
  values.reduce<Record<string, number>>((summary, value) => {
    summary[value.kind] = (summary[value.kind] ?? 0) + 1;
    return summary;
  }, {});
const itemStart = performance.now();
const items = result.geometry ? selectionItems(result.geometry) : [];
const report = {
  sourceSha256: createHash('sha256').update(source).digest('hex'),
  sourceLength: source.length,
  interpretationMs: interpreted - started,
  itemPreparationMs: performance.now() - itemStart,
  stagesMs: durations,
  commands: counts(result.parseResult.commands),
  diagnostics: result.diagnostics.reduce<Record<string, number>>((summary, { code, severity }) => {
    const key = `${severity}:${code}`;
    summary[key] = (summary[key] ?? 0) + 1;
    return summary;
  }, {}),
  shapes: counts(result.geometry?.shapes ?? []),
  contours: counts(result.geometry?.contours ?? []),
  operations: result.geometry?.sourceOperations?.length,
  items: items.length,
};
writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
// Optional local-only snapshots permit before/after comparison without committing source artwork.
if (result.geometry && process.argv[4] === '--geometry')
  writeFileSync(`${output}.geometry.json`, `${JSON.stringify(result.geometry)}\n`);
console.log(JSON.stringify(report, null, 2));
if (!result.geometry) process.exitCode = 1;
