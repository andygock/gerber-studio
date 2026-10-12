import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import sharp from 'sharp';
import { pythonExecutable } from './python.js';

const directory = 'artifacts/advanced';
mkdirSync(directory, { recursive: true });
for (let n = 20; n <= 41; n++) {
  const stem = `f${String(n).padStart(3, '0')}`;
  const geometry = interpretGerber(readFileSync(`tests/fixtures/m06/${stem}.gbr`, 'utf8')).geometry;
  if (!geometry) throw new Error(`Failed ${stem}`);
  const svg = exportSvg(geometry);
  writeFileSync(`${directory}/${stem}.svg`, svg);
  for (const mode of ['outlines', 'filled'] as const)
    for (const units of ['mm', 'in'] as const)
      writeFileSync(
        `${directory}/${stem}-${mode}-${units}.dxf`,
        exportDxf(geometry, { mode, units }),
      );
  // Analytical SVG coverage is an independent raster cross-check; DXF structure and geometry are checked by
  // the separate validator below.
  const pixels = async (input: Buffer) =>
    sharp(input, { density: 254 })
      .resize(600, 600, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .ensureAlpha()
      .raw()
      .toBuffer();
  const actual = await pixels(Buffer.from(svg)),
    reference = await pixels(readFileSync(`tests/fixtures/m06/${stem}-analytical.svg`));
  let delta = 0;
  for (let i = 3; i < actual.length; i += 4)
    delta += Math.abs((actual[i] ?? 0) - (reference[i] ?? 0));
  if (delta / ((actual.length / 4) * 255) > 0.008)
    throw new Error(`${stem}: independent SVG coverage mismatch.`);
}
execFileSync(pythonExecutable(process.cwd()), ['scripts/validate-advanced.py', directory], {
  stdio: 'inherit',
  windowsHide: true,
});
