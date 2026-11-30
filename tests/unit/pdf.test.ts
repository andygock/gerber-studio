import { readFileSync } from 'node:fs';
import {
  cubicRadialErrorBound,
  exportPdf,
  exportPdfLayers,
  exportPdfOutlineMap,
  PDF_CURVE_TOLERANCE_MM,
  PDF_POINTS_PER_MM,
  type PdfLayer,
  pdfLayout,
} from '@gerber-studio/exporter-pdf';
import type { GeometryDocument } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { exportCentroidMapPdf } from '../../apps/web/pick-and-place/map-print';

function fixture(path: string): GeometryDocument {
  const result = interpretGerber(readFileSync(path, 'utf8'));
  if (!result.geometry) throw new Error(JSON.stringify(result.diagnostics));
  return result.geometry;
}
const ring = () => fixture('tests/fixtures/gerber/f004-clear-hole.gbr');
const layer = (geometry: GeometryDocument): PdfLayer => ({
  geometry,
  visible: true,
  colour: '#ff0000',
  opacity: 0.5,
});

function operators(stream: unknown) {
  if (!(stream instanceof PDFRawStream)) throw new Error('Expected a raw PDF content stream');
  return new TextDecoder().decode(decodePDFRawStream(stream).decode());
}

function pageOperators(pdf: PDFDocument) {
  const streams = pdf.getPage(0).node.Contents();
  if (!(streams instanceof PDFArray)) throw new Error('Expected vector page streams');
  return streams
    .asArray()
    .map((part) => operators(pdf.context.lookup(part)))
    .join('\n');
}

