import { readFileSync } from 'node:fs';
import {
  cubicRadialErrorBound,
  exportPdf,
  exportPdfLayers,
  PDF_CURVE_TOLERANCE_MM,
  PDF_POINTS_PER_MM,
  type PdfLayer,
  pdfLayout,
} from '@gerber-studio/exporter-pdf';
import type { GeometryDocument } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';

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
