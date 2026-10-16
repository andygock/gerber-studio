import {
  type Contour,
  freezeGeometry,
  type GeometryDocument,
  offsetGeometry,
  resolveExposures,
  selectionItems,
  tessellate,
} from '@gerber-studio/geometry';
import { artworkSubset } from './geometry';
import { combineArtwork, type ReplacementPreview } from './replacement';

// Percentages describe retained dimensions; areaReduction describes removed area, not a linear scale.
export type StencilEdit =
  | { readonly kind: 'offset'; readonly distanceMm: number }
  | { readonly kind: 'dimensions'; readonly widthPercent: number; readonly heightPercent: number }
  | { readonly kind: 'area'; readonly reductionPercent: number }
  | {
      readonly kind: 'panes';
      readonly rows: number;
      readonly columns: number;
      readonly webMm: number;
      readonly insetMm: number;
      readonly coveragePercent: number | null;
    };

// World-axis windows are clipped to inset material; holes and concavities never gain paste.
function windowOpening(
  input: GeometryDocument,
  edit: Extract<StencilEdit, { kind: 'panes' }>,
): GeometryDocument {
  if (
    ![edit.rows, edit.columns].every((n) => Number.isInteger(n) && n > 0 && n <= 100) ||
    edit.rows * edit.columns > 1000
  )
    throw new Error('Use 1–100 rows/columns and at most 1000 windows per opening.');
  if (
    ![edit.webMm, edit.insetMm].every((n) => Number.isFinite(n) && n >= 0 && n <= 1000) ||
    ((edit.rows > 1 || edit.columns > 1) && edit.webMm <= 0)
  )
    throw new Error(
      'Use positive bridges for multiple windows and a non-negative inset, up to 1000 mm.',
    );
  if (
    edit.coveragePercent !== null &&
    (!Number.isFinite(edit.coveragePercent) ||
      edit.coveragePercent <= 0 ||
      edit.coveragePercent > 100)
  )
    throw new Error('Target coverage must be above 0% and at most 100%.');
  const bounds = input.boundsMm;
  if (!bounds) throw new Error('Opening has no bounds.');
  const width =
    (bounds.max.x - bounds.min.x - 2 * edit.insetMm - (edit.columns - 1) * edit.webMm) /
    edit.columns;
  const height =
    (bounds.max.y - bounds.min.y - 2 * edit.insetMm - (edit.rows - 1) * edit.webMm) / edit.rows;
  if (Math.min(width, height) <= 0.000001)
    throw new Error('Insets and bridges leave no usable windows.');
  const inset = offsetGeometry(input, -edit.insetMm);
  const build = (scale: number) => {
    const mask = resolveExposures(
      Array.from({ length: edit.rows * edit.columns }, (_, index) => ({
        polarity: 'dark' as const,
        shape: {
          kind: 'rectangle' as const,
          width: width * scale,
          height: height * scale,
          centre: {
            x:
              bounds.min.x +
              edit.insetMm +
              width / 2 +
              (index % edit.columns) * (width + edit.webMm),
            y:
              bounds.min.y +
              edit.insetMm +
              height / 2 +
              Math.floor(index / edit.columns) * (height + edit.webMm),
          },
        },
      })),
    );
    const outside = combineArtwork([
      { geometry: mask, polarity: 'dark' },
      { geometry: inset, polarity: 'clear' },
    ]);
    return combineArtwork([
      { geometry: mask, polarity: 'dark' },
      { geometry: outside, polarity: 'clear' },
    ]);
  };
  let result = build(1);
  if (edit.coveragePercent !== null) {
    const target = (input.areaMm2 * edit.coveragePercent) / 100;
    if (target > result.areaMm2 + 0.00001)
      throw new Error(
        `Target exceeds available coverage ${((100 * result.areaMm2) / input.areaMm2).toFixed(3)}%. Reduce bridges/inset or target.`,
      );
    // Centred rectangles grow monotonically even when clipped: solve actual area, not a bounds estimate.
    let low = 0,
      high = 1;
    for (let i = 0; i < 28; i++) {
      result = build((low + high) / 2);
      if (Math.abs(result.areaMm2 - target) <= Math.max(0.000001, input.areaMm2 * 0.000001)) break;
      if (result.areaMm2 < target) low = (low + high) / 2;
      else high = (low + high) / 2;
    }
    if (Math.abs(result.areaMm2 - target) > Math.max(0.00001, input.areaMm2 * 0.00001))
      throw new Error('Target coverage cannot be resolved within the geometry grid.');
  }
  return result;
}

