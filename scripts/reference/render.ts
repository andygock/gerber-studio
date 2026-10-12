import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import gerberToSvg from 'gerber-to-svg';
import sharp from 'sharp';
import { type Manifest, sha256 } from './verify.js';

const root = resolve('tests/fixtures');
const output = resolve('artifacts/reference-viewer');
mkdirSync(output, { recursive: true });
const manifest = JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8')) as Manifest;
const evidence: object[] = [];
const alignedLayers: string[] = [];
const alignedDefs: string[] = [];
for (const fixture of manifest.fixtures) {
  const source = readFileSync(resolve(root, fixture.source_file), 'utf8');
  const warnings: unknown[] = [];
  const converter = gerberToSvg(source, { id: fixture.id, attributes: { color: '#000000' } });
  converter.on('warning', (warning: unknown) => warnings.push(warning));
  const chunks: string[] = [];
  for await (const chunk of converter) chunks.push(String(chunk));
  const svg = chunks.join('');
  const scale = converter.units === 'in' ? 25.4 : 1;
  const [x, y, w, h] = converter.viewBox;
  if (x === undefined || y === undefined || w === undefined || h === undefined)
    throw new Error(`Missing bounds: ${fixture.id}`);
  // Tracespace's viewBox retains model bounds; its group transform reflects Y within that box.
  // Convert Tracespace's source-unit, mil-based viewBox into physical millimetres before comparing it with the independent fixture measurements.
  const bounds = [
    (x * scale) / 1000,
    (y * scale) / 1000,
    ((x + w) * scale) / 1000,
    ((y + h) * scale) / 1000,
  ];
  const expected = JSON.parse(readFileSync(resolve(root, fixture.expected_file), 'utf8')) as {
    bounds_mm: number[];
  };
  if (!bounds.every((v, i) => Math.abs(v - (expected.bounds_mm[i] ?? NaN)) < 1e-8))
    throw new Error(`Independent viewer bounds disagree: ${fixture.id} ${bounds}`);
  if (warnings.length)
    throw new Error(`Independent viewer warnings: ${fixture.id} ${JSON.stringify(warnings)}`);
  writeFileSync(resolve(output, `${fixture.id.toLowerCase()}-tracespace.svg`), svg);
  const png = await sharp(Buffer.from(svg), { density: 600 })
    .resize({ width: 800 })
    .png()
    .toBuffer();
  writeFileSync(resolve(output, `${fixture.id.toLowerCase()}-tracespace.png`), png);
  evidence.push({
    id: fixture.id,
    tool: 'gerber-to-svg 4.2.8',
    rasteriser: 'sharp 0.35.5 / librsvg',
    source_sha256: sha256(source),
    units: converter.units,
    bounds_mm: bounds,
    warnings,
    svg_sha256: sha256(svg),
    png_sha256: sha256(png),
    review_status: 'pending',
  });
  if (['F005', 'F006'].includes(fixture.id)) {
    alignedDefs.push(...converter.defs);
    alignedLayers.push(
      `<g id="${fixture.id}" fill="${fixture.id === 'F005' ? '#126c99' : '#d85d15'}" stroke="${fixture.id === 'F005' ? '#126c99' : '#d85d15'}" opacity="0.7" transform="scale(${scale / 1000})">${converter.layer.join('')}</g>`,
    );
  }
}
// This assembly overlays untouched F005/F006 coordinates in one millimetre frame; per-layer translation would hide an alignment error rather than test physical co-location.
const alignedSvg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="6mm" height="5.08mm" viewBox="22.4 -15.24 6 5.08"><defs>${alignedDefs.join('')}</defs><g transform="scale(1,-1)">${alignedLayers.join('')}</g></svg>\n`;
writeFileSync(resolve(output, 'a001-tracespace.svg'), alignedSvg);
const alignedPng = await sharp(Buffer.from(alignedSvg), { density: 600 })
  .resize({ width: 800 })
  .png()
  .toBuffer();
writeFileSync(resolve(output, 'a001-tracespace.png'), alignedPng);
evidence.push({
  id: 'A001',
  tool: 'gerber-to-svg 4.2.8',
  layers: ['F005', 'F006'],
  world_units: 'mm',
  shared_bounds_mm: [22.4, 10.16, 28.4, 15.24],
  coordinate_policy: 'Raw viewer geometry scaled from each source unit; no per-layer translations',
  svg_sha256: sha256(alignedSvg),
  png_sha256: sha256(alignedPng),
  review_status: 'pending',
});
writeFileSync(resolve(output, 'viewer-evidence.json'), JSON.stringify(evidence, null, 2) + '\n');
console.log(
  'Independent viewer rendered six sources; exact bounds agree. Human review/approval remains pending.',
);
