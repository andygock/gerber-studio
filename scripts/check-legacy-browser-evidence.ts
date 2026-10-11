import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { browserSourceFingerprint } from './check-browser-evidence.js';

const evidence = JSON.parse(readFileSync('tests/e2e/legacy-browser-evidence.json', 'utf8')) as {
  browser: string;
  source_fingerprint: string;
  reviewer: string;
  checks: { name: string; status: string }[];
  screenshots: { path: string; sha256: string }[];
  camera: { scale: number; centre: number[]; canvas: number[] };
  configuration_contexts: {
    strict: { allowMacroVariableReassignment: boolean };
    allowed: { allowMacroVariableReassignment: boolean };
  };
};
if (
  evidence.browser !== 'Codex in-app browser' ||
  !evidence.reviewer ||
  evidence.source_fingerprint !== browserSourceFingerprint(process.cwd())
)
  throw new Error('Legacy browser evidence is missing or stale.');
for (const name of [
  'original-private-file',
  'default-context-errors',
  'strict-reassignment',
  'configured-legacy-contexts',
  'moire-ellipse-preview',
  'aligned-controls-export',
  'cancel-performance',
  'defaults-restored',
  'unknown-control-rejection',
  'omitted-axis-identity',
])
  if (!evidence.checks.some((c) => c.name === name && c.status === 'PASS'))
    throw new Error(`Missing legacy browser check: ${name}`);
if (
  evidence.configuration_contexts.strict.allowMacroVariableReassignment !== false ||
  evidence.configuration_contexts.allowed.allowMacroVariableReassignment !== true
)
  throw new Error('Missing actual configuration variants.');
for (const entry of evidence.screenshots) {
  if (!/^tests\/e2e\/screenshots\/legacy-[a-z-]+\.jpg$/.test(entry.path))
    throw new Error('Invalid legacy screenshot path.');
  const hash = createHash('sha256').update(readFileSync(entry.path)).digest('hex');
  if (hash !== entry.sha256) throw new Error(`Legacy screenshot checksum mismatch: ${entry.path}`);
}
const screenshot = 'tests/e2e/screenshots/legacy-negative.jpg';
if (!evidence.screenshots.some((s) => s.path === screenshot))
  throw new Error('Missing negative-image screenshot.');
const { data, info } = await sharp(screenshot)
  .removeAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
if (info.width !== 1200 || info.height !== 640) throw new Error('Invalid legacy desktop viewport.');
const { scale, centre, canvas } = evidence.camera;
const [left = 0, top = 0, width = 0, height = 0] = canvas,
  [cx = 0, cy = 0] = centre;
// Material comes from approved L023: framed complement with the inner disc restored.
for (const [point, expected] of [
  [
    [0, 0],
    [138, 182, 237],
  ],
  [
    [1.5, 0],
    [12, 20, 23],
  ],
  [
    [4, 0],
    [138, 182, 237],
  ],
  [
    [6, 0],
    [12, 20, 23],
  ],
] as const) {
  const x = Math.round(left + width / 2 + (point[0] - cx) * scale),
    y = Math.round(top + height / 2 - (point[1] - cy) * scale);
  if (x < 0 || x >= info.width || y < 0 || y >= info.height)
    throw new Error('Invalid recorded physical sample.');
  const offset = (y * info.width + x) * info.channels,
    actual = [...data.subarray(offset, offset + 3)];
  if (actual.some((v, i) => Math.abs(v - (expected[i] ?? 0)) > 12))
    throw new Error(`Negative-image Canvas mismatch at ${point}: ${actual}`);
}
console.log(
  'PASS recorded real Worker/configuration checks, source/image hashes and independently specified negative Canvas samples.',
);
