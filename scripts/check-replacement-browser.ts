// Validate recorded native review/provenance; this gate neither drives the browser nor creates reference truth.
import { readFileSync } from 'node:fs';
import { browserSourceFingerprint } from './check-browser-evidence';

const evidence = JSON.parse(
  readFileSync('tests/e2e/replacement-browser-evidence.json', 'utf8'),
) as {
  browser: string;
  reviewer: string;
  source_fingerprint: string;
  viewport: { width: number; height: number };
  checks: { name: string; status: string; evidence: string }[];
  measurements: { beforeAreaMm2: number; afterAreaMm2: number; adjustedBounds: number[] };
};
if (
  evidence.browser !== 'Codex in-app browser' ||
  !evidence.reviewer ||
  evidence.source_fingerprint !== browserSourceFingerprint(process.cwd())
)
  throw new Error('Replacement browser evidence is missing or stale.');
if (evidence.viewport.width !== 1200 || evidence.viewport.height !== 640)
  throw new Error('Minimum desktop replacement workspace was not verified.');
for (const name of [
  'gerber-dxf-worker-import',
  'units-layers',
  'preview-fit-layout',
  'apply-original-source',
  'toggle',
  'adjust',
  'undo-redo',
  'console',
])
  if (
    !evidence.checks.some(
      (check) => check.name === name && check.status === 'PASS' && check.evidence,
    )
  )
    throw new Error(`Missing replacement browser check: ${name}`);
if (
  evidence.measurements.beforeAreaMm2 !== 8 ||
  evidence.measurements.afterAreaMm2 !== 48 ||
  JSON.stringify(evidence.measurements.adjustedBounds) !== JSON.stringify([1, 1, 13, 9])
)
  throw new Error(
    'Replacement browser physical observations differ from independent S001/F002 placement truth.',
  );
console.log(
  'PASS: fresh in-app Pattern replacement receipt, minimum desktop layout, actual Worker/import/apply/toggle/adjust/undo/redo and independently specified dimensions.',
);
