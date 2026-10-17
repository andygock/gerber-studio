import {
  boundaryEdges,
  type GeometryDocument,
  resolveExposures,
  selectionItems,
} from '@gerber-studio/geometry';
import { closestEdges } from '../viewer/clearance';
import { combineArtwork, geometryCentre, transformGeometry } from './replacement';
import { roundedRectangle } from './stencil-primitives';

// Margins bound the grid's local field; clipping still honours every actual hole and concavity.
export interface GridEdit {
  readonly kind: 'grid';
  // Percent webs/margins use the rotated original field axes; radius uses its shorter side.
  readonly dimensionUnits?: 'percent' | 'mm';
  readonly rows: number;
  readonly columns: number;
  readonly webXmm: number;
  readonly webYmm: number;
  readonly marginXmm: number;
  readonly marginYmm: number;
  readonly radiusMm: number;
  readonly rotationDegrees: number;
  readonly coveragePercent: number | null;
  readonly coverageReference: 'original' | 'copper';
}
export const defaultGrid: GridEdit = {
  kind: 'grid',
  rows: 2,
  columns: 3,
  webXmm: 0.4,
  webYmm: 0.6,
  marginXmm: 1,
  marginYmm: 0.5,
  radiusMm: 0.1,
  rotationDegrees: 0,
  coveragePercent: null,
  coverageReference: 'original',
};
export function validateGrid(e: GridEdit): void {
  if (
    (e.dimensionUnits !== undefined && !['percent', 'mm'].includes(e.dimensionUnits)) ||
    ![e.rows, e.columns].every((v) => Number.isInteger(v) && v > 0 && v <= 100) ||
    e.rows * e.columns > 1000 ||
    ![e.webXmm, e.webYmm, e.marginXmm, e.marginYmm, e.radiusMm].every(
      (v) => Number.isFinite(v) && v >= 0 && v <= 1000,
    ) ||
    !Number.isFinite(e.rotationDegrees) ||
    (e.columns > 1 && e.webXmm <= 0) ||
    (e.rows > 1 && e.webYmm <= 0) ||
    !['original', 'copper'].includes(e.coverageReference) ||
    (e.coveragePercent !== null &&
      (!Number.isFinite(e.coveragePercent) || e.coveragePercent <= 0 || e.coveragePercent > 100))
  )
    throw new Error('Invalid grid dimensions, webs, margins or coverage.');
}
export function advancedGrid(
  input: GeometryDocument,
  e: GridEdit,
  referenceAreaMm2?: number,
): GeometryDocument {
  validateGrid(e);
  const centre = geometryCentre(input),
    angle = (e.rotationDegrees * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const local = transformGeometry(input, {
      angle: -angle,
      translation: { x: -c * centre.x - s * centre.y, y: s * centre.x - c * centre.y },
    }),
    b = local.boundsMm;
  if (!b) throw new Error('Grid target has no bounds.');
  if (e.dimensionUnits === 'percent') {
    const width = b.max.x - b.min.x,
      height = b.max.y - b.min.y;
    // Re-enter with physical values so clipping, coverage and tolerances share the existing path.
    return advancedGrid(
      input,
      {
        ...e,
        dimensionUnits: 'mm',
        webXmm: (e.webXmm * width) / 100,
        webYmm: (e.webYmm * height) / 100,
        marginXmm: (e.marginXmm * width) / 100,
        marginYmm: (e.marginYmm * height) / 100,
        radiusMm: (e.radiusMm * Math.min(width, height)) / 100,
      },
      referenceAreaMm2,
    );
  }
  const w = (b.max.x - b.min.x - 2 * e.marginXmm - (e.columns - 1) * e.webXmm) / e.columns,
    h = (b.max.y - b.min.y - 2 * e.marginYmm - (e.rows - 1) * e.webYmm) / e.rows;
  if (Math.min(w, h) <= 1e-6 || e.radiusMm >= Math.min(w, h) / 2)
    throw new Error('Grid margins/webs leave no usable cells, or the radius does not fit.');
  const build = (factor: number) => {
    const cells = Array.from({ length: e.rows * e.columns }, (_, i) => {
      const x = b.min.x + e.marginXmm + w / 2 + (i % e.columns) * (w + e.webXmm),
        y = b.min.y + e.marginYmm + h / 2 + Math.floor(i / e.columns) * (h + e.webYmm);
      const cell = e.radiusMm
        ? roundedRectangle(w * factor, h * factor, e.radiusMm * factor)
        : resolveExposures([
            {
              polarity: 'dark',
              shape: {
                kind: 'rectangle',
                width: w * factor,
                height: h * factor,
                centre: { x: 0, y: 0 },
              },
            },
          ]);
      return {
        geometry: transformGeometry(cell, { angle: 0, translation: { x, y } }),
        polarity: 'dark' as const,
      };
    });
    const mask = combineArtwork(cells);
    const outside = combineArtwork([
      { geometry: mask, polarity: 'dark' },
      { geometry: local, polarity: 'clear' },
    ]);
    // Contained exact cells retain their circular arcs; a real intersection uses the bounded Boolean engine.
    return outside.contours.length
      ? combineArtwork([
          { geometry: mask, polarity: 'dark' },
          { geometry: outside, polarity: 'clear' },
        ])
      : mask;
  };
  let result = build(1);
  if (e.coverageReference === 'copper' && !(referenceAreaMm2 && referenceAreaMm2 > 0))
    throw new Error('Copper coverage requires a reviewed, explicitly paired reference.');
  if (e.coveragePercent !== null) {
    const denominator =
        e.coverageReference === 'copper' ? (referenceAreaMm2 as number) : input.areaMm2,
      target = (denominator * e.coveragePercent) / 100;
    const tolerance = Math.max(1e-5, denominator * 1e-6);
    if (target > result.areaMm2 + tolerance)
      throw new Error('Requested coverage exceeds the available clipped grid area.');
    let low = 0,
      high = 1;
    // Homothetic cells (including radii) are nested about fixed centres, so clipped area is monotone.
    for (
      let iteration = 0;
      iteration < 28 && Math.abs(result.areaMm2 - target) > tolerance;
      iteration++
    ) {
      const factor = (low + high) / 2;
      result = build(factor);
      if (result.areaMm2 < target) low = factor;
      else high = factor;
    }
    if (Math.abs(result.areaMm2 - target) > tolerance)
      throw new Error('Coverage solver did not converge within the geometry grid.');
  }
  if (!result.contours.length) throw new Error('Grid produces no material.');
  return transformGeometry(result, { angle, translation: centre });
}
// Actual component gaps are analytic boundary separations with a strict work cap; no neck-width claim.
interface GridMeasures {
  readonly windows: number;
  readonly minimumSpanMm: number | null;
  readonly minimumGapMm: number | null;
  readonly complete: boolean;
}
const measureCache = new WeakMap<GeometryDocument, GridMeasures>();
export function gridMeasures(geometry: GeometryDocument): GridMeasures {
  const previous = measureCache.get(geometry);
  if (previous) return previous;
  const result = Object.freeze(calculateGridMeasures(geometry));
  measureCache.set(geometry, result);
  return result;
}
function calculateGridMeasures(geometry: GeometryDocument): GridMeasures {
  // Material and its owned hole boundaries are extracted once per component, not once per pair.
  const items = selectionItems(geometry)
    .map((item) => ({
      bounds: item.bounds,
      edges: item.geometry.contours.flatMap(boundaryEdges),
    }))
    .sort((a, b) => a.bounds.min.x - b.bounds.min.x);
  let span = Infinity,
    gap = Infinity,
    work = 0;
  for (const item of items)
    span = Math.min(
      span,
      item.bounds.max.x - item.bounds.min.x,
      item.bounds.max.y - item.bounds.min.y,
    );
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i],
        b = items[j];
      if (!a || !b) continue;
      // Box separation is a lower bound on boundary distance. X sorting makes the first bound
      // monotone for later candidates; overlapping boxes (including islands in holes) stay eligible.
      // The allowance only admits extra work and never changes the exact distance calculation.
      if (b.bounds.min.x - a.bounds.max.x > gap + 1e-9) break;
      const dx = Math.max(0, a.bounds.min.x - b.bounds.max.x, b.bounds.min.x - a.bounds.max.x);
      const dy = Math.max(0, a.bounds.min.y - b.bounds.max.y, b.bounds.min.y - a.bounds.max.y);
      if (Math.hypot(dx, dy) > gap + 1e-9) continue;
      for (const ea of a.edges)
        for (const eb of b.edges) {
          if (++work > 200000)
            return {
              windows: items.length,
              minimumSpanMm: Number.isFinite(span) ? span : null,
              minimumGapMm: null,
              complete: false,
            };
          gap = Math.min(gap, closestEdges(ea, eb).distance);
        }
    }
  return {
    windows: items.length,
    minimumSpanMm: Number.isFinite(span) ? span : null,
    minimumGapMm: Number.isFinite(gap) ? gap : null,
    complete: true,
  };
}
