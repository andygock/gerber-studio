import { containsPoint, contourBounds } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';
import { exportGerber } from '../../apps/web/export/gerber';

it('steps the whole SR block in Y before X and preserves its final polarity', () => {
  const prefix =
    '%FSLAX66Y66*%%MOMM*%%ADD10R,1X1*%D10*X2000000Y-3000000D03*' +
    '%SRX2Y2I2J3*%X0Y0D03*%LPC*%X2000000Y-3000000D03*%SR*%';
  const read = (tail: string) =>
    interpretGerber(prefix + tail + 'M02*', { allowLegacySyntax: false });
  const result = read('');
  const geometry = result.geometry;
  expect(result.diagnostics).toEqual([]);
  expect(geometry).toMatchObject({ components: 4, holes: 0, areaMm2: 4 });
  if (!geometry) throw new Error('Missing repeated artwork');
  // The clear at this location arrives before the dark copy in Y-first order.
  expect(containsPoint(geometry, { x: 2, y: 0 })).toBe(true);
  expect(containsPoint(geometry, { x: 2, y: -3 })).toBe(false);
  expect(read('X2000000Y3000000D03*').geometry).toMatchObject({
    components: 3,
    areaMm2: 3,
  });
  expect(read('D03*').geometry).toBeNull();
});

it('checks the plot, move and flash state table against independent prerequisites', () => {
  const header = '%FSLAX66Y66*%%MOMM*%%ADD10C,0.2*%G75*';
  for (const mode of ['', 'G01*', 'G02*', 'G03*']) {
    for (const hasPoint of [false, true]) {
      for (const hasAperture of [false, true]) {
        const prefix = header + mode + (hasPoint ? 'X0Y0D02*' : '') + (hasAperture ? 'D10*' : '');
        for (const xy of ['', 'X0', 'Y0', 'X0Y0']) {
          for (const ij of ['', 'I1000000', 'I1000000J0']) {
            for (const d of ['D01', 'D02', 'D03']) {
              const word = `${xy}${ij}${d}*`;
              const knownCoords = hasPoint || xy === 'X0Y0';
              const circular = mode === 'G02*' || mode === 'G03*';
              const legal =
                d === 'D01'
                  ? hasPoint &&
                    hasAperture &&
                    mode !== '' &&
                    (circular ? ij === 'I1000000J0' : ij === '')
                  : knownCoords && ij === '' && (d === 'D02' || hasAperture);
              const result = interpretGerber(prefix + word + 'M02*', { allowLegacySyntax: false });
              expect(!!result.geometry, prefix + word).toBe(legal);
              if (!legal) {
                expect(result.diagnostics, word).toContainEqual(
                  expect.objectContaining({
                    severity: 'error',
                    span: expect.objectContaining({ startOffset: prefix.length }),
                  }),
                );
                continue;
              }
              // A same-point linear plot is a circular tool dab. G75 with a
              // 1 mm offset gives a full annulus with radii 0.9 and 1.1 mm.
              const annulus = d === 'D01' && circular;
              const expectedArea =
                d === 'D02' ? 0 : annulus ? Math.PI * (1.1 ** 2 - 0.9 ** 2) : Math.PI * 0.1 ** 2;
              expect(result.geometry?.areaMm2, word).toBeCloseTo(expectedArea, 10);
              expect(result.geometry?.holes, word).toBe(Number(annulus));
            }
          }
        }
      }
    }
  }
});

it('accepts a large positive aperture scale when the resulting material fits', () => {
  const prefix = '%FSLAX66Y66*%%MOMM*%%ADD10C,0.0001*%';
  const interpret = (body: string) =>
    interpretGerber(prefix + body + 'D10*X0Y0D03*M02*', { allowLegacySyntax: false });
  const result = interpret('%LS20000*%%LS15000*%');
  expect(result.diagnostics).toEqual([]);
  expect(result.geometry?.boundsMm).toEqual({
    min: { x: -0.75, y: -0.75 },
    max: { x: 0.75, y: 0.75 },
  });
  expect(result.geometry?.areaMm2).toBeCloseTo(Math.PI * 0.75 ** 2, 12);
  expect(interpret('%LS0*%').geometry).toBeNull();
  const excessive = interpret('%LS1000000000000000*%');
  expect(excessive.geometry).toBeNull();
  expect(excessive.diagnostics.some(({ severity }) => severity === 'error')).toBe(true);
});

