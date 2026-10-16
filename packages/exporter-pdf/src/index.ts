import {
  bulgeArc,
  type Contour,
  type GeometryDocument,
  unionBounds,
} from '@gerber-studio/geometry';
import {
  appendBezierCurve,
  closePath,
  concatTransformationMatrix,
  LineJoinStyle,
  lineTo,
  moveTo,
  PDFDocument,
  PDFName,
  PDFOperator,
  PDFOperatorNames,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  StandardFonts,
  setFillingColor,
  setGraphicsState,
  setLineJoin,
  setLineWidth,
  setStrokingColor,
  stroke,
} from 'pdf-lib';

// All dimensions/tolerances stay in world mm; PDF points are an output boundary only.
export interface PdfOptions {
  readonly mode?: 'artwork' | 'outlines';
  readonly appearance?: 'colours' | 'black';
  readonly pageSize?: 'artwork' | 'a4' | 'a3';
  readonly orientation?: 'portrait' | 'landscape';
  readonly scale?: 'actual' | 'fit';
  readonly marginMm?: number;
  readonly strokeWidthMm?: number;
}
export interface PdfLayer {
  readonly geometry: GeometryDocument | null;
  readonly visible: boolean;
  readonly colour: string;
  readonly opacity: number;
}
export const PDF_POINTS_PER_MM = 72 / 25.4;
// This conversion budget is additional to canonical geometry uncertainty, never a replacement for it.
export const PDF_CURVE_TOLERANCE_MM = 0.0001;
export const pdfLimits = {
  layers: 32,
  contours: 100_000,
  segments: 200_000,
  bytes: 8_000_000,
  pagePoints: 14_400,
} as const;
const labelBandMm = 10;
const halfPi = Math.PI / 2;

// Supplies physical page placement for UI/tests without generating or parsing a PDF.
export function pdfLayout(layers: readonly PdfLayer[], options: PdfOptions = {}) {
  const mode = options.mode ?? 'artwork',
    appearance = options.appearance ?? 'colours',
    pageSize = options.pageSize ?? 'artwork',
    orientation = options.orientation ?? 'portrait',
    scale = options.scale ?? 'actual',
    margin = options.marginMm ?? 0,
    strokeWidth = options.strokeWidthMm ?? 0.05;
  if (
    !['artwork', 'outlines'].includes(mode) ||
    !['colours', 'black'].includes(appearance) ||
    !['artwork', 'a4', 'a3'].includes(pageSize) ||
    !['portrait', 'landscape'].includes(orientation) ||
    !['actual', 'fit'].includes(scale) ||
    !Number.isFinite(margin) ||
    margin < 0 ||
    !Number.isFinite(strokeWidth) ||
    strokeWidth <= 0
  )
    throw new Error('Invalid PDF settings; check the margin, outline width and page options.');
  if (pageSize === 'artwork' && scale === 'fit')
    throw new Error('PDF fit requires an A4 or A3 page.');
  if (layers.length > pdfLimits.layers) throw new Error('PDF export exceeds 32 layers.');
  const visible = layers.filter((layer) => layer.visible && layer.geometry?.boundsMm);
  const bounds = unionBounds(visible.map((layer) => layer.geometry?.boundsMm ?? null));
  if (!bounds) throw new Error('No visible resolved artwork to export.');
  const values = [bounds.min.x, bounds.min.y, bounds.max.x, bounds.max.y];
  // Reserve half the curve budget for round-off, including subtraction of a distant world origin.
  if (
    values.some(
      (value) =>
        !Number.isFinite(value) ||
        Math.abs(value) * Number.EPSILON * 128 > PDF_CURVE_TOLERANCE_MM / 2,
    )
  )
    throw new Error('PDF world coordinates exceed the safe physical precision range.');
  const pad = mode === 'outlines' ? strokeWidth / 2 : 0;
  const artworkWidth = bounds.max.x - bounds.min.x + 2 * pad,
    artworkHeight = bounds.max.y - bounds.min.y + 2 * pad;
  let width = artworkWidth + 2 * margin,
    height = artworkHeight + 2 * margin;
  if (pageSize !== 'artwork') {
    [width, height] = pageSize === 'a4' ? [210, 297] : [297, 420];
    if (orientation === 'landscape') [width, height] = [height, width];
  }
  const label = scale === 'fit' ? labelBandMm : 0;
  const availableWidth = width - 2 * margin,
    availableHeight = height - 2 * margin - label;
  if (
    ![width, height, artworkWidth, artworkHeight, availableWidth, availableHeight].every(
      (value) => Number.isFinite(value) && value > 0,
    ) ||
    Math.max(width, height) * PDF_POINTS_PER_MM > pdfLimits.pagePoints
  )
    throw new Error('PDF page dimensions exceed the supported range (maximum 5080 mm per side).');
  if (
    scale === 'actual' &&
    (artworkWidth > availableWidth + 1e-9 || artworkHeight > availableHeight + 1e-9)
  )
    throw new Error(
      'Artwork does not fit this PDF page at actual size; choose a larger page or Fit to page.',
    );
  const factor =
    scale === 'fit' ? Math.min(availableWidth / artworkWidth, availableHeight / artworkHeight) : 1;
  return {
    visible,
    bounds,
    mode,
    appearance,
    scale,
    strokeWidth,
    widthMm: width,
    heightMm: height,
    factor,
    offsetXmm: margin + (availableWidth - artworkWidth * factor) / 2 + pad * factor,
    offsetYmm: margin + label + (availableHeight - artworkHeight * factor) / 2 + pad * factor,
  };
}

