import { readFileSync } from 'node:fs';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { bulgeArc, type Shape, shapeContours } from '@gerber-studio/geometry';
import { interpretGerber, validateInterpretationOptions } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';
import { importFiles } from '../../apps/web/import/board.js';
import { validateGerberConfiguration } from '../../apps/web/import/config.js';
import { reconstructArc } from '../../packages/gerber-interpreter/src/arcs.js';

const header = '%FSLAX36Y36*%%MOMM*%%ADD10C,0.1*%D10*G75*X4000000Y0D02*';
const errors = (result: ReturnType<typeof interpretGerber>) =>
  result.diagnostics.filter((d) => d.severity === 'error');

describe('independently approved source arc deviation', () => {
  it.each([0, 90000])(
    'rejects a real sub-nanometre radius mismatch at zero budget after translation %s',
    (offset) => {
      const x = Math.round((offset + 1000) * 1e6),
        y = offset * 1e6;
      const endX = offset * 1e6 + 44721,
        endY = offset * 1e6 + 999999999;
      const source = `%FSLAX66Y66*%%MOMM*%%ADD10C,0.2*%D10*G75*G03*X${x}Y${y}D02*X${endX}Y${endY}I-1000000000J0D01*M02*`;
      const result = interpretGerber(source, { maxArcDeviationMm: 0 });
      expect(result.geometry).toBeNull();
      expect(errors(result).some((diagnostic) => diagnostic.code === 'INVALID_ARC')).toBe(true);
    },
  );
  it.each([0, 90000])('preserves an exact 3–4–5 source radius under translation %s', (offset) => {
    const source = `%FSLAX66Y66*%%MOMM*%%ADD10C,0.1*%D10*G75*G03*X${offset * 1e6 + 300000}Y${offset * 1e6 + 400000}D02*X${offset * 1e6 - 300000}Y${offset * 1e6 - 400000}I-300000J-400000D01*M02*`;
    const result = interpretGerber(source, { maxArcDeviationMm: 0 });
    expect(errors(result)).toEqual([]);
    const shape = result.geometry?.sourceOperations?.[0]?.shape;
    expect(shape?.kind).toBe('arcStroke');
    if (shape?.kind !== 'arcStroke') throw new Error('Missing exact arc');
    expect(shape.trackRadius).toBe(0.5);
    expect(shape.sweep).toBeCloseTo(Math.PI, 12);
    expect(shape.centre).toEqual({ x: offset, y: offset });
    expect(result.geometry?.areaMm2).toBeCloseTo(Math.PI * 0.5 * 0.1 + Math.PI * 0.05 ** 2, 8);
  });
  for (let n = 47; n <= 52; n++) {
    const stem = `tests/fixtures/arc-compatibility/f${String(n).padStart(3, '0')}`;
    it(`F${n} retains physical bounds, area and topology`, () => {
      const expected = JSON.parse(readFileSync(`${stem}.json`, 'utf8'));
      const result = interpretGerber(readFileSync(`${stem}.gbr`, 'utf8'));
      expect(errors(result)).toEqual([]);
      const geometry = result.geometry;
      if (!geometry?.boundsMm) throw new Error('Missing geometry');
      expect(Math.abs(geometry.areaMm2 - expected.area_mm2)).toBeLessThan(
        expected.area_tolerance_mm2,
      );
      const b = geometry.boundsMm;
      [b.min.x, b.min.y, b.max.x, b.max.y].forEach((v, i) => {
        expect(Math.abs(v - expected.bounds_mm[i])).toBeLessThan(expected.tolerance_mm);
      });
      expect(geometry.components).toBe(1);
      expect(geometry.holes).toBe(0);
      expect(
        result.diagnostics.some(
          (d) => d.code === (n > 50 ? 'ARC_QUADRANT_ROUNDING' : 'ARC_ROUNDING'),
        ),
      ).toBe(true);
      expect(exportSvg(geometry)).toContain('fill-rule="evenodd"');
      expect(exportDxf(geometry)).toContain('AC1027');
    });
  }

  it.each([51, 52])(
    'F%s warns on bounded legacy recovery and remains disabled in strict mode',
    (n) => {
      const source = readFileSync(
        `tests/fixtures/arc-compatibility/f${String(n).padStart(3, '0')}.gbr`,
        'utf8',
      );
      expect(interpretGerber(source, { allowLegacySyntax: false }).geometry).toBeNull();
      const disabled = interpretGerber(source, { maxArcDeviationMm: 0 });
      expect(disabled.geometry).toBeNull();
      expect(disabled.diagnostics.find((d) => d.code === 'INVALID_ARC')?.message).toContain(
        'quadrant limit',
      );
    },
  );

  it('rejects material quadrant violations and prefers a valid candidate without recovery warnings', () => {
    for (const end of ['X-10000Y4000000', 'X-4000000Y0']) {
      const source = `${header.replace('G75', 'G74')}G03${end}I4000000J0D01*M02*`;
      expect(interpretGerber(source).geometry).toBeNull();
    }
    const source = `${header.replace('G75', 'G74')}G03X10Y4000000I4000000J0D01*M02*`;
    const result = interpretGerber(source);
    expect(errors(result)).toEqual([]);
    expect(result.diagnostics.some((d) => d.code === 'ARC_QUADRANT_ROUNDING')).toBe(false);
  });

  it.each([1, -1])(
    'quarter and major reconstructions preserve endpoints and the entire radial band (%s)',
    (direction) => {
      for (const sweep of [Math.PI / 2, Math.PI, (3 * Math.PI) / 2, 2 * Math.PI - 0.000001]) {
        const start = { x: 4, y: 0 };
        const end = {
          x: 4.00001 * Math.cos(direction * sweep),
          y: 4.00001 * Math.sin(direction * sweep),
        };
        const pieces = reconstructArc(start, end, { x: 0, y: 0 }, direction * sweep);
        expect(pieces[0]?.start).toEqual(start);
        expect(pieces.at(-1)?.end).toEqual(end);
        pieces.forEach((arc, index) => {
          if (index) expect(arc.start).toEqual(pieces[index - 1]?.end);
          expect(Math.sign(arc.sweep)).toBe(direction);
          expect(Math.hypot(arc.end.x - arc.centre.x, arc.end.y - arc.centre.y)).toBeCloseTo(
            arc.radius,
            10,
          );
          for (let k = 0; k <= 1000; k++) {
            const theta = arc.startAngle + (arc.sweep * k) / 1000;
            const r = Math.hypot(
              arc.centre.x + arc.radius * Math.cos(theta),
              arc.centre.y + arc.radius * Math.sin(theta),
            );
            expect(r).toBeGreaterThanOrEqual(4 - 1e-9);
            expect(r).toBeLessThanOrEqual(4.00001 + 1e-9);
          }
        });
      }
    },
  );

  it('strokes and region bulges use the same endpoint-preserving centreline', () => {
    const operation = 'G03X0Y4000010I-4000000J0D01*';
    const stroke = interpretGerber(`${header}${operation}M02*`).geometry?.shapes[0];
    const region = interpretGerber(
      `${header}G36*X4000000Y0D02*${operation}G01X0Y0D01*X4000000Y0D01*G37*M02*`,
    ).geometry?.shapes[0];
    if (stroke?.kind !== 'arcStroke' || !region) throw new Error('Missing reconstructed shapes');
    const contour = shapeContours(region as Shape)[0];
    if (contour?.kind !== 'path' || !contour.vertices[0] || !contour.vertices[1])
      throw new Error('Missing contour');
    const arc = bulgeArc(contour.vertices[0], contour.vertices[1]);
    expect(arc.centre.x).toBeCloseTo(stroke.centre.x, 10);
    expect(arc.centre.y).toBeCloseTo(stroke.centre.y, 10);
    expect(arc.radius).toBeCloseTo(stroke.trackRadius, 10);
    const endAngle = stroke.startAngle + stroke.sweep;
    expect(stroke.centre.x + stroke.trackRadius * Math.cos(endAngle)).toBeCloseTo(0, 10);
    expect(stroke.centre.y + stroke.trackRadius * Math.sin(endAngle)).toBeCloseTo(4.00001, 10);
  });

  it('admits a quarter turn with 6 µm deviation, honours an explicit cap and rejects exterior centres', async () => {
    const source = `${header}G03X0Y4006000I-4000000J0D01*M02*`;
    const result = interpretGerber(source);
    expect(errors(result)).toEqual([]);
    const [layer] = await importFiles(
      [{ name: 'quarter.gbr', size: source.length, text: async () => source }],
      () => 'quarter',
    );
    expect(layer?.state).toBe('ready');
    expect(layer?.geometry?.contours).toEqual(result.geometry?.contours);
    const shape = result.geometry?.sourceOperations?.[0]?.shape;
    if (shape?.kind !== 'arcStroke') throw new Error('Missing reconstructed arc');
    // Project the source centre onto the perpendicular bisector of the chord.
    const correction = (4.006 ** 2 - 4 ** 2) / (2 * (4 ** 2 + 4.006 ** 2));
    expect(shape.centre.x).toBeCloseTo(-4 * correction, 11);
    expect(shape.centre.y).toBeCloseTo(4.006 * correction, 11);
    for (let n = 0; n <= 100; n++) {
      const angle = shape.startAngle + (shape.sweep * n) / 100;
      const distance = Math.hypot(
        shape.centre.x + shape.trackRadius * Math.cos(angle),
        shape.centre.y + shape.trackRadius * Math.sin(angle),
      );
      expect(distance).toBeGreaterThanOrEqual(4 - 1e-10);
      expect(distance).toBeLessThanOrEqual(4.006 + 1e-10);
    }
    const capped = interpretGerber(source, { maxArcDeviationMm: 0.005 });
    expect(capped.geometry).toBeNull();
    expect(capped.diagnostics.find((d) => d.code === 'INVALID_ARC')?.message).toContain(
      'limit 0.005 mm',
    );
    expect(errors(interpretGerber(source, { maxArcDeviationMm: 0.01 }))).toEqual([]);
    expect(
      interpretGerber(`${header}G03X0Y4000010I-4000000J0D01*M02*`, { maxArcDeviationMm: 0 })
        .geometry,
    ).toBeNull();
    expect(interpretGerber(`${header}G03X4000010Y0I-4000000J0D01*M02*`).geometry).toBeNull();
    expect(interpretGerber(`${header}G03X0Y4000000I0J0D01*M02*`).geometry).toBeNull();
    expect(interpretGerber(`${header}G03X5000000Y1I-4000000J0D01*M02*`).diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'INVALID_ARC',
        message: expect.stringContaining('outside its endpoints'),
        span: expect.any(Object),
      }),
    );
  });

  it('validates file/standalone configuration and imports approved rounded arcs', async () => {
    for (const value of [-1, NaN, Infinity, '0.005', null, 1.01])
      expect(() => validateInterpretationOptions({ maxArcDeviationMm: value })).toThrow(
        'maxArcDeviationMm',
      );
    expect(
      validateGerberConfiguration({ maxArcDeviationMm: 0.001 }).gerberOptions.maxArcDeviationMm,
    ).toBe(0.001);
    const text = readFileSync('tests/fixtures/arc-compatibility/f047.gbr', 'utf8');
    const [layer] = await importFiles(
      [{ name: 'rounded.gbr', size: text.length, text: async () => text }],
      () => 'rounded',
    );
    expect(layer?.state).toBe('ready');
    expect(layer?.geometry?.components).toBe(1);
  });
});
