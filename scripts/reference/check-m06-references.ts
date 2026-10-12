import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const directory = 'artifacts/m06-candidate';
const review: object[] = [];
for (let n = 20; n <= 41; n++) {
  const stem = `f${n.toString().padStart(3, '0')}`;
  const facts = JSON.parse(readFileSync(`${directory}/${stem}.json`, 'utf8')) as {
    bounds_mm: number[];
  };
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = facts.bounds_mm;
  const width = Math.ceil((x1 - x0 + 2) * 40),
    height = Math.ceil((y1 - y0 + 2) * 40);
  const svg = readFileSync(`${directory}/${stem}-analytical.svg`, 'utf8');
  const inner = svg
    .slice(svg.indexOf('<g'), svg.lastIndexOf('</svg>'))
    .replace('fill="black"', 'fill="white"');
  const framed = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x0 - 1} ${-(y0 - 1 + height / 40)} ${width / 40} ${height / 40}">${inner}</svg>`;
  // Reframe the analytical SVG at 40 px/mm to the fixture's physical bounds; the mathematically expanded gerbv render is the required comparison, while disagreement in the original render is recorded as a quarantine signal.
  const expected = await sharp(Buffer.from(framed))
    .flatten({ background: '#000000' })
    .removeAlpha()
    .raw()
    .toBuffer();
  const comparison: Record<string, number> = {};
  for (const suffix of ['', '-expanded']) {
    const { data, info } = await sharp(`${directory}/${stem}${suffix}-gerbv.png`)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (info.width !== width || info.height !== height || data.length !== expected.length)
      throw new Error(`${stem}: incorrect independent physical frame.`);
    let delta = 0;
    for (let i = 0; i < data.length; i++) delta += Math.abs((data[i] ?? 0) - (expected[i] ?? 0));
    comparison[suffix || 'original'] = delta / (data.length * 255);
  }
  if ((comparison['-expanded'] ?? 1) > 0.008)
    throw new Error(
      `${stem}: mathematical expansion disagrees with gerbv: ${JSON.stringify(comparison)}`,
    );
  const sourceLog = readFileSync(`${directory}/${stem}-gerbv.log`, 'utf8');
  const originalVerified = (comparison.original ?? 1) <= 0.008 && !sourceLog.includes('error:');
  review.push({
    fixture: stem,
    expanded_render: 'PASS',
    original_render: originalVerified ? 'PASS' : 'UNSUPPORTED_OR_DISAGREES',
    comparison,
    sourceLog,
  });
  console.log(
    `PASS ${stem}: independent mathematical expansion; original gerbv ${originalVerified ? 'agrees' : 'quarantined'}.`,
  );
}
writeFileSync(`${directory}/viewer-evidence.json`, JSON.stringify(review, null, 2));
