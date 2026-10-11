import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { browserSourceFingerprint } from './check-browser-evidence.js';

const evidence = JSON.parse(readFileSync('tests/e2e/inspection-browser-evidence.json', 'utf8')) as {
  browser: string;
  reviewer: string;
  source_fingerprint: string;
  checks: { name: string; status: string; evidence: string }[];
  screenshots: { path: string; sha256: string; width: number; height: number }[];
  measurements: {
    centre_mm: number;
    clearance_mm: number;
    cross_layer_mm: number;
    exact_points_mm: number;
  };
};
if (
  evidence.browser !== 'Codex in-app browser' ||
  !evidence.reviewer ||
  evidence.source_fingerprint !== browserSourceFingerprint(process.cwd())
)
  throw new Error('Inspection browser evidence missing or stale.');
for (const name of [
  'item-source-details',
  'overlap-cycle',
  'related-attributes',
  'snap-centre',
  'clearance-worker',
  'cross-layer',
  'exact-coordinate-entry',
  'pins-copy-lifecycle',
  'menu-keyboard-camera',
  'desktop-layout',
  'console',
]) {
  if (
    !evidence.checks.some(
      (check) => check.name === name && check.status === 'PASS' && check.evidence,
    )
  )
    throw new Error(`Missing inspection browser check: ${name}`);
}
// These dimensions come from approved F045 and F005/F006 plus the independent 3-4-5 triangle.
for (const [key, expected] of Object.entries({
  centre_mm: 4,
  clearance_mm: 2.8,
  cross_layer_mm: 0,
  exact_points_mm: 5,
})) {
  if (
    !Number.isFinite(evidence.measurements[key as keyof typeof evidence.measurements]) ||
    Math.abs(evidence.measurements[key as keyof typeof evidence.measurements] - expected) > 0.000001
  )
    throw new Error(`Inspection measurement receipt mismatch: ${key}`);
}
if (evidence.screenshots.length < 2) throw new Error('Missing reviewed inspection screenshots.');
for (const screenshot of evidence.screenshots) {
  if (!/^tests\/e2e\/screenshots\/inspection-[a-z-]+\.jpg$/.test(screenshot.path))
    throw new Error('Unsafe inspection screenshot path.');
  const bytes = readFileSync(screenshot.path),
    meta = await sharp(bytes).metadata();
  if (
    createHash('sha256').update(bytes).digest('hex') !== screenshot.sha256 ||
    meta.width !== screenshot.width ||
    meta.height !== screenshot.height ||
    meta.width !== 1200 ||
    meta.height !== 640
  )
    throw new Error(`Inspection screenshot mismatch: ${screenshot.path}`);
}
console.log(
  'PASS fresh in-app inspection receipt, source fingerprint, reviewed screenshots and independent measurement dimensions. Earlier browser receipts remain historical.',
);
