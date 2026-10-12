import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { type InterpretationOptions, interpretGerber } from '@gerber-studio/gerber-interpreter';
import sharp from 'sharp';
import { pythonExecutable } from './python.js';
import { verifyManifest } from './reference/verify.js';

// Legacy conversions are release-gated on frozen independent fixture approvals before any application output
// is produced.
const failures = verifyManifest('tests/fixtures', true);
if (failures.length) throw new Error(failures.join('\n'));
const directory = 'artifacts/legacy';
mkdirSync(directory, { recursive: true });
for (let n = 1; n <= 26; n++) {
  const stem = `l${String(n).padStart(3, '0')}`;
  const facts = JSON.parse(readFileSync(`tests/fixtures/legacy/${stem}.json`, 'utf8')) as {
    review_status: string;
    options: InterpretationOptions;
  };
  if (facts.review_status !== 'approved') throw new Error(`Missing independent approval ${stem}`);
  const result = interpretGerber(
    readFileSync(`tests/fixtures/legacy/${stem}.gbr`, 'utf8'),
    facts.options,
  );
  if (!result.geometry || result.diagnostics.some((d) => d.severity === 'error'))
    throw new Error(`Failed ${stem}`);
  const svg = exportSvg(result.geometry);
  writeFileSync(`${directory}/${stem}.svg`, svg);
  for (const mode of ['outlines', 'filled'] as const)
    for (const units of ['mm', 'in'] as const)
      writeFileSync(
        `${directory}/${stem}-${mode}-${units}.dxf`,
        exportDxf(result.geometry, { mode, units }),
      );
  const pixels = (input: Buffer) =>
    sharp(input, { density: 254 })
      .resize(600, 600, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .ensureAlpha()
      .raw()
      .toBuffer();
  const actual = await pixels(Buffer.from(svg)),
    reference = await pixels(readFileSync(`tests/fixtures/legacy/${stem}-analytical.svg`));
  let delta = 0;
  for (let i = 3; i < actual.length; i += 4)
    delta += Math.abs((actual[i] ?? 0) - (reference[i] ?? 0));
  if (delta / ((actual.length / 4) * 255) > 0.008)
    throw new Error(`${stem}: independent SVG coverage mismatch.`);
}
execFileSync(pythonExecutable(process.cwd()), ['scripts/validate-legacy.py', directory], {
  stdio: 'inherit',
  windowsHide: true,
});
