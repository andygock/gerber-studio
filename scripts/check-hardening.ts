import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import sharp from 'sharp';
import { pythonExecutable } from './python';

const directory = 'artifacts/hardening';
mkdirSync(directory, { recursive: true });
const timings: Record<string, number[]> = {};
for (const n of [42, 43, 44]) {
  const stem = `f0${n}`,
    source = readFileSync(`tests/fixtures/m08/${stem}.gbr`, 'utf8');
  const times: number[] = [];
  const before = process.memoryUsage().heapUsed;
  for (let repeat = 0; repeat < 5; repeat++) {
    const start = performance.now();
    const result = interpretGerber(source);
    times.push(performance.now() - start);
    if (!result.geometry) throw new Error(`Failed ${stem}`);
    if (repeat === 0) {
      const geometry = result.geometry;
      const svg = exportSvg(geometry);
      writeFileSync(`${directory}/${stem}.svg`, svg);
      for (const mode of ['outlines', 'filled'] as const)
        for (const units of ['mm', 'in'] as const)
          writeFileSync(
            `${directory}/${stem}-${mode}-${units}.dxf`,
            exportDxf(geometry, { mode, units }),
          );
      const raster = async (data: Buffer) =>
        sharp(data, { density: 254 }).ensureAlpha().raw().toBuffer();
      const actual = await raster(Buffer.from(svg)),
        expected = await raster(readFileSync(`tests/fixtures/m08/${stem}-analytical.svg`));
      if (actual.length !== expected.length) throw new Error('Physical SVG dimensions differ');
      let delta = 0;
      for (let i = 3; i < actual.length; i += 4)
        delta += Math.abs((actual[i] ?? 0) - (expected[i] ?? 0));
      if (delta / ((actual.length / 4) * 255) > 0.002) throw new Error(`${stem} raster mismatch`);
    }
  }
  timings[stem] = times;
  // Five local runs use the median to reduce single-run noise; the 5 s threshold is a workstation regression
  // budget, not a portable browser or CI performance guarantee.
  const median = [...times].sort((a, b) => a - b)[2] ?? Infinity;
  if (median > 5000) throw new Error(`${stem} exceeds 5 s local stress budget`);
  console.log(
    `${stem}: median ${median.toFixed(2)} ms; observed heap delta ${process.memoryUsage().heapUsed - before} bytes (includes GC/export/raster; not peak)`,
  );
}
execFileSync(
  pythonExecutable(process.cwd()),
  ['-X', 'utf8', 'scripts/validate-hardening.py', directory],
  { stdio: 'inherit', windowsHide: true },
);
writeFileSync(
  `${directory}/benchmark.json`,
  JSON.stringify(
    {
      node: process.version,
      cpu: cpus()[0]?.model,
      logical_cpus: cpus().length,
      memory_bytes: totalmem(),
      timings_ms: timings,
      budget_ms: 5000,
      baseline_worker_ms: 30319.9,
      scope:
        'Local Node timing budget after profiling; browser/CI hardware differs. No peak memory claim.',
    },
    null,
    2,
  ),
);