// Bernstein convex-hull bound on |r²−1| also bounds |r−1|; independently derived in M13-REVIEW.md.
export function cubicRadialErrorBound(sweep: number): number {
  const angle = Math.abs(sweep);
  if (!Number.isFinite(angle) || angle > halfPi + 1e-12)
    throw new Error('PDF cubic sweep must be at most 90 degrees.');
  const k = (4 / 3) * Math.tan(angle / 4),
    c = Math.cos(angle),
    s = Math.sin(angle);
  const points = [
    [1, 0],
    [1, k],
    [c + k * s, s - k * c],
    [c, s],
  ] as const;
  const choose3 = [1, 3, 3, 1],
    choose6 = [1, 6, 15, 20, 15, 6, 1];
  let error = 0;
  for (let m = 0; m <= 6; m++) {
    let coefficient = 0;
    for (let i = 0; i <= 3; i++) {
      const j = m - i,
        a = points[i],
        b = points[j];
      if (a && b)
        coefficient +=
          (((choose3[i] ?? 0) * (choose3[j] ?? 0)) / (choose6[m] ?? 1)) *
          (a[0] * b[0] + a[1] * b[1]);
    }
    error = Math.max(error, Math.abs(coefficient - 1));
  }
  return error + 1e-13;
}

// Build local-mm paths, shifting before arc reconstruction to avoid cancellation at large world offsets.
function contourOperators(
  contour: Contour,
  origin: { x: number; y: number },
  budget: { segments: number },
): PDFOperator[] {
  const result: PDFOperator[] = [];
  const consume = () => {
    if (++budget.segments > pdfLimits.segments)
      throw new Error('PDF paths exceed 200000 line/cubic segments.');
  };
  const arc = (
    centre: { x: number; y: number },
    radius: number,
    start: number,
    sweep: number,
    endpoint: readonly [number, number],
  ) => {
    if (
      ![centre.x, centre.y, radius, start, sweep].every(Number.isFinite) ||
      radius <= 0 ||
      !sweep ||
      Math.abs(sweep) > 2 * Math.PI + 1e-10 ||
      radius * 1e-13 > PDF_CURVE_TOLERANCE_MM / 4
    )
      throw new Error('PDF arc exceeds the safe physical precision range.');
    // Cardinal splits keep every tangent control hull inside the analytic X/Y bounds; pages do not crop curve overshoot.
    const end = start + sweep,
      cuts = [start, end];
    for (
      let n = Math.floor(Math.min(start, end) / halfPi) + 1;
      n * halfPi < Math.max(start, end) - 1e-12;
      n++
    )
      // A reconstructed endpoint can sit a few ulps from a cardinal; avoid a numerical zero-length piece.
      if (n * halfPi > Math.min(start, end) + 1e-12) cuts.push(n * halfPi);
    cuts.sort((a, b) => (sweep > 0 ? a - b : b - a));
    for (let index = 0; index < cuts.length - 1; index++) {
      const from = cuts[index],
        to = cuts[index + 1];
      if (from === undefined || to === undefined) continue;
      let count = 1;
      while (radius * cubicRadialErrorBound((to - from) / count) > PDF_CURVE_TOLERANCE_MM / 2) {
        count *= 2;
        if (count > pdfLimits.segments - budget.segments)
          throw new Error('PDF curve subdivision exceeds the segment limit.');
      }
      const step = (to - from) / count,
        k = (4 / 3) * Math.tan(step / 4);
      for (let piece = 0; piece < count; piece++) {
        consume();
        const a = from + piece * step,
          b = from + (piece + 1) * step;
        const p0 = [centre.x + radius * Math.cos(a), centre.y + radius * Math.sin(a)];
        // Preserve supplied final endpoints so neighbouring line/arc contours close without a synthetic gap.
        const p3 =
          index === cuts.length - 2 && piece === count - 1
            ? endpoint
            : [centre.x + radius * Math.cos(b), centre.y + radius * Math.sin(b)];
        result.push(
          appendBezierCurve(
            (p0[0] ?? 0) - k * radius * Math.sin(a),
            (p0[1] ?? 0) + k * radius * Math.cos(a),
            (p3[0] ?? 0) + k * radius * Math.sin(b),
            (p3[1] ?? 0) - k * radius * Math.cos(b),
            p3[0] ?? 0,
            p3[1] ?? 0,
          ),
        );
      }
    }
  };
  if (contour.kind === 'circle') {
    const centre = { x: contour.centre.x - origin.x, y: contour.centre.y - origin.y };
    result.push(moveTo(centre.x + contour.radius, centre.y));
    arc(centre, contour.radius, 0, 2 * Math.PI, [centre.x + contour.radius, centre.y]);
  } else {
    if (contour.vertices.length < 2 || contour.vertices.length > pdfLimits.segments)
      throw new Error('Invalid or excessive PDF contour vertices.');
    const vertices = contour.vertices.map(
      (vertex) => [vertex[0] - origin.x, vertex[1] - origin.y, vertex[2]] as const,
    );
    if (vertices.some((vertex) => vertex.some((value) => !Number.isFinite(value))))
      throw new Error('PDF contour contains non-finite coordinates.');
    const first = vertices[0];
    if (!first) throw new Error('Empty PDF contour.');
    result.push(moveTo(first[0], first[1]));
    for (const [index, a] of vertices.entries()) {
      const b = vertices[(index + 1) % vertices.length];
      if (!b) continue;
      if (a[2]) {
        const value = bulgeArc(a, b);
        arc(value.centre, value.radius, value.startAngle, value.sweep, [b[0], b[1]]);
      } else {
        consume();
        result.push(lineTo(b[0], b[1]));
      }
    }
  }
  result.push(closePath());
  return result;
}

