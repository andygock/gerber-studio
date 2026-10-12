import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import sharp from 'sharp';
import { pythonExecutable } from './python.js';

const output = resolve('artifacts/point-contacts');
mkdirSync(output, { recursive: true });
for (let n = 53; n <= 68; n++) {
  const stem = `f0${n}`;
  const folder = n >= 63 ? 'hole-contacts' : n >= 58 ? 'touching-holes' : 'point-contacts';
  const geometry = interpretGerber(
    readFileSync(`tests/fixtures/${folder}/${stem}.gbr`, 'utf8'),
  ).geometry;
  if (!geometry) throw new Error(`Missing ${stem} geometry`);
  // These approved contact fixtures use independently specified artwork; exact raster equality checks
  // edge/topology behaviour at the fixed rasteriser settings, while DXF is separately read back below.
  const reference = readFileSync(`tests/fixtures/${folder}/${stem}-reference.svg`);
  const raster = async (svg: Buffer) =>
    sharp(svg, { density: 254 })
      .flatten({ background: '#ffffff' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
  const expected = await raster(reference);
  for (const units of ['mm', 'in'] as const) {
    const svg = exportSvg(geometry, { units });
    writeFileSync(resolve(output, `${stem}-${units}.svg`), svg);
    const actual = await raster(Buffer.from(svg));
    if (
      actual.info.width !== expected.info.width ||
      actual.info.height !== expected.info.height ||
      !actual.data.equals(expected.data)
    )
      throw new Error(`${stem}/${units} SVG raster differs from independent mathematical artwork`);
    for (const mode of ['outlines', 'filled'] as const) {
      writeFileSync(
        resolve(output, `${stem}-${units}-${mode}.dxf`),
        exportDxf(geometry, { units, mode }),
      );
    }
  }
}
execFileSync(
  pythonExecutable(process.cwd()),
  ['scripts/reference/verify-point-contact-exports.py'],
  { stdio: 'inherit', windowsHide: true },
);
console.log(
  'PASS: sixteen approved contact SVGs in mm/in exactly match independent artwork rasters',
);
