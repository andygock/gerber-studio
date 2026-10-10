import sharp from 'sharp';

const { data, info } = await sharp('tests/e2e/screenshots/m06-thermal.jpg')
  .removeAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
if (info.width !== 1280 || info.height !== 720)
  throw new Error('Unexpected reviewed thermal viewport.');
// Observed DOM camera; material expectations come from F026's independent annulus/strip formula.
const scale = 35.20294172347132,
  centre = { x: 9.523373, y: 4.773373 };
for (const [name, point, expected] of [
  ['quadrant material', [2, 2], [142, 225, 191]],
  ['axis gap', [0, 2.5], [12, 20, 23]],
  ['inner cutout', [1, 1], [12, 20, 23]],
] as const) {
  const x = Math.round(790 + (point[0] - centre.x) * scale),
    y = Math.round(368 - (point[1] - centre.y) * scale);
  const offset = (y * info.width + x) * info.channels;
  const actual = [...data.subarray(offset, offset + 3)];
  if (actual.some((v, i) => Math.abs(v - (expected[i] ?? 0)) >= 12))
    throw new Error(`Incorrect thermal ${name}: ${actual}`);
  console.log(`PASS actual Canvas thermal ${name} at (${point}) mm.`);
}
