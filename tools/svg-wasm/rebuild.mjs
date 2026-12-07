import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const workspace = fileURLToPath(new URL('../..', import.meta.url));
for (const [command, expected] of [
  ['rustc', 'rustc 1.99.0'],
  ['wasm-pack', 'wasm-pack 0.15.0'],
]) {
  const version = spawnSync(command, ['--version'], { cwd: workspace, encoding: 'utf8' });
  if (version.error) throw version.error;
  if (version.status !== 0 || version.stdout.trim().split(/\s+/, 2).join(' ') !== expected)
    throw new Error(`SVG WebAssembly requires ${expected}.`);
}
const result = spawnSync(
  'wasm-pack',
  [
    'build',
    'tools/svg-wasm',
    '--target',
    'web',
    '--out-dir',
    '../../apps/web/artwork/generated-svg-wasm',
    '--release',
    '--no-pack',
    '--no-opt',
    '--locked',
  ],
  { cwd: workspace, stdio: 'inherit' },
);
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
// wasm-pack creates an ignore-all rule even with --no-pack. This workspace tracks its output.
rmSync(new URL('../../apps/web/artwork/generated-svg-wasm/.gitignore', import.meta.url), {
  force: true,
});