describe('canonical vector PDF export', () => {
  it('uses physical page dimensions, preserves immutability and produces reproducible bytes', async () => {
    const geometry = ring(),
      before = JSON.stringify(geometry);
    const bytes = await exportPdf(geometry);
    const document = await PDFDocument.load(bytes);
    expect(document.getPageCount()).toBe(1);
    expect(document.getPage(0).getWidth() / PDF_POINTS_PER_MM).toBeCloseTo(8, 10);
    expect(document.getPage(0).getHeight() / PDF_POINTS_PER_MM).toBeCloseTo(8, 10);
    expect(
      document.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'), PDFDict)?.keys(),
    ).toEqual([]);
    expect(bytes).toEqual(await exportPdf(geometry));
    expect(JSON.stringify(geometry)).toBe(before);
  });
  it('retains aligned mm/in layer origins and omits hidden geometry from grouped bounds', () => {
    const rectangle = layer(fixture('tests/fixtures/gerber/f005-layer-mm-rectangle.gbr'));
    const circle = layer(fixture('tests/fixtures/gerber/f006-layer-inch-circle.gbr'));
    const layout = pdfLayout([rectangle, circle]);
    // Frozen A001 mathematics, not production-generated dimensions: common centre (25.4,12.7).
    expect(layout.widthMm).toBeCloseTo(6, 10);
    expect(layout.heightMm).toBeCloseTo(5.08, 10);
    expect(layout.bounds.min.x).toBeCloseTo(22.4, 10);
    expect(layout.bounds.min.y).toBeCloseTo(10.16, 10);
    expect(pdfLayout([rectangle, { ...circle, visible: false }]).heightMm).toBeCloseTo(4, 10);
  });
  it('includes margin and outline width without clipping and centres actual-size paper', async () => {
    const layers = [layer(ring())];
    const layout = pdfLayout(layers, { mode: 'outlines', strokeWidthMm: 0.2, marginMm: 3 });
    expect(layout.widthMm).toBeCloseTo(14.2, 10);
    expect(layout.offsetXmm).toBeCloseTo(3.1, 10);
    const document = await PDFDocument.load(
      await exportPdfLayers(layers, { pageSize: 'a3', orientation: 'landscape' }),
    );
    expect(document.getPage(0).getWidth() / PDF_POINTS_PER_MM).toBeCloseTo(420, 10);
    expect(document.getPage(0).getHeight() / PDF_POINTS_PER_MM).toBeCloseTo(297, 10);
    expect(pdfLayout(layers, { pageSize: 'a4' }).offsetXmm).toBe(101);
  });
  it('keeps the thin default and custom outline widths fixed on paper at actual size and when fitted', async () => {
    for (const scale of ['actual', 'fit'] as const) {
      for (const [widthOptions, points] of [
        [{}, 9 / 127],
        [{ strokeWidthMm: 0.2 }, 72 / 127],
      ] as const) {
        const options = { mode: 'outlines', scale, pageSize: 'a4', ...widthOptions } as const;
        const document = await PDFDocument.load(await exportPdf(ring(), options));
        const commands = pageOperators(document);
        const paperScale = Number(commands.match(/^([\d.]+) 0 0 [\d.]+ .* cm$/m)?.[1]);
        const width = Number(commands.match(/^([\d.]+) w$/m)?.[1]);
        expect(width * paperScale).toBeCloseTo(points, 10);
        if (scale === 'fit') {
          // The 8 mm ring fits inside A4's 210 mm width after reserving the paper stroke.
          expect(paperScale * 8 + points).toBeCloseTo(210 * PDF_POINTS_PER_MM, 10);
        }
      }
    }
  });

  it('uses the requested paper width for map artwork and keeps callouts slightly heavier', async () => {
    for (const [widthOptions, points] of [
      [{}, 9 / 127],
      [{ strokeWidthMm: 0.2 }, 72 / 127],
    ] as const) {
      const document = await PDFDocument.load(
        await exportPdfOutlineMap([layer(ring())], {
          page: { width: 400, height: 200, margin: 24 },
          camera: { centre: { x: 0, y: 0 }, pointsPerMm: 20 },
          ...widthOptions,
          sheets: [
            [
              {
                leader: [
                  { x: 150, y: 50 },
                  { x: 45, y: 30 },
                  { x: 35, y: 30 },
                ],
                arrow: [
                  { x: 150, y: 50 },
                  { x: 144, y: 47 },
                  { x: 146, y: 44 },
                ],
                label: 'U1',
                labelPosition: { x: 30, y: 30 },
                labelWidth: 16,
                labelAlign: 'right',
              },
            ],
          ],
          title: 'Outline width',
        }),
      );
      const xObjects = document.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'), PDFDict);
      const background = xObjects?.entries()[0]?.[1];
      if (!background) throw new Error('Expected embedded map artwork');
      const artwork = operators(document.context.lookup(background));
      expect(Number(artwork.match(/^([\d.]+) w$/m)?.[1]) * 20).toBeCloseTo(points, 10);
      const callouts = Array.from(pageOperators(document).matchAll(/^([\d.]+) w$/gm));
      expect(callouts).toHaveLength(2);
      for (const [, width] of callouts) expect(Number(width)).toBeCloseTo(1.5 * points, 10);
    }
  });

  it('scales PDF map arrowheads around their tips and draws bare leaders to the centroid', async () => {
    const points = [
      { designator: 'L1', position: { x: -40, y: -15 }, angle: null, fields: [] },
      { designator: 'R1', position: { x: 40, y: 15 }, angle: null, fields: [] },
      { designator: 'U1', position: { x: 0, y: 0 }, angle: null, fields: [] },
    ];
    for (const [options, percent] of [
      [{}, 33],
      [{ arrowheads: { visible: true, sizePercent: 60 } }, 60],
      [{ arrowheads: { visible: false, sizePercent: 60 } }, 0],
    ] as const) {
      const pdf = await PDFDocument.load(
        await exportCentroidMapPdf([], points, 'Board', 'top', options),
      );
      const callout =
        pageOperators(pdf)
          .split(/^ET$/m)
          .find((chunk) => chunk.includes('<5531> Tj')) ?? '';
      const moves = [...callout.matchAll(/^([\d.]+) ([\d.]+) m$/gm)];
      const lines = [...callout.matchAll(/^([\d.]+) ([\d.]+) l$/gm)];
      const { width, height } = pdf.getPage(0).getSize();
      const x = width / 2;
      const y = height / 2;
      const [, shaftX, shaftY] = moves[0] ?? [];

      if (percent === 0) {
        expect(moves).toHaveLength(1);
        expect(lines).toHaveLength(2);
        expect(callout).not.toMatch(/^h$/m);
        expect(Number(shaftX)).toBeCloseTo(x, 10);
        expect(Number(shaftY)).toBeCloseTo(y, 10);
      } else {
        expect(moves).toHaveLength(2);
        expect(lines).toHaveLength(4);
        expect(callout).toMatch(/^h$/m);
        const [, tipX, tipY] = moves[1] ?? [];
        const [, elbowX, elbowY] = lines[0] ?? [];
        const [, leftX, leftY] = lines[2] ?? [];
        const [, rightX, rightY] = lines[3] ?? [];
        // The independent sizing reference keeps the tip fixed and the shaft on the wing midpoint.
        expect(Number(tipX)).toBeCloseTo(x, 10);
        expect(Number(tipY)).toBeCloseTo(y, 10);
        const originalLength = Math.min(8, Math.hypot(Number(elbowX) - x, Number(elbowY) - y) / 2);
        expect(Math.hypot(Number(leftX) - x, Number(leftY) - y)).toBeCloseTo(
          (originalLength * percent) / 100,
          10,
        );
        expect(Number(shaftX)).toBeCloseTo((Number(leftX) + Number(rightX)) / 2, 10);
        expect(Number(shaftY)).toBeCloseTo((Number(leftY) + Number(rightY)) / 2, 10);
      }
    }
  });
  it('fits only explicitly, reserves a scale-label band and rejects actual-size paper overflow', () => {
    const geometry = {
      ...ring(),
      boundsMm: { min: { x: -300, y: -150 }, max: { x: 300, y: 150 } },
    };
    expect(() => pdfLayout([layer(geometry)], { pageSize: 'a4' })).toThrow(/actual size/);
    const layout = pdfLayout([layer(geometry)], { pageSize: 'a4', scale: 'fit', marginMm: 5 });
    expect(layout.factor).toBeCloseTo(1 / 3, 10);
    expect(layout.offsetYmm).toBeGreaterThanOrEqual(15);
    expect(() => pdfLayout([layer(geometry)], { scale: 'fit' })).toThrow(/fit requires/);
  });
  it('rejects invalid settings and bounded page, coordinate, layer and contour resources', async () => {
    const layers = [layer(ring())];
    for (const options of [
      { marginMm: -1 },
      { marginMm: Infinity },
      { strokeWidthMm: 0 },
      { marginMm: 3000 },
    ])
      await expect(exportPdfLayers(layers, options)).rejects.toThrow(/PDF/);
    await expect(exportPdfLayers([])).rejects.toThrow(/No visible/);
    await expect(
      exportPdfLayers(Array.from({ length: 33 }, () => layers[0] as PdfLayer)),
    ).rejects.toThrow(/32 layers/);
    await expect(exportPdfLayers([{ ...(layers[0] as PdfLayer), colour: 'red' }])).rejects.toThrow(
      /colour/,
    );
    await expect(
      exportPdfLayers([
        layer({ ...ring(), boundsMm: { min: { x: 1e15, y: 0 }, max: { x: 1e15 + 8, y: 8 } } }),
      ]),
    ).rejects.toThrow(/precision/);
    const geometry = ring();
    await expect(
      exportPdf({
        ...geometry,
        contours: Array.from(
          { length: 100001 },
          () => geometry.contours[0] as GeometryDocument['contours'][number],
        ),
      }),
    ).rejects.toThrow(/contours/);
    const excessive = {
      ...geometry,
      contours: [{ kind: 'circle' as const, centre: { x: 0, y: 0 }, radius: 1e10, depth: 0 }],
    };
    await expect(exportPdf(excessive)).rejects.toThrow(/precision/);
  });
  it('bounds tangent cubics independently of canonical uncertainty', () => {
    expect(cubicRadialErrorBound(Math.PI / 2)).toBeCloseTo(0.0058874503045, 10);
    // Convex-hull radial bound for eight pieces per quadrant at R=100 mm lies below the reserved half budget.
    expect(100 * cubicRadialErrorBound(Math.PI / 16)).toBeLessThan(PDF_CURVE_TOLERANCE_MM / 2);
    expect(() => cubicRadialErrorBound(Math.PI)).toThrow(/90 degrees/);
    expect(() => cubicRadialErrorBound(NaN)).toThrow(/90 degrees/);
  });
});
