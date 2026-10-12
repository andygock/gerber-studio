import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { sha256 } from './reference/verify.js';

export const browserCases = [
  'mixed-unit-picker',
  'repeat-import-errors',
  'rename-reorder-remove',
  'colour-opacity-visibility',
  'zoom-pan-fit',
  'measurement-invariance',
  'keyboard-focus',
  'worker-cancel',
  'hole-preview-export',
  'grouped-download',
  'desktop-minimum',
  'reduced-motion',
  'performance-profile',
] as const;
// Fingerprint application and package source plus build configuration so a reviewed receipt cannot silently
// outlive a production-code change; tests and generated artefacts are intentionally outside this evidence
// scope.
export function browserSourceFingerprint(root: string): string {
  const files: string[] = [];
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (['node_modules', 'dist', '.next'].includes(entry.name)) continue;
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.(ts|tsx|css|json)$/.test(entry.name) && entry.name !== 'next-env.d.ts')
        files.push(path);
    }
  };
  walk(resolve(root, 'apps'));
  walk(resolve(root, 'packages'));
  files.push(
    resolve(root, 'pnpm-lock.yaml'),
    resolve(root, 'tsconfig.base.json'),
    resolve(root, 'gerber.config.json'),
  );
  const hash = createHash('sha256');
  for (const file of files.sort())
    hash
      .update(`${relative(root, file).replaceAll('\\', '/')}\0`)
      .update(readFileSync(file, 'utf8').replaceAll('\r\n', '\n'));
  return hash.digest('hex');
}
export function verifyBrowserEvidence(root: string): string[] {
  const path = resolve(root, 'tests/e2e/browser-evidence.json');
  if (!existsSync(path))
    return ['In-app browser evidence is missing; run the authorised checks and record evidence.'];
  const evidence = JSON.parse(readFileSync(path, 'utf8')) as {
    browser: string;
    source_fingerprint: string;
    checks: { name: string; status: string }[];
    screenshots: { path: string; sha256: string }[];
    metrics: { draw_ms: number; worker_ms: number; stress_shapes: number };
  };
  const failures: string[] = [];
  if (evidence.browser !== 'Codex in-app browser')
    failures.push('Evidence must use the authorised in-app browser.');
  if (evidence.source_fingerprint !== browserSourceFingerprint(root))
    failures.push('Browser evidence is stale; recheck changed production sources.');
  for (const name of browserCases)
    if (!evidence.checks.some((c) => c.name === name && c.status === 'PASS'))
      failures.push(`Browser check missing/failed: ${name}`);
  if (evidence.screenshots.length < 2)
    failures.push('At least two reviewed desktop screenshots are required.');
  for (const screenshot of evidence.screenshots) {
    if (!/^tests\/e2e\/screenshots\/[a-z0-9-]+\.jpg$/.test(screenshot.path)) {
      failures.push('Unsafe screenshot path.');
      continue;
    }
    const file = resolve(root, screenshot.path);
    if (!existsSync(file) || sha256(readFileSync(file)) !== screenshot.sha256)
      failures.push(`Screenshot checksum mismatch: ${screenshot.path}`);
  }
  if (
    !Number.isFinite(evidence.metrics.draw_ms) ||
    !Number.isFinite(evidence.metrics.worker_ms) ||
    evidence.metrics.stress_shapes < 1000
  )
    failures.push('Missing renderer/Worker performance profile.');
  return failures;
}
if (process.argv[1]?.endsWith('check-browser-evidence.ts')) {
  if (process.argv.includes('--fingerprint')) console.log(browserSourceFingerprint(process.cwd()));
  else {
    const failures = verifyBrowserEvidence(process.cwd());
    if (failures.length) {
      console.error(failures.join('\n'));
      process.exitCode = 1;
    } else
      console.log(
        'PASS: authorised in-app interaction/visual evidence, production fingerprint, screenshot hashes and performance profile. No separate browser launched.',
      );
  }
}
