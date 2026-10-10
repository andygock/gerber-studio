import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import sharp from 'sharp';
import { pythonExecutable } from './python.js';

const directory = resolve('artifacts/converter');
mkdirSync(directory, { recursive: true });
const names = [
  'f001-circle-flash',
  'f002-rect-flash',
  'f003-round-track',
  'f005-layer-mm-rectangle',
  'f006-layer-inch-circle',
];
for (const name of names) {
  const id = name.slice(0, 4);
  const { geometry } = interpretGerber(readFileSync(`tests/fixtures/gerber/${name}.gbr`, 'utf8'));
  if (!geometry) throw new Error(`Failed ${id}`);
  writeFileSync(resolve(directory, `${id}.dxf`), exportDxf(geometry));
  writeFileSync(resolve(directory, `${id}.svg`), exportSvg(geometry));
  if (process.argv[2] === 'svg') {
    const pixels = async (buffer: Buffer) =>
      sharp(buffer, { density: 254 })
        .resize(600, 600, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .ensureAlpha()
        .raw()
        .toBuffer();
    const actual = await pixels(Buffer.from(exportSvg(geometry)));
    const reference = await pixels(readFileSync(`tests/fixtures/reference/${id}-analytical.svg`));
    let delta = 0;
    for (let n = 3; n < actual.length; n += 4)
      delta += Math.abs((actual[n] ?? 0) - (reference[n] ?? 0));
    // Independent SVG paths may use another equivalent primitive encoding; compare coverage.
    if (delta / ((actual.length / 4) * 255) > 0.005)
      throw new Error(`${id}: SVG alpha coverage mismatch.`);
  }
}
execFileSync(
  pythonExecutable(process.cwd()),
  ['scripts/validate-converter.py', process.argv[2] ?? 'dxf', directory],
  { stdio: 'inherit', windowsHide: true },
);
