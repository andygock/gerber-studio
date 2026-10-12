import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { browserSourceFingerprint } from './check-browser-evidence.js';
import { pythonExecutable } from './python.js';

// This gate validates native observations and downloaded bytes; it neither launches a browser nor creates reference truth.
const evidence = JSON.parse(readFileSync('tests/e2e/pdf-browser-evidence.json', 'utf8')) as {
  browser: string;
  reviewer: string;
  source_fingerprint: string;
  viewport: { width: number; height: number };
  checks: { name: string; status: string; evidence: string }[];
  downloads: { path: string; sha256: string }[];
  screenshots: { path: string; sha256: string; width: number; height: number }[];
};
if (
  evidence.browser !== 'Codex in-app browser' ||
  !evidence.reviewer ||
  evidence.source_fingerprint !== browserSourceFingerprint(process.cwd())
)
  throw new Error('PDF browser evidence is missing or stale.');
if (evidence.viewport.width !== 1200 || evidence.viewport.height !== 640)
  throw new Error('Minimum desktop PDF workspace was not verified.');
for (const name of [
  'aligned-import',
  'main-pdf',
  'hidden-layer-pdf',
  'page-fit',
  'individual-grouped-zip',
  'outline-copy',
  'validation-error',
  'desktop-settings',
  'console',
]) {
  if (
    !evidence.checks.some(
      (check) => check.name === name && check.status === 'PASS' && check.evidence,
    )
  )
    throw new Error(`Missing native PDF check: ${name}`);
}
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
if (evidence.downloads.length !== 7 || evidence.screenshots.length < 1)
  throw new Error('Incomplete PDF download/screenshot evidence.');
for (const file of evidence.downloads) {
  if (
    !/^tests\/e2e\/pdf-downloads\/[a-z-]+\.(pdf|zip)$/.test(file.path) ||
    hash(readFileSync(file.path)) !== file.sha256
  )
    throw new Error('Native PDF download hash/path mismatch.');
}
for (const file of evidence.screenshots) {
  if (!/^tests\/e2e\/screenshots\/pdf-[a-z-]+\.jpg$/.test(file.path))
    throw new Error('Unsafe PDF screenshot path.');
  const bytes = readFileSync(file.path),
    metadata = await sharp(bytes).metadata();
  if (
    hash(bytes) !== file.sha256 ||
    metadata.width !== file.width ||
    metadata.height !== file.height ||
    file.width !== 1200 ||
    file.height !== 640
  )
    throw new Error('PDF screenshot dimensions/hash mismatch.');
}
execFileSync(pythonExecutable(process.cwd()), ['scripts/reference/verify-pdf-native.py'], {
  stdio: 'inherit',
  windowsHide: true,
});
console.log(
  'PASS: fresh native PDF receipt, desktop settings, actual Workers/downloads and independent binary readback.',
);
