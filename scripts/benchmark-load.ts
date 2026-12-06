import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { availableParallelism, cpus, release } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Worker } from 'node:worker_threads';
import { build } from 'esbuild';
import { expandArchives } from '../apps/web/import/archive';
import { emptyBoard, importConcurrency, importFiles, withLayers } from '../apps/web/import/board';
import { maxImportWorkers } from '../apps/web/import/config';
import { processInWorker, type WorkerTransport } from '../apps/web/import/worker';
import type { WorkerResponse } from '../apps/web/workers/protocol';

// Four different layer types keep the default run short and exercise all four worker slots.
const quickSamples = ['lyr3.art', 'sms.art', 'sps.art', 'tslk.art'];

interface Scenario {
  name: string;
  batches: readonly (readonly File[])[];
  concurrency: number;
}

interface FileTiming {
  name: string;
  preparationMs: number;
  workerStartupMs: number;
  workerMs: number;
  deliveryMs: number;
}

function workerTransport(code: string, timing: FileTiming): WorkerTransport {
  const started = performance.now();
  const worker = new Worker(code, { eval: true, execArgv: [] });
  const transport: WorkerTransport = {
    onmessage: null,
    onerror: null,
    postMessage: (message) => worker.postMessage(message),
    terminate: () => void worker.terminate(),
  };
  worker.on('message', (data: WorkerResponse) => {
    if (data.kind === 'ready') timing.workerStartupMs = performance.now() - started;
    if (data.kind === 'result')
      timing.deliveryMs = Math.max(0, performance.timeOrigin + performance.now() - data.finishedAt);
    transport.onmessage?.(new MessageEvent('message', { data }));
  });
  worker.on('messageerror', () => transport.onmessageerror?.(new MessageEvent('messageerror')));
  worker.on('error', (error) =>
    transport.onerror?.({
      message: error instanceof Error ? error.message : String(error),
    } as ErrorEvent),
  );
  worker.on('exit', (code) =>
    transport.onerror?.({ message: `Gerber worker exited with code ${code}.` } as ErrorEvent),
  );
  return transport;
}

async function measure(scenario: Scenario, workerCode: string) {
  let board = emptyBoard;
  const batches: { publishedMs: number; files: FileTiming[] }[] = [];
  const started = performance.now();
  for (const batch of scenario.batches) {
    const files = await expandArchives(batch);
    const preparing: number[] = [];
    const timings: FileTiming[] = [];
    const layers = await importFiles(files, randomUUID, board.layers.length, {
      concurrency: scenario.concurrency,
      onProgress: (_completed, _total, _name, index) => {
        preparing[index] = performance.now();
      },
      process: async (source, file, index) => {
        const timing = {
          name: file.name,
          preparationMs: performance.now() - (preparing[index] ?? started),
          workerStartupMs: 0,
          workerMs: 0,
          deliveryMs: 0,
        };
        timings[index] = timing;
        const result = await processInWorker(
          source,
          new AbortController().signal,
          () => {},
          () => workerTransport(workerCode, timing),
        );
        timing.workerMs = result.processingMs;
        return result;
      },
    });
    board = withLayers([...board.layers, ...layers]);
    const publishedMs = performance.now() - started;
    batches.push({ publishedMs, files: timings });
    if (layers.length !== batch.length)
      throw new Error(`Expected ${batch.length} imported layers but received ${layers.length}.`);
    for (const [index, file] of batch.entries()) {
      const layer = layers[index];
      if (layer?.sourceName !== file.name || layer.state !== 'ready' || !layer.geometry) {
        const diagnostic = layer?.diagnostics.find(({ severity }) => severity === 'error');
        throw new Error(
          `${file.name} failed to load${diagnostic ? ` (${diagnostic.code}: ${diagnostic.message})` : ''}.`,
        );
      }
    }
  }
  return {
    firstPublicationMs: batches[0]?.publishedMs ?? 0,
    totalMs: batches.at(-1)?.publishedMs ?? 0,
    batches,
    layers: board.layers.map((layer) => ({
      name: layer.sourceName,
      boundsMm: layer.boundsMm,
      contours: layer.geometry?.contours.length,
      diagnostics: layer.diagnostics.map(({ severity, code }) => ({ severity, code })),
    })),
  };
}

function stats(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted.at(-1);
  const lowMiddle = sorted[Math.floor((sorted.length - 1) / 2)];
  const highMiddle = sorted[Math.floor(sorted.length / 2)];
  if (min === undefined || max === undefined || lowMiddle === undefined || highMiddle === undefined)
    throw new Error('Expected measured runs to summarise.');
  return { min, median: (lowMiddle + highMiddle) / 2, max };
}

function count(flag: string, value: string, minimum: number) {
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(parsed) || parsed < minimum)
    throw new Error(`--${flag} must be an integer of at least ${minimum}.`);
  return parsed;
}