// Independent affine expectation. Reflect a local offset, rotate anticlockwise,
// scale uniformly, then add the flash location. Each boundary extremum is
// one radius from that centre. Physical tolerance includes regeneration.
it.each(['MM', 'IN'] as const)('checks six FS widths and all mirror states in %s', (units) => {
  const mm = units === 'MM' ? 1 : 25.4;
  for (let width = 1; width <= 6; width++) {
    for (const mirror of ['N', 'X', 'Y', 'XY']) {
      for (const degrees of [0, 37, 90, 179, 270]) {
        const source = `%FSLAX${width}6Y${width}6*%%MO${units}*%%AMOffset*1,1,0.04,0.07,-0.03,0*%%ADD10Offset*%%LM${mirror}*%%LR${degrees}*%%LS2.5*%D10*X1234567Y-2345678D03*M02*`;
        const angle = (degrees * Math.PI) / 180;
        const dx = mirror.includes('X') ? -0.07 : 0.07,
          dy = mirror.includes('Y') ? 0.03 : -0.03;
        const x = mm * (1.234567 + 2.5 * (dx * Math.cos(angle) - dy * Math.sin(angle)));
        const y = mm * (-2.345678 + 2.5 * (dx * Math.sin(angle) + dy * Math.cos(angle)));
        const r = mm * 0.05;
        const options = { allowLegacySyntax: false };
        const base = interpretGerber(source, options);
        if (!base.geometry) throw new Error(JSON.stringify(base.diagnostics));
        for (const result of [base, interpretGerber(exportGerber(base.geometry), options)]) {
          const g = result.geometry;
          if (!g?.boundsMm) throw new Error(JSON.stringify(result.diagnostics));
          expect(g.components).toBe(1);
          expect(g.holes).toBe(0);
          const { min, max } = g.boundsMm;
          expect(
            Math.max(
              Math.abs(min.x - x + r),
              Math.abs(min.y - y + r),
              Math.abs(max.x - x - r),
              Math.abs(max.y - y - r),
            ),
          ).toBeLessThanOrEqual(0.0005);
          expect(Math.abs(g.areaMm2 - Math.PI * r * r)).toBeLessThanOrEqual(
            Math.PI * ((r + 0.0005) ** 2 - r * r),
          );
        }
      }
    }
  }
});

it.each(
  [0, 999_990_000_000, -999_990_000_000].flatMap((datum) =>
    ['MM', 'IN'].map((units) => ({ datum, units })),
  ),
)(
  'preserves independently perturbed joins, holes and islands with $units datum $datum',
  ({ datum, units }) => {
    const mmPerWord = (units === 'MM' ? 1 : 25.4) / 1e6;
    const perturbation = Math.floor(0.0005 / mmPerWord);
    const k = 1_000_000;
    const options = { allowLegacySyntax: false };
    const rectangles = [
      // The first two commands share the same entire edge and form one solid outer.
      { x: 0, y: 0, w: 3 * k, h: 6 * k },
      { x: 3 * k, y: 0, w: 5 * k, h: 6 * k },
      { x: 2 * k, y: 2 * k, w: 4 * k, h: 2 * k },
      { x: 3 * k, y: 2.5 * k, w: 2 * k, h: k },
    ];
    for (const movement of [-1, 0, 1]) {
      // Perturb each ordinate by up to 0.5 µm. Reusing its lattice coordinate
      // at every occurrence keeps exactly coincident vertices coincident.
      const x = (v: number) => datum + v + movement * perturbation * (v < 4 * k ? 1 : -1);
      const y = (v: number) => -datum + v + movement * perturbation * (v < 3 * k ? -1 : 1);
      const [left, right, hole, island] = rectangles.map(({ x: a, y: b, w, h }) => ({
        min: { x: x(a), y: y(b) },
        max: { x: x(a + w), y: y(b + h) },
      }));
      if (!left || !right || !hole || !island) throw new Error('Missing rectangles');
      const command = ({ min, max }: typeof left) =>
        `G36*X${min.x}Y${min.y}D02*X${max.x}D01*Y${max.y}D01*X${min.x}D01*Y${min.y}D01*G37*`;
      const outer = { min: left.min, max: right.max };
      const source =
        `%FSLAX66Y66*%%MO${units}*%G01*` +
        command(left) +
        command(right) +
        '%LPC*%' +
        command(hole) +
        '%LPD*%' +
        command(island) +
        'M02*';
      const original = interpretGerber(source, options);
      if (!original.geometry) throw new Error(JSON.stringify(original.diagnostics));
      const areaInWords = ({ min, max }: typeof left) =>
        BigInt(max.x - min.x) * BigInt(max.y - min.y);
      const area =
        Number(areaInWords(outer) - areaInWords(hole) + areaInWords(island)) * mmPerWord ** 2;
      const perimeter = [outer, hole, island].reduce(
        (sum, { min, max }) => sum + 2 * (max.x - min.x + max.y - min.y) * mmPerWord,
        0,
      );
      for (const result of [original, interpretGerber(exportGerber(original.geometry), options)]) {
        expect(result.diagnostics).toEqual([]);
        const geometry = result.geometry;
        if (!geometry) throw new Error('Missing perturbed geometry');
        expect(geometry.components).toBe(2);
        expect(geometry.holes).toBe(1);
        expect(Math.abs(geometry.areaMm2 - area)).toBeLessThan(perimeter * 0.0005);
        const byWidth = [...geometry.contours]
          .map(contourBounds)
          .sort((a, b) => b.max.x - b.min.x - (a.max.x - a.min.x));
        for (const [i, rectangle] of [outer, hole, island].entries()) {
          const bounds = byWidth[i];
          if (!bounds) throw new Error('Missing rectangle boundary');
          for (const corner of ['min', 'max'] as const)
            for (const axis of ['x', 'y'] as const)
              expect(
                Math.abs(bounds[corner][axis] - rectangle[corner][axis] * mmPerWord),
              ).toBeLessThan(0.0005);
        }
        for (const [u, v, material] of [
          [3, 1, true],
          [2.5, 3, false],
          [4, 3, true],
        ] as const)
          expect(
            containsPoint(geometry, { x: x(u * k) * mmPerWord, y: y(v * k) * mmPerWord }),
          ).toBe(material);
      }
    }
  },
);
