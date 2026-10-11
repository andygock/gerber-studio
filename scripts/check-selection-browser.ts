import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { browserSourceFingerprint } from './check-browser-evidence.js';

const evidence = JSON.parse(readFileSync('tests/e2e/selection-browser-evidence.json', 'utf8')) as {
  browser: string;
  source_fingerprint: string;
  reviewer: string;
  checks: { name: string; status: string; evidence: string }[];
  screenshots: { path: string; sha256: string; width: number; height: number }[];
  focused_camera: { scale: number; centre: number[]; canvas: number[] };
};
if (
  evidence.browser !== 'Codex in-app browser' ||
  !evidence.reviewer ||
  evidence.source_fingerprint !== browserSourceFingerprint(process.cwd())
)
  throw new Error('Selection browser evidence missing or stale.');
for (const name of [
  'marquee-modifiers-holes',
  'arbitrary-rotation-worker',
  'geometry-bank-worker',
  'keyboard-selection',
  'result-focus',
  'layer-lifecycle',
  'cancel-active-worker',
  'tolerance-refinement-worker',
  'desktop-layout',
  'console',
]) {
  if (
    !evidence.checks.some(
      (check) => check.name === name && check.status === 'PASS' && check.evidence,
    )
  )
    throw new Error(`Selection browser check missing: ${name}`);
}
if (evidence.screenshots.length < 2) throw new Error('Missing reviewed selection screenshots.');
for (const screenshot of evidence.screenshots) {
  if (!/^tests\/e2e\/screenshots\/selection-[a-z-]+\.jpg$/.test(screenshot.path))
    throw new Error('Unsafe screenshot path.');
  const bytes = readFileSync(screenshot.path),
    meta = await sharp(bytes).metadata();
  if (
    createHash('sha256').update(bytes).digest('hex') !== screenshot.sha256 ||
    meta.width !== screenshot.width ||
    meta.height !== screenshot.height
  )
    throw new Error(`Selection screenshot mismatch: ${screenshot.path}`);
}
// F045's independently defined 37.5° occurrence has a ring at (67,5), radius .6/.25.
const { data, info } = await sharp('tests/e2e/screenshots/selection-focus.jpg')
  .removeAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const { scale, centre, canvas } = evidence.focused_camera;
// Sample inside the hole away from the focused coordinate crosshair.
for (const [x, y, material] of [
  [67.1, 5.1, false],
  [67.4, 5, true],
  [67.9, 5, false],
] as const) {
  const px = Math.round((canvas[0] ?? 0) + (canvas[2] ?? 0) / 2 + (x - (centre[0] ?? 0)) * scale),
    py = Math.round((canvas[1] ?? 0) + (canvas[3] ?? 0) / 2 - (y - (centre[1] ?? 0)) * scale);
  if (px < 0 || py < 0 || px >= info.width || py >= info.height)
    throw new Error('Independent ring sample outside screenshot.');
  const offset = (py * info.width + px) * info.channels;
  const expected = material ? [103, 232, 249] : [12, 20, 23];
  // Lossy JPEG colour shifts must still clearly separate cyan material from empty holes.
  if (expected.some((value, channel) => Math.abs((data[offset + channel] ?? 0) - value) > 30))
    throw new Error(`Selection ring material/hole mismatch at (${x},${y}).`);
}
console.log(
  'PASS recorded selection evidence, reviewed source fingerprint, screenshots and independent ring material/hole samples; refresh scope is recorded in the receipt.',
);
