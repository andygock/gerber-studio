import sharp from 'sharp';

// Physical samples use independent F026 annulus/strip mathematics and F044 concentric radii.
// Camera values were observed from the final production canvas DOM, not inferred from pixels.
for (const [file, scale, centre, samples] of [
  [
    'm08-thermal',
    78.55741497344962,
    [0, 0],
    [
      ['quadrant', [2, 2], true],
      ['axis gap', [0, 2.5], false],
      ['inner cutout', [1, 1], false],
    ],
  ],
  [
    'm08-annuli',
    26.76923076923077,
    [24, 19],
    [
      ['hole centre', [24, 20], false],
      ['ring material', [24.4, 20], true],
      ['outside ring', [24.8, 20], false],
    ],
  ],
] as const) {
  const { data, info } = await sharp(`tests/e2e/screenshots/${file}.jpg`)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.width !== 1200 || info.height !== 640)
    throw new Error('Unexpected reviewed desktop viewport');
  for (const [name, point, material] of samples) {
    const x = Math.round(750 + (point[0] - centre[0]) * scale),
      y = Math.round(328 - (point[1] - centre[1]) * scale);
    const actual = [
      ...data.subarray(
        (y * info.width + x) * info.channels,
        (y * info.width + x) * info.channels + 3,
      ),
    ];
    const expected = material ? [142, 225, 191] : [12, 20, 23];
    if (actual.some((v, i) => Math.abs(v - (expected[i] ?? 0)) >= 12))
      throw new Error(`${file}/${name} physical sample mismatch: ${actual}`);
    console.log(`PASS final Canvas ${file}/${name} at (${point}) mm`);
  }
}
