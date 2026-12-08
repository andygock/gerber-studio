import {
  type Contour,
  freezeGeometry,
  type GeometryDocument,
  INTEGER_SCALE,
  offsetGeometry,
  resolveExposures,
  selectionItems,
  tessellate,
} from '@gerber-studio/geometry';
import { artworkSubset } from './geometry.js';
import { combineArtwork, type ReplacementPreview } from './replacement.js';
import { type MixedUnits, mixedLength, validateMixedUnits } from './stencil-units.js';

// Percentages describe retained dimensions; areaReduction describes removed area, not a linear scale.
export type StencilEdit =
  | {
      readonly kind: 'offset';
      readonly distanceMm: number;
      readonly mixedUnits?: MixedUnits<'distance'>;
    }
  | {
      readonly kind: 'dimensions';
      readonly widthPercent: number;
      readonly heightPercent: number;
      readonly mixedUnits?: MixedUnits<'width' | 'height'>;
    }
  | {
      readonly kind: 'area';
      readonly reductionPercent: number;
      readonly mixedUnits?: MixedUnits<'shortSide'>;
    }
  | {
      readonly kind: 'panes';
      readonly rows: number;
      readonly columns: number;
      readonly webMm: number;
      readonly insetMm: number;
      readonly coveragePercent: number | null;
      // Without a lock, target coverage shrinks each cell uniformly about its centre.
      readonly coverageLock?: 'inset' | 'bridge';
      readonly mixedUnits?: MixedUnits<'web' | 'inset'>;
    };

export function validateStencilEditUnits(edit: StencilEdit): void {
  switch (edit.kind) {
    case 'offset':
      validateMixedUnits(edit.mixedUnits, ['distance']);
      break;
    case 'dimensions':
      validateMixedUnits(edit.mixedUnits, ['width', 'height']);
      break;
    case 'area':
      validateMixedUnits(edit.mixedUnits, ['shortSide']);
      break;
    case 'panes':
      validateMixedUnits(edit.mixedUnits, ['web', 'inset']);
      if (
        edit.coverageLock !== undefined &&
        ((edit.coverageLock !== 'inset' && edit.coverageLock !== 'bridge') ||
          edit.coveragePercent === null)
      )
        throw new Error('Lock either boundary inset or bridge width with a target coverage.');
      break;
  }
}

export interface PaneDimensions {
  readonly insetMm: number;
  readonly webMm: number;
}

const paneGridUnit = 1 / INTEGER_SCALE;