// Each selected opening scales about its own world-axis bounds centre, including its owned hole contours.
function scaleOpening(document: GeometryDocument, x: number, y: number): GeometryDocument {
  if (![x, y].every((v) => Number.isFinite(v) && v > 0 && v <= 10))
    throw new Error('Retained dimensions must be above 0% and at most 1000%.');
  const b = document.boundsMm;
  if (!b) throw new Error('Opening has no bounds.');
  const centre = { x: b.min.x + (b.max.x - b.min.x) / 2, y: b.min.y + (b.max.y - b.min.y) / 2 };
  let vertices = 0,
    sampled = false;
  const contours = document.contours.map((c): Contour => {
    const point = (px: number, py: number) =>
      [centre.x + (px - centre.x) * x, centre.y + (py - centre.y) * y, 0] as const;
    if (c.kind === 'circle' && x === y)
      return {
        ...c,
        centre: { x: point(c.centre.x, c.centre.y)[0], y: point(c.centre.x, c.centre.y)[1] },
        radius: c.radius * x,
      };
    // Anisotropic scaling turns circles/arcs into ellipses; sample before scaling and retain the error budget.
    if (x !== y && (c.kind === 'circle' || c.vertices.some((v) => v[2]))) {
      sampled = true;
      const points = tessellate(c, 0.001 / Math.max(x, y), 200000);
      vertices += points.length;
      if (vertices > 200000) throw new Error('Resize vertex budget exceeded.');
      return { kind: 'path', depth: c.depth, vertices: points.map((p) => point(p.x, p.y)) };
    }
    if (c.kind !== 'path') throw new Error('Unsupported resized boundary.');
    vertices += c.vertices.length;
    if (vertices > 200000) throw new Error('Resize vertex budget exceeded.');
    return {
      ...c,
      vertices: c.vertices.map((v) => [point(v[0], v[1])[0], point(v[0], v[1])[1], v[2]]),
    };
  });
  const geometry = resolveExposures([
    {
      polarity: 'dark',
      shape: { kind: 'compound', contours, approximated: sampled || document.approximated },
    },
  ]);
  return freezeGeometry({
    ...geometry,
    shapes: [],
    toleranceMm: Math.max(
      geometry.toleranceMm,
      document.toleranceMm * Math.max(x, y) + (sampled ? 0.001 : 0),
    ),
    approximated: geometry.approximated || document.approximated || sampled,
  });
}

// Modify one complete target, including disconnected aperture pieces, about one shared datum.
export function modifyStencilOpening(input: GeometryDocument, edit: StencilEdit): GeometryDocument {
  let output: GeometryDocument;
  if (edit.kind === 'offset') output = offsetGeometry(input, edit.distanceMm);
  else if (edit.kind === 'panes') output = windowOpening(input, edit);
  else {
    if (
      edit.kind === 'area' &&
      (!Number.isFinite(edit.reductionPercent) ||
        edit.reductionPercent < 0 ||
        edit.reductionPercent >= 100)
    )
      throw new Error('Area reduction must be from 0% to below 100%.');
    const scale = edit.kind === 'area' ? Math.sqrt(1 - edit.reductionPercent / 100) : 1;
    output = scaleOpening(
      input,
      edit.kind === 'dimensions' ? edit.widthPercent / 100 : scale,
      edit.kind === 'dimensions' ? edit.heightPercent / 100 : scale,
    );
  }
  return output;
}

// Preview contains actual material loss/gain, not just a bounding-box replacement mask.
export function previewStencil(
  document: GeometryDocument,
  ids: readonly string[],
  edit: StencilEdit,
): ReplacementPreview {
  if (!ids.length || ids.length > 1000 || new Set(ids).size !== ids.length)
    throw new Error('Select 1–1000 distinct openings.');
  const selected = artworkSubset(document, ids);
  const warnings: string[] = [];
  if (edit.kind === 'panes' && ids.length * edit.rows * edit.columns > 2000)
    throw new Error('At most 2000 grid windows per edit.');
  const transformed = ids.map((id) => {
    const input = artworkSubset(document, [id]);
    const output = modifyStencilOpening(input, edit);
    if (!output.contours.length) warnings.push(`${id}: opening disappears.`);
    else if (output.components !== input.components || output.holes !== input.holes)
      warnings.push(
        `${id}: topology changes (${output.components} components, ${output.holes} holes).`,
      );
    return output;
  });
  const inserted = combineArtwork(
    transformed.map((geometry) => ({ geometry, polarity: 'dark' as const })),
  );
  const unchanged = artworkSubset(
    document,
    selectionItems(document)
      .filter((item) => !ids.includes(item.id))
      .map((item) => item.id),
  );
  const geometry = combineArtwork([
    { geometry: unchanged, polarity: 'dark' },
    { geometry: inserted, polarity: 'dark' },
  ]);
  if (
    inserted.components < transformed.reduce((sum, g) => sum + g.components, 0) ||
    geometry.components < unchanged.components + inserted.components
  )
    warnings.push('Resized openings merge or touch other openings.');
  if (geometry.approximated)
    warnings.push(`Boundary uncertainty up to ${geometry.toleranceMm.toFixed(6)} mm.`);
  return {
    geometry,
    removed: combineArtwork([
      { geometry: document, polarity: 'dark' },
      { geometry, polarity: 'clear' },
    ]),
    inserted,
    unchanged,
    removalMask: selected,
    sets: ids.length,
    warnings,
    minimumGapMm: null,
  };
}
