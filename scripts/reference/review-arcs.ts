import { readFileSync } from 'node:fs';
import sharp from 'sharp';

const directory = 'tests/fixtures/arc-compatibility';
const tiles: { input: Buffer; left: number; top: number }[] = [];
for (let n = 47; n <= 50; n++) {
  const stem = `f${String(n).padStart(3, '0')}`;
  const analytical = readFileSync(`${directory}/${stem}-analytical.svg`, 'utf8');
  const frame = analytical.match(/viewBox="([^"]+)"/)?.[1];
  if (!frame) throw new Error('Missing analytical physical frame');
  for (const [column, suffix] of ['analytical', 'gerbv'].entries()) {
    let svg = readFileSync(`${directory}/${stem}-${suffix}.svg`, 'utf8');
    if (suffix === 'gerbv')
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
    tiles.push({ input, left: column * 260, top: (n - 47) * 270 + 25 });
  }
  tiles.push({
    input: Buffer.from(
      `<svg width="520" height="25"><text x="5" y="18" font-family="Arial" font-size="14">F${n}: analytical / gerbv (independent framing)</text></svg>`,
    ),
    left: 0,
    top: (n - 47) * 270,
  });
}
await sharp({ create: { width: 520, height: 1080, channels: 3, background: '#ffffff' } })
  .composite(tiles)
  .png()
  .toFile(`${directory}/review.png`);
