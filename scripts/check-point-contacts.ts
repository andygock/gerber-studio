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
for (const n of [53, 54, 55, 56, 57, 58, 59, 60, 61, 62]) {
  const stem = `f0${n}`;
  const folder = n >= 58 ? 'touching-holes' : 'point-contacts';
  const geometry = interpretGerber(
    readFileSync(`tests/fixtures/${folder}/${stem}.gbr`, 'utf8'),
  ).geometry;
  if (!geometry) throw new Error(`Missing ${stem} geometry`);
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
  'PASS: ten approved point-contact/touching-hole SVGs in mm/in exactly match independent artwork rasters',
);
