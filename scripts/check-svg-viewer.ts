import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exportSvgLayers } from '@gerber-studio/exporter-svg';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import sharp from 'sharp';
import { pythonExecutable } from './python.js';

const directory = resolve('artifacts/svg-viewer');
mkdirSync(directory, { recursive: true });
// F005 and F006 share a physical centre after inch-to-mm conversion; the frozen M04 images independently
// define colour, opacity and shared-layer alignment expectations.
const sources = ['f005-layer-mm-rectangle', 'f006-layer-inch-circle'];
const layers = sources.map((name, index) => ({
  id: name,
  displayName: name,
  geometry: interpretGerber(readFileSync(`tests/fixtures/gerber/${name}.gbr`, 'utf8')).geometry,
  colour: index === 0 ? '#8ee1bf' : '#e5bc74',
  opacity: index === 0 ? 1 : 0.5,
  visible: true,
}));
for (const units of ['mm', 'in'] as const)
  for (const mode of ['artwork', 'outlines'] as const) {
    const svg = exportSvgLayers(layers, { mode, units }),
      name = `a001-${mode}-${units}.svg`;
    writeFileSync(resolve(directory, name), svg);
    const pixels = async (input: Buffer) =>
      sharp(input, { density: 254 })
        .resize(1000, 1000, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .ensureAlpha()
        .raw()
        .toBuffer();
    const actual = await pixels(Buffer.from(svg)),
      reference = await pixels(readFileSync(`tests/fixtures/m04/${name}`));
    let difference = 0;
    for (let i = 0; i < actual.length; i++)
      difference += Math.abs((actual[i] ?? 0) - (reference[i] ?? 0));
    if (difference / (actual.length * 255) > 0.003)
      throw new Error(`${name}: independent colour/alpha raster disagreement.`);
  }
execFileSync(pythonExecutable(process.cwd()), ['scripts/validate-svg-viewer.py', directory], {
  stdio: 'inherit',
  windowsHide: true,
});
