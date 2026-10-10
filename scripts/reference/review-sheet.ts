import { readFileSync } from 'node:fs';
import sharp from 'sharp';

const ids = ['F001', 'F002', 'F003', 'F004', 'F005', 'F006', 'A001'];
const captions = [
  'Circle · radius 1 mm',
  'Rectangle · 4 × 2 mm',
  'Track · length 2 mm, diameter 1 mm',
  'Region · 8 × 8 mm, 4 × 4 mm clear hole',
  'Layer A · 6 × 4 mm at (25.4, 12.7)',
  'Layer B · radius 2.54 mm at (25.4, 12.7)',
  'Mixed units · two aligned layers, shared centre',
];
const composites: Array<{ input: Buffer; left: number; top: number }> = [];
for (const [index, id] of ids.entries()) {
  const image = await sharp(
    readFileSync(`tests/fixtures/reference/${id.toLowerCase()}-tracespace.png`),
  )
    .resize({ width: 220, height: 140, fit: 'contain', background: '#ffffff' })
    .flatten({ background: '#ffffff' })
    .png()
    .toBuffer();
  composites.push({ input: image, left: 40, top: index * 180 + 80 });
  if (id !== 'A001') {
    const analytical = await sharp(
      readFileSync(`tests/fixtures/reference/${id.toLowerCase()}-analytical.svg`),
      { density: 600 },
    )
      .resize({ width: 220, height: 140, fit: 'contain', background: '#ffffff' })
      .flatten({ background: '#ffffff' })
      .png()
      .toBuffer();
    composites.push({ input: analytical, left: 300, top: index * 180 + 80 });
  }
}
const labelSvg = `<svg width="960" height="1340"><style>text{font-family:Arial,sans-serif;fill:#17252b;font-size:18px}</style><text x="40" y="30">DRAFT reference review — Tracespace (left), analytical SVG (right)</text>${ids.map((id, i) => `<text x="550" y="${i * 180 + 130}">${id}</text><text x="550" y="${i * 180 + 158}" font-size="14">${captions[i]}</text>`).join('')}</svg>`;
composites.push({ input: Buffer.from(labelSvg), left: 0, top: 0 });
await sharp({ create: { width: 960, height: 1340, channels: 4, background: '#ffffff' } })
  .composite(composites)
  .png()
  .toFile('tests/fixtures/reference/review-sheet.png');
console.log('Saved review sheet; visual review cannot substitute for physical measurements.');