async function main() {
  const { values } = parseArgs({
    options: {
      runs: { type: 'string', default: '1' },
      warmups: { type: 'string', default: '0' },
      full: { type: 'boolean' },
      case: { type: 'string', multiple: true },
      report: { type: 'string' },
    },
  });
  const runs = count('runs', values.runs, 1);
  const warmups = count('warmups', values.warmups, 0);
  const logicalProcessors = availableParallelism();
  const defaultConcurrency = importConcurrency(logicalProcessors);
  const directory = new URL('../samples/', import.meta.url);
  const profile = values.full ? 'full' : 'quick';
  const names = values.full
    ? (await readdir(directory, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.art'))
        .map((entry) => entry.name)
        .sort()
    : quickSamples;
  const samples = await Promise.all(
    names.map(async (name) => {
      const bytes = await readFile(new URL(encodeURIComponent(name), directory));
      return {
        file: new File([bytes], name),
        sha256: createHash('sha256').update(bytes).digest('hex'),
      };
    }),
  );
  const files = samples.map(({ file }) => file);
  const singleName = values.full ? 'lyr1.art' : 'lyr3.art';
  const single = files.find(({ name }) => name === singleName);
  if (!single || files.length < 2)
    throw new Error(`Expected ${singleName} and other samples/*.art files.`);
  const batchConcurrencies = new Set([1, 2, 4, Math.min(defaultConcurrency, files.length)]);
  if (values.full) batchConcurrencies.add(maxImportWorkers);
  const available: Scenario[] = [
    { name: 'single', batches: [[single]], concurrency: 1 },
    { name: 'sequential', batches: files.map((file) => [file]), concurrency: 1 },
    ...[...batchConcurrencies].map((concurrency) => ({
      name: `batch-${concurrency}`,
      batches: [files],
      concurrency,
    })),
  ];
  const selected = new Set(values.case ?? available.map(({ name }) => name));
  const scenarios = available.filter(({ name }) => selected.delete(name));
  if (selected.size)
    throw new Error(
      `Unknown case ${[...selected].join(', ')}. Choose ${available.map(({ name }) => name).join(', ')}.`,
    );

  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('./benchmark-gerber-worker.ts', import.meta.url))],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
  });
  const workerCode = outputFiles[0]?.text;
  if (!workerCode) throw new Error('Could not bundle the Gerber worker.');

  console.log(
    `${profile} benchmark with ${files.length} sample files. Runs per case: ${runs} measured, ${warmups} warm-up. App default: ${defaultConcurrency} worker(s).`,
  );
  const results = scenarios.map(({ name, concurrency }) => ({
    name,
    concurrency,
    runs: [] as Omit<Awaited<ReturnType<typeof measure>>, 'layers'>[],
  }));
  const layerResults = new Map<string, Awaited<ReturnType<typeof measure>>['layers'][number]>();
  for (let round = 0; round < warmups + runs; round++) {
    // Rotate the starting scenario so a case does not always run first on the machine.
    for (let offset = 0; offset < scenarios.length; offset++) {
      const index = (round + offset) % scenarios.length;
      const scenario = scenarios[index];
      const result = results[index];
      if (!scenario || !result) throw new Error('Missing benchmark scenario.');
      const { layers, ...trial } = await measure(scenario, workerCode);
      for (const layer of layers) {
        const previous = layerResults.get(layer.name);
        if (previous && JSON.stringify(previous) !== JSON.stringify(layer))
          throw new Error(`${layer.name} produced different load results in ${scenario.name}.`);
        layerResults.set(layer.name, layer);
      }
      if (round >= warmups) result.runs.push(trial);
      console.log(
        `${scenario.name} ${round < warmups ? 'warm-up' : 'run'} ${round < warmups ? round + 1 : round - warmups + 1}: ${trial.totalMs.toFixed(1)} ms`,
      );
    }
  }

  const summary = results.map(({ name, runs }) => ({
    name,
    firstPublicationMs: stats(runs.map((run) => run.firstPublicationMs)),
    totalMs: stats(runs.map((run) => run.totalMs)),
  }));
  console.table(
    summary.map(({ name, firstPublicationMs, totalMs }) => ({
      case: name,
      'first publication median (ms)': firstPublicationMs.median.toFixed(1),
      'total median (ms)': totalMs.median.toFixed(1),
      'total range (ms)': `${totalMs.min.toFixed(1)}–${totalMs.max.toFixed(1)}`,
    })),
  );
  if (values.report) {
    const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();
    await writeFile(
      values.report,
      `${JSON.stringify(
        {
          revision: git('rev-parse', 'HEAD'),
          workingTreeDirty: Boolean(git('status', '--porcelain')),
          environment: {
            node: process.version,
            platform: process.platform,
            arch: process.arch,
            release: release(),
            cpu: cpus()[0]?.model,
            logicalProcessors,
          },
          runs,
          warmups,
          profile,
          defaultConcurrency,
          samples: samples.map(({ file, sha256 }) => ({
            name: file.name,
            bytes: file.size,
            sha256,
          })),
          layers: [...layerResults.values()],
          summary,
          results,
        },
        null,
        2,
      )}\n`,
    );
  }
}

await main();