// Vector-only, one-page output; no source interpretation, DOM, raster fallback or external resources.
export async function exportPdfLayers(
  layers: readonly PdfLayer[],
  options: PdfOptions = {},
): Promise<Uint8Array> {
  const layout = pdfLayout(layers, options);
  if (
    layout.visible.reduce((sum, layer) => sum + (layer.geometry?.contours.length ?? 0), 0) >
    pdfLimits.contours
  )
    throw new Error('PDF export exceeds 100000 contours.');
  const document = await PDFDocument.create();
  // Fixed metadata avoids nondeterministic ZIP contents and makes repeated snapshot exports reproducible.
  document.setProducer('Gerber Studio / pdf-lib');
  document.setCreator('Gerber Studio');
  document.setCreationDate(new Date('2000-01-01T00:00:00Z'));
  document.setModificationDate(new Date('2000-01-01T00:00:00Z'));
  document.setSubject(
    `World mm; PDF curve deviation <= ${PDF_CURVE_TOLERANCE_MM} mm; scale ${(layout.factor * 100).toPrecision(12)}%`,
  );
  const page = document.addPage([
    layout.widthMm * PDF_POINTS_PER_MM,
    layout.heightMm * PDF_POINTS_PER_MM,
  ]);
  // Ask conforming viewers for 100% printing; the user's print dialog still controls actual printer scaling.
  document.catalog.set(
    PDFName.of('ViewerPreferences'),
    document.context.obj({ PrintScaling: 'None' }),
  );
  const budget = { segments: 0 };
  for (const layer of layout.visible) {
    if (
      !/^#[0-9a-f]{6}$/i.test(layer.colour) ||
      !Number.isFinite(layer.opacity) ||
      layer.opacity < 0 ||
      layer.opacity > 1
    )
      throw new Error('Invalid PDF layer colour or opacity.');
    const colour =
      layout.appearance === 'black'
        ? rgb(0, 0, 0)
        : rgb(
            ...([1, 3, 5].map(
              (index) => Number.parseInt(layer.colour.slice(index, index + 2), 16) / 255,
            ) as [number, number, number]),
          );
    const alpha = layout.appearance === 'black' ? 1 : layer.opacity;
    const state = page.node.newExtGState(
      'Layer',
      document.context.obj({ Type: 'ExtGState', ca: alpha, CA: alpha }),
    );
    const unitScale = layout.factor * PDF_POINTS_PER_MM;
    page.pushOperators(
      pushGraphicsState(),
      setGraphicsState(state),
      concatTransformationMatrix(
        unitScale,
        0,
        0,
        unitScale,
        layout.offsetXmm * PDF_POINTS_PER_MM,
        layout.offsetYmm * PDF_POINTS_PER_MM,
      ),
      setFillingColor(colour),
      setStrokingColor(colour),
      setLineWidth(layout.strokeWidth),
      setLineJoin(LineJoinStyle.Round),
    );
    for (const contour of layer.geometry?.contours ?? []) {
      // Push bounded chunks rather than spreading a whole large document onto the JavaScript stack.
      const operators = contourOperators(contour, layout.bounds.min, budget);
      for (let start = 0; start < operators.length; start += 1024)
        page.pushOperators(...operators.slice(start, start + 1024));
    }
    // One compound fill per layer preserves holes and opacity; separate layers never subtract each other's material.
    page.pushOperators(
      layout.mode === 'artwork' ? PDFOperator.of(PDFOperatorNames.FillEvenOdd) : stroke(),
      popGraphicsState(),
    );
  }
  if (layout.scale === 'fit') {
    const font = await document.embedFont(StandardFonts.Helvetica);
    const text = `Scale ${(layout.factor * 100).toFixed(4)}% - Fit to page`;
    page.drawText(text, {
      x: 5 * PDF_POINTS_PER_MM,
      y: 3 * PDF_POINTS_PER_MM,
      size: 8,
      font,
      color: rgb(0, 0, 0),
    });
  }
  const bytes = await document.save({ useObjectStreams: false });
  if (bytes.length > pdfLimits.bytes) throw new Error('PDF export exceeds 8 MB per file.');
  return bytes;
}

export function exportPdf(
  geometry: GeometryDocument,
  options: PdfOptions = {},
): Promise<Uint8Array> {
  return exportPdfLayers([{ geometry, visible: true, colour: '#000000', opacity: 1 }], options);
}

export { exportTextReport } from './report.js';
