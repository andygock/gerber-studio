import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';

const hash = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const evidence = JSON.parse(readFileSync('tests/compatibility/m08-tools.json', 'utf8')) as {
  cases: {
    file: string;
    svg_sha256: string;
    html_sha256: string;
    firefox_png_sha256: string;
    chromium_jpg_sha256: string;
    actual_inkscape_png_sha256: string;
    reference_inkscape_png_sha256: string;
    inkscape_bbox_css_px: number[];
    expected_css_px: number[];
  }[];
  chromium_metrics: {
    file: string;
    metric: {
      actual_css: number[];
      reference_css: number[];
      tolerance_css_px: number;
      dimensions_pass: boolean;
    };
  }[];
};
if (evidence.cases.length !== 6 || evidence.chromium_metrics.length !== 6)
  throw new Error('Missing independent tool cases');
for (const entry of evidence.cases) {
  const stem = entry.file.replace('.svg', '');
  if (
    hash(`artifacts/compatibility/${entry.file}`) !== entry.svg_sha256 ||
    hash(`artifacts/compatibility/${stem}.html`) !== entry.html_sha256
  )
    throw new Error('Stale tool evidence sources');
  const paths = {
    firefox_png: `${stem}-firefox.png`,
    chromium_jpg: `${stem}-chromium.jpg`,
    actual_inkscape_png: `${stem}-actual-inkscape.png`,
    reference_inkscape_png: `${stem}-reference-inkscape.png`,
  } as const;
  for (const [key, path] of Object.entries(paths))
    if (hash(`tests/compatibility/m08/${path}`) !== entry[`${key}_sha256` as keyof typeof entry])
      throw new Error('Image checksum mismatch');
  if (
    entry.inkscape_bbox_css_px.some(
      (v, i) => Math.abs(v - (entry.expected_css_px[i] ?? Infinity)) > 0.06,
    )
  )
    throw new Error('Inkscape physical size mismatch');
  const metric = evidence.chromium_metrics.find((v) => v.file === stem)?.metric;
  if (
    !metric?.dimensions_pass ||
    metric.actual_css.some(
      (v, i) => Math.abs(v - (metric.reference_css[i] ?? Infinity)) > metric.tolerance_css_px,
    )
  )
    throw new Error('Chromium physical size mismatch');
  for (const browser of ['firefox_png', 'chromium_jpg'] as const) {
    const path = `tests/compatibility/m08/${paths[browser]}`;
    const image = sharp(path);
    const metadata = await image.metadata();
    if (browser === 'firefox_png' && (metadata.width !== 460 || metadata.height !== 320))
      throw new Error('Unexpected SVG comparison viewport');
    // In-app captures are scaled by the host; compare relative silhouettes on the declared CSS frame.
    const normalised = await sharp(path).resize(460, 320, { fit: 'fill' }).png().toBuffer();
    const crop = (left: number) =>
      sharp(normalised)
        .extract({ left, top: 10, width: 210, height: 210 })
        .removeAlpha()
        .raw()
        .toBuffer();
    const actual = await crop(10),
      reference = await crop(240);
    let delta = 0,
      ink = 0;
    let minX = 210,
      minY = 210,
      maxX = -1,
      maxY = -1;
    for (let y = 0; y < 210; y++)
      for (let x = 0; x < 210; x++)
        if ((actual[(y * 210 + x) * 3] ?? 255) < 200) {
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
    if (
      Math.abs(maxX - minX + 1 - (entry.expected_css_px[0] ?? Infinity) * 4) > 2 ||
      Math.abs(maxY - minY + 1 - (entry.expected_css_px[1] ?? Infinity) * 4) > 2
    )
      throw new Error('Browser physical silhouette dimensions differ');
    for (let i = 0; i < actual.length; i += 3) {
      delta += Math.abs((actual[i] ?? 255) - (reference[i] ?? 255));
      ink += 255 - (reference[i] ?? 255);
    }
    const error = delta / ink;
    if (error > 0.035) throw new Error(`${stem}/${browser} material coverage mismatch ${error}`);
    console.log(
      `PASS ${stem}/${browser}: independent material coverage ${(error * 100).toFixed(3)}%`,
    );
  }
  const raster = (kind: 'actual' | 'reference') =>
    sharp(`tests/compatibility/m08/${stem}-${kind}-inkscape.png`).ensureAlpha().raw().toBuffer();
  const actual = await raster('actual'),
    reference = await raster('reference');
  if (actual.length !== reference.length)
    throw new Error('Inkscape physical raster dimensions differ');
  let delta = 0,
    ink = 0;
  for (let i = 3; i < actual.length; i += 4) {
    delta += Math.abs((actual[i] ?? 0) - (reference[i] ?? 0));
    ink += reference[i] ?? 0;
  }
  if (delta / ink > 0.035) throw new Error(`Inkscape material mismatch ${delta / ink}`);
  console.log(
    `PASS ${stem}/Inkscape: physical size and independent material coverage ${((delta / ink) * 100).toFixed(3)}%`,
  );
}
const licences = JSON.parse(readFileSync('tests/compatibility/m08-licences.json', 'utf8'));
if (licences.lock_sha256 !== hash('pnpm-lock.yaml'))
  throw new Error('Stale dependency licence inventory');
const corpus = JSON.parse(readFileSync('tests/compatibility/m08-official-audit.json', 'utf8'));
if (
  corpus.cases.length !== 11 ||
  corpus.cases.some(
    (c: { syntax: string; geometry: string }) => c.syntax !== 'PASS' || c.geometry !== 'SUPPORTED',
  )
)
  throw new Error('Official corpus regression');
console.log(
  'PASS tool-source/image hashes, local corpus receipt and dependency licence lock fingerprint. Recorded GUI limitations remain explicit.',
);
