import sharp from 'sharp';

// F013's approved mathematical rectangles determine these interior sample points.
// The recorded camera maps millimetres to pixels; JPEG loss permits 12 colour levels.
const { data, info } = await sharp('tests/e2e/screenshots/two-hole-preview.jpg')
  .raw()
  .toBuffer({ resolveWithObject: true });
if (info.width !== 1200 || info.height !== 640) throw new Error('Incorrect desktop viewport.');
for (const [name, point, expected] of [
  ['first hole', [2, 2], [12, 20, 23]],
  ['second hole', [7.5, 4], [12, 20, 23]],
  ['filled artwork', [5, 1], [142, 225, 191]],
] as const) {
  const x = Math.round(750 + (point[0] - 5) * 58);
  const y = Math.round(328 - (point[1] - 4) * 58);
  const offset = (y * info.width + x) * info.channels;
  const actual = [...data.subarray(offset, offset + 3)];
  if (actual.some((value, index) => Math.abs(value - (expected[index] ?? 0)) >= 12))
    throw new Error(`Incorrect Canvas sample at ${name}: ${actual}`);
  console.log(`PASS: actual Canvas ${name}, independent physical sample (${point}) mm.`);
}
