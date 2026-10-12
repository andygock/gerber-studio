import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import gerberToSvg from 'gerber-to-svg';
import sharp from 'sharp';
import { sha256 } from './verify.js';

const directory = resolve('tests/fixtures/m03');
const manifest = JSON.parse(readFileSync(resolve('tests/fixtures/manifest.json'), 'utf8')) as {
  fixtures: { id: string; status: string }[];
};
// Refuse draft regeneration once the M03 sentinel fixture F007 has been independently approved.
if (manifest.fixtures.some((f) => f.id === 'F007' && f.status === 'approved'))
  throw new Error('Approved M03 references are frozen.');
const entries = JSON.parse(readFileSync(resolve(directory, 'index.json'), 'utf8')) as {
  id: string;
  name: string;
  source: string;
  expected: string;
}[];
const evidence: object[] = [];
const tiles: { input: Buffer; left: number; top: number }[] = [];
mkdirSync(directory, { recursive: true });
for (const [n, entry] of entries.entries()) {
  const source = readFileSync(resolve(directory, entry.source), 'utf8');
  const expected = JSON.parse(readFileSync(resolve(directory, entry.expected), 'utf8')) as {
    bounds_mm: number[];
  };
  const converter = gerberToSvg(source, { id: entry.id, attributes: { color: '#000000' } });
  const warnings: unknown[] = [];
  converter.on('warning', (warning: unknown) => warnings.push(warning));
  const chunks: string[] = [];
  for await (const chunk of converter) chunks.push(String(chunk));
  const svg = chunks.join('');
  const [x = 0, y = 0, w = 0, h = 0] = converter.viewBox;
  const bounds = [x / 1000, y / 1000, (x + w) / 1000, (y + h) / 1000];
  if (warnings.length || bounds.some((v, i) => Math.abs(v - (expected.bounds_mm[i] ?? NaN)) > 1e-6))
    throw new Error(
      `${entry.id}: ${JSON.stringify({ warnings, bounds, expected: expected.bounds_mm })}`,
    );
  writeFileSync(resolve(directory, `${entry.id.toLowerCase()}-tracespace.svg`), svg);
  const render = async (input: Buffer) =>
    sharp(input, { density: 254 })
      .resize(260, 260, { fit: 'contain', background: '#ffffff' })
      .flatten({ background: '#ffffff' })
      .png()
      .toBuffer();
  const independent = await render(Buffer.from(svg));
  const analytical = await render(
    readFileSync(resolve(directory, `${entry.id.toLowerCase()}-analytical.svg`)),
  );
  writeFileSync(resolve(directory, `${entry.id.toLowerCase()}-tracespace.png`), independent);
  const label = Buffer.from(
    `<svg width="600" height="30"><rect width="600" height="30" fill="white"/><text x="8" y="21" font-family="Arial" font-size="16">${entry.id}: ${entry.name} — analytical / Tracespace</text></svg>`,
  );
  const top = n * 300;
  tiles.push(
    { input: label, left: 0, top },
    { input: analytical, left: 10, top: top + 30 },
    { input: independent, left: 310, top: top + 30 },
  );
  // The external renderer and raster hashes provide provenance for later review; generated evidence remains pending and cannot approve itself.
  evidence.push({
    id: entry.id,
    tool: 'gerber-to-svg 4.2.8',
    bounds_mm: bounds,
    warnings,
    source_sha256: sha256(source),
    svg_sha256: sha256(svg),
    png_sha256: sha256(independent),
    review_status: 'pending',
  });
}
await sharp({
  create: { width: 600, height: entries.length * 300, channels: 3, background: '#ffffff' },
})
  .composite(tiles)
  .png()
  .toFile(resolve(directory, 'review-sheet.png'));
writeFileSync(resolve(directory, 'viewer-evidence.json'), `${JSON.stringify(evidence, null, 2)}\n`);
console.log(
  'PASS: 13 external Gerber renders, physical bounds and zero warnings; approval remains pending.',
);
