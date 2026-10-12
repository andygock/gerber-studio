import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import sharp from 'sharp';
import { pythonExecutable } from './python.js';

const directory = resolve('artifacts/geometry');
mkdirSync(directory, { recursive: true });
for (let i = 7; i <= 19; i++) {
  const id = `f${String(i).padStart(3, '0')}`;
  const source = readFileSync(`tests/fixtures/m03/${id}.gbr`, 'utf8');
  const result = interpretGerber(source);
  if (!result.geometry) throw new Error(`${id}: ${JSON.stringify(result.diagnostics)}`);
  const svg = exportSvg(result.geometry);
  writeFileSync(resolve(directory, `${id}.svg`), svg);
  writeFileSync(resolve(directory, `${id}.dxf`), exportDxf(result.geometry));
  const pixels = async (input: Buffer) =>
    sharp(input, { density: 254 })
      .resize(600, 600, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .ensureAlpha()
      .raw()
      .toBuffer();
  // Raster coverage supplements the analytical fixture checks; it tolerates equivalent SVG primitive
  // encodings and does not replace the independent geometry/DXF validator.
  const actual = await pixels(Buffer.from(svg));
  const reference = await pixels(readFileSync(`tests/fixtures/m03/${id}-analytical.svg`));
  let delta = 0;
  for (let n = 3; n < actual.length; n += 4)
    delta += Math.abs((actual[n] ?? 0) - (reference[n] ?? 0));
  if (delta / ((actual.length / 4) * 255) > 0.005)
    throw new Error(`${id}: independent SVG coverage mismatch.`);
}
execFileSync(pythonExecutable(process.cwd()), ['scripts/reference/check_m03.py'], {
  stdio: 'inherit',
  windowsHide: true,
});
execFileSync(pythonExecutable(process.cwd()), ['scripts/validate-geometry.py', directory], {
  stdio: 'inherit',
  windowsHide: true,
});
