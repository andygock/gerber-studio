import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';

const root = process.cwd();
// Packing and installing into an isolated offline consumer catches accidental workspace-only dependencies
// while avoiding network resolution and package-registry changes.
const temporary = mkdtempSync(resolve(tmpdir(), 'gerber-consumer-'));
const pnpm = (args: string[], cwd: string) => {
  if (process.platform === 'win32')
    execFileSync('cmd.exe', ['/d', '/s', '/c', 'pnpm', ...args], {
      cwd,
      stdio: 'inherit',
      windowsHide: true,
    });
  else execFileSync('pnpm', args, { cwd, stdio: 'inherit' });
};
pnpm(['--filter', '@gerber-studio/gerber-parser', 'build'], root);
pnpm(['pack', '--pack-destination', temporary], resolve(root, 'packages/gerber-parser'));
const tarball = readdirSync(temporary).find((file) => file.endsWith('.tgz'));
if (!tarball) throw new Error('No package tarball.');
const consumer = resolve(temporary, 'consumer');
mkdirSync(consumer);
writeFileSync(
  resolve(consumer, 'package.json'),
  JSON.stringify({
    private: true,
    type: 'module',
    dependencies: { '@gerber-studio/gerber-parser': `file:../${tarball}` },
  }),
);
writeFileSync(resolve(consumer, 'pnpm-workspace.yaml'), 'minimumReleaseAge: 10080\n');
pnpm(['install', '--offline'], consumer);
const example = readFileSync(resolve(root, 'examples/parser-consumer/index.ts'), 'utf8');
writeFileSync(resolve(consumer, 'index.ts'), example);
execFileSync(
  process.execPath,
  [
    resolve(root, 'node_modules/typescript/bin/tsc'),
    '--strict',
    '--target',
    'ES2022',
    '--module',
    'NodeNext',
    '--moduleResolution',
    'NodeNext',
    'index.ts',
  ],
  { cwd: consumer, stdio: 'inherit', windowsHide: true },
);
execFileSync(process.execPath, ['index.js'], {
  cwd: consumer,
  stdio: 'inherit',
  windowsHide: true,
});
const output = await build({
  entryPoints: [resolve(consumer, 'index.ts')],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  write: false,
  metafile: true,
});
if (
  !output.outputFiles?.length ||
  Object.keys(output.metafile?.inputs ?? {}).some((path) =>
    /(?:geometry|interpreter|exporter|next|react)/.test(path),
  )
)
  throw new Error('Invalid browser dependency graph.');
runInNewContext(
  output.outputFiles[0]?.text ?? '',
  { console: { log: (message: string) => console.log(message) }, Uint8Array },
  { timeout: 1000 },
);
console.log(
  'PASS: packed offline installation, Node ESM, strict declarations and isolated browser bundle execution; no converter dependencies.',
);
