import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import gerberToSvg from 'gerber-to-svg';
import sharp from 'sharp';

// Native downloads are read only by unrelated Tracespace/librsvg, with independently specified maths.
// Run after the in-app flow has copied its real downloads to artifacts/vector-interchange.
const records: object[] = [];
for (const [name, expectedBounds, expectedArea, hole] of [
  ['native-ring', [21.4, 8.7, 29.4, 16.7], 48, true],
  ['native-circle', [22.86, 10.16, 27.94, 15.24], Math.PI * 2.54 ** 2, false],
] as const) {
  const source = readFileSync(`artifacts/vector-interchange/${name}.gbr`);
  const converter = gerberToSvg(source.toString('utf8'));
  const warnings: unknown[] = [];
  converter.on('warning', (warning: unknown) => warnings.push(warning));
  const chunks: string[] = [];
  for await (const chunk of converter) chunks.push(String(chunk));
  if (warnings.length || converter.units !== 'mm') throw new Error(`${name}: warnings or units.`);
  const [x = 0, y = 0, w = 0, h = 0] = converter.viewBox;
  const bounds = [x / 1000, y / 1000, (x + w) / 1000, (y + h) / 1000];
  if (bounds.some((value, index) => Math.abs(value - (expectedBounds[index] ?? NaN)) > 1e-6))
    throw new Error(`${name}: independent bounds disagree.`);
  const { data, info } = await sharp(Buffer.from(chunks.join('')))
    .resize(2000, 2000, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let alpha = 0;
  for (let index = 3; index < data.length; index += 4) alpha += data[index] ?? 0;
  const area = (alpha / 255) * ((w * h) / (1_000_000 * info.width * info.height));
  // Raster integration is supplemental evidence with a separate 0.01 mm² antialiasing allowance.
  if (Math.abs(area - expectedArea) > 0.01)
    throw new Error(`${name}: independent raster area ${area}.`);
  const centreAlpha = data[((info.height / 2) * info.width + info.width / 2) * 4 + 3];
  if (centreAlpha !== (hole ? 0 : 255)) throw new Error(`${name}: centre topology disagrees.`);
  records.push({
    name,
    sha256: createHash('sha256').update(source).digest('hex'),
    boundsMm: bounds,
    expectedAreaMm2: expectedArea,
    rasterAreaMm2: area,
    centreAlpha,
    warnings,
  });
}
writeFileSync(
  'artifacts/vector-interchange/independent-gerber-readback.json',
  `${JSON.stringify({ tool: 'gerber-to-svg 4.2.8 and sharp/librsvg', records }, null, 2)}\n`,
);
console.log(
  'PASS: native edited Gerber downloads retain independent bounds, material area and topology.',
);
