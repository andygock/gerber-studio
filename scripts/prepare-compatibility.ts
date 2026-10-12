import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';

const directory = 'artifacts/compatibility';
mkdirSync(directory, { recursive: true });
for (const [stem, folder] of [
  ['f013', 'm03'],
  ['f014', 'm03'],
  ['f026', 'm06'],
] as const) {
  const geometry = interpretGerber(
    readFileSync(`tests/fixtures/${folder}/${stem}.gbr`, 'utf8'),
  ).geometry;
  if (!geometry) throw new Error(`Failed ${stem}`);
  const facts = JSON.parse(readFileSync(`tests/fixtures/${folder}/${stem}.json`, 'utf8'));
  // Convert the fixture's two-sided physical tolerance to CSS pixels at 96 px/in, then allow one 1/64 px layout quantum for browser bounding-box rounding.
  const toleranceCss = (2 * facts.tolerance_mm * 96) / 25.4 + 1 / 64;
  // The comparison reference is the reviewed analytical SVG, kept separate from the production export being measured.
  const reference = readFileSync(`tests/fixtures/${folder}/${stem}-analytical.svg`, 'utf8').replace(
    /<\?xml[^>]*>/,
    '',
  );
  for (const units of ['mm', 'in'] as const) {
    const svg = exportSvg(geometry, { units });
    writeFileSync(`${directory}/${stem}-${units}.svg`, svg);
    for (const mode of ['outlines', 'filled'] as const)
      writeFileSync(
        `${directory}/${stem}-${mode}-${units}.dxf`,
        exportDxf(geometry, { mode, units }),
      );
    const html = `<!doctype html><meta charset="utf-8"><title>SVG ${stem} ${units} physical comparison</title><style>body{margin:0;background:white;font:13px monospace}.pair{display:flex;gap:20px;padding:10px}.sample{width:210px;height:210px}.sample svg{display:block;transform:scale(4);transform-origin:0 0}pre{margin:10px}</style><div class="pair"><div class="sample" id="actual">${svg}</div><div class="sample" id="reference">${reference}</div></div><pre id="metrics"></pre><script>const a=document.querySelector('#actual svg').getBoundingClientRect(),b=document.querySelector('#reference svg').getBoundingClientRect();document.querySelector('#metrics').textContent=JSON.stringify({actual_css:[a.width/4,a.height/4],reference_css:[b.width/4,b.height/4],tolerance_css_px:${toleranceCss},dimensions_pass:Math.abs(a.width-b.width)/4<=${toleranceCss}&&Math.abs(a.height-b.height)/4<=${toleranceCss}});</script>`;
    writeFileSync(`${directory}/${stem}-${units}.html`, html);
  }
}
console.log(
  'Prepared six SVG physical comparison documents and twelve CAD exports; truth remains independent approved analytical SVG.',
);
