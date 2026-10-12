import { readFileSync } from 'node:fs';
import sharp from 'sharp';

const directory = 'tests/fixtures/arc-compatibility';
const tiles: { input: Buffer; left: number; top: number }[] = [];
const quadrants = process.argv.includes('--quadrants');
const first = quadrants ? 51 : 47;
const last = quadrants ? 52 : 50;
for (let n = first; n <= last; n++) {
  const stem = `f${String(n).padStart(3, '0')}`;
  const analytical = readFileSync(`${directory}/${stem}-analytical.svg`, 'utf8');
  const frame = analytical.match(/viewBox="([^"]+)"/)?.[1];
  if (!frame) throw new Error('Missing analytical physical frame');
  for (const [column, suffix] of ['analytical', quadrants ? 'original-gerbv' : 'gerbv'].entries()) {
    let svg = readFileSync(`${directory}/${stem}-${suffix}.svg`, 'utf8');
    // Put the unrelated gerbv output on the analytical fixture's physical viewBox and convert its 72-dpi inch scaling to mm for a like-for-like visual review.
    if (suffix.endsWith('gerbv'))
      svg = svg
        .replace(
          /width="[^"]+" height="[^"]+" viewBox="[^"]+"/,
          `width="240" height="240" viewBox="${frame}"`,
        )
        .replace(/translate\([^)]+\) scale\(72,-72\)/, 'scale(25.4,-25.4)');
    const input = await sharp(Buffer.from(svg), { density: 254 })
      .resize(240, 240, { fit: 'contain', background: '#ffffff' })
      .flatten({ background: '#ffffff' })
      .png()
      .toBuffer();
    tiles.push({ input, left: column * 260, top: (n - first) * 270 + 25 });
  }
  tiles.push({
    input: Buffer.from(
      `<svg width="520" height="25"><text x="5" y="18" font-family="Arial" font-size="14">F${n}: analytical / gerbv (independent framing)</text></svg>`,
    ),
    left: 0,
    top: (n - first) * 270,
  });
}
await sharp({
  create: { width: 520, height: (last - first + 1) * 270, channels: 3, background: '#ffffff' },
})
  .composite(tiles)
  .png()
  .toFile(`${directory}/${quadrants ? 'quadrant-review' : 'review'}.png`);