// Windows follow the working-frame axes and clip against inset material, including holes.
export function windowOpening(
  input: GeometryDocument,
  edit: Extract<StencilEdit, { kind: 'panes' }>,
): { geometry: GeometryDocument; dimensions: PaneDimensions } {
  validateStencilEditUnits(edit);
  if (
    ![edit.rows, edit.columns].every((n) => Number.isInteger(n) && n > 0 && n <= 100) ||
    edit.rows * edit.columns > 1000
  )
    throw new Error('Use 1–100 rows/columns and at most 1000 windows per opening.');
  const bounds = input.boundsMm;
  if (!bounds) throw new Error('Opening has no bounds.');
  const spanX = bounds.max.x - bounds.min.x;
  const spanY = bounds.max.y - bounds.min.y;
  const shortSide = Math.min(spanX, spanY);
  const across = edit.columns - 1;
  const down = edit.rows - 1;
  const hasBridge = across > 0 || down > 0;
  const dimensions = {
    // An inactive input is retained for switching modes and does not constrain this solve.
    webMm:
      edit.coverageLock === 'inset'
        ? 0
        : mixedLength(edit.webMm, edit.mixedUnits?.web, false, shortSide),
    insetMm:
      edit.coverageLock === 'bridge'
        ? 0
        : mixedLength(edit.insetMm, edit.mixedUnits?.inset, false, shortSide),
  };
  if (
    !Object.values(dimensions).every((n) => Number.isFinite(n) && n >= 0 && n <= 1000) ||
    (hasBridge && edit.coverageLock !== 'inset' && dimensions.webMm <= 0)
  )
    throw new Error(
      'Use positive bridges for multiple windows and a non-negative inset, up to 1000 mm.',
    );
  if (edit.coverageLock === 'inset' && !hasBridge)
    throw new Error(
      'Use multiple windows to solve bridge width, or lock bridge width to solve inset.',
    );
  if (
    edit.coveragePercent !== null &&
    (!Number.isFinite(edit.coveragePercent) ||
      edit.coveragePercent <= 0 ||
      edit.coveragePercent > 100)
  )
    throw new Error('Target coverage must be above 0% and at most 100%.');

  // Keep the erosion for fixed-inset trials. Each candidate is clipped against the
  // same canonical material as a manual pane edit, including concavities and holes.
  let insetCache: { distance: number; geometry: GeometryDocument } | undefined;
  const build = ({ insetMm, webMm }: PaneDimensions, scale: number) => {
    const width = (spanX - 2 * insetMm - across * webMm) / edit.columns;
    const height = (spanY - 2 * insetMm - down * webMm) / edit.rows;
    if (Math.min(width, height) <= paneGridUnit) return null;
    if (insetCache?.distance !== insetMm)
      insetCache = { distance: insetMm, geometry: offsetGeometry(input, -insetMm) };
    const inset = insetCache.geometry;
    if (!inset.contours.length) return inset;
    const mask = resolveExposures(
      Array.from({ length: edit.rows * edit.columns }, (_, index) => ({
        polarity: 'dark' as const,
        shape: {
          kind: 'rectangle' as const,
          width: width * scale,
          height: height * scale,
          centre: {
            x: bounds.min.x + insetMm + width / 2 + (index % edit.columns) * (width + webMm),
            y:
              bounds.min.y +
              insetMm +
              height / 2 +
              Math.floor(index / edit.columns) * (height + webMm),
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

  const coverage = edit.coveragePercent;
  if (coverage !== null && edit.coverageLock) {
    const solveBridge = edit.coverageLock === 'inset';
    const { insetMm, webMm } = dimensions;
    // Search from the smallest admitted input to the first collapsed span or
    // the 1000 mm parameter limit. A positive bridge needs at least one grid unit.
    const low = solveBridge ? paneGridUnit : 0;
    const high = Math.min(
      1000,
      solveBridge
        ? Math.min(
            across ? (spanX - 2 * insetMm) / across : Infinity,
            down ? (spanY - 2 * insetMm) / down : Infinity,
          )
        : Math.min(spanX - across * webMm, spanY - down * webMm) / 2,
    );
    const target = (input.areaMm2 * coverage) / 100;
    const tolerance = Math.max(0.000001, input.areaMm2 * 0.000001);
    const trial = (distance: number) => {
      const candidate = solveBridge ? { insetMm, webMm: distance } : { insetMm: distance, webMm };
      const geometry = build(candidate, 1);
      return {
        distance,
        geometry,
        dimensions: candidate,
        delta: (geometry?.areaMm2 ?? 0) - target,
      };
    };
    if (high < low) throw new Error('The locked dimension leaves no usable windows.');
    let lower = trial(low);
    if (!lower.geometry && solveBridge)
      throw new Error('The locked dimension leaves no usable windows.');
    let upper = trial(high);
    const within = (result: ReturnType<typeof trial>, limit: number) =>
      result.geometry && result.geometry.areaMm2 > 0 && Math.abs(result.delta) <= limit
        ? { geometry: result.geometry, dimensions: result.dimensions }
        : undefined;
    const endpoint = within(lower, tolerance) ?? within(upper, tolerance);
    if (endpoint) return endpoint;

    // Bridge-only masks are nested. Varying inset can shift interior cells against
    // irregular boundaries, so bracket by area signs and probe for an interior
    // crossing when both endpoints lie on the same side of the target.
    if (!solveBridge && Math.sign(lower.delta) === Math.sign(upper.delta)) {
      for (let i = 1; i < 16; i++) {
        const next = trial(low + ((high - low) * i) / 16);
        const match = within(next, tolerance);
        if (match) return match;
        if (Math.sign(lower.delta) !== Math.sign(next.delta)) {
          upper = next;
          break;
        }
        lower = next;
      }
    }
    if (Math.sign(lower.delta) === Math.sign(upper.delta))
      throw new Error(
        solveBridge
          ? 'Target coverage is outside the range available with the locked boundary inset.'
          : 'No boundary inset found for this target coverage and locked bridge width.',
      );

    let best = Math.abs(lower.delta) < Math.abs(upper.delta) ? lower : upper;
    for (let i = 0; i < 32; i++) {
      const middle = trial((lower.distance + upper.distance) / 2);
      const match = within(middle, tolerance);
      if (match) return match;
      if (
        middle.geometry?.areaMm2 &&
        (!best.geometry?.areaMm2 || Math.abs(middle.delta) < Math.abs(best.delta))
      )
        best = middle;
      if (Math.sign(middle.delta) === Math.sign(lower.delta)) lower = middle;
      else upper = middle;
    }
    const match = within(best, Math.max(0.00001, input.areaMm2 * 0.00001));
    if (match) return match;
    throw new Error('Target coverage cannot be resolved within the geometry grid.');
  }

  const scaled = (scale: number) => {
    const geometry = build(dimensions, scale);
    if (!geometry) throw new Error('Insets and bridges leave no usable windows.');
    return geometry;
  };
  let result = scaled(1);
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
      result = scaled((low + high) / 2);
      if (Math.abs(result.areaMm2 - target) <= Math.max(0.000001, input.areaMm2 * 0.000001)) break;
      if (result.areaMm2 < target) low = (low + high) / 2;
      else high = (low + high) / 2;
    }
    if (Math.abs(result.areaMm2 - target) > Math.max(0.00001, input.areaMm2 * 0.00001))
      throw new Error('Target coverage cannot be resolved within the geometry grid.');
  }
  return { geometry: result, dimensions };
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
      return {
        kind: 'path',
        depth: c.depth,
        approximated: true,
        vertices: points.map((p) => point(p.x, p.y)),
      };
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
  if (edit.kind === 'panes') return windowOpening(input, edit).geometry;
  validateStencilEditUnits(edit);
  const bounds = input.boundsMm;
  if (!bounds) throw new Error('Opening has no bounds.');
  const width = bounds.max.x - bounds.min.x,
    height = bounds.max.y - bounds.min.y,
    shortSide = Math.min(width, height);
  if (edit.kind === 'offset') {
    const distance = mixedLength(edit.distanceMm, edit.mixedUnits?.distance, false, shortSide);
    if (!Number.isFinite(distance) || Math.abs(distance) > 1000)
      throw new Error('Edge offset must be within ±1000 mm.');
    return offsetGeometry(input, distance);
  }
  if (edit.kind === 'dimensions')
    return scaleOpening(
      input,
      edit.widthPercent / 100 + (edit.mixedUnits?.width ?? 0) / width,
      edit.heightPercent / 100 + (edit.mixedUnits?.height ?? 0) / height,
    );
  if (
    !Number.isFinite(edit.reductionPercent) ||
    edit.reductionPercent < 0 ||
    edit.reductionPercent >= 100
  )
    throw new Error('Area reduction must be from 0% to below 100%.');
  // Use one scale factor so the mm adjustment preserves aspect ratio after the area reduction.
  const scale =
    Math.sqrt(1 - edit.reductionPercent / 100) + (edit.mixedUnits?.shortSide ?? 0) / shortSide;
  return scaleOpening(input, scale, scale);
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
