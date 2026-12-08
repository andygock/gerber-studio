import {
  boundaryEdges,
  type GeometryDocument,
  INTEGER_SCALE,
  resolveExposures,
  selectionItems,
} from '@gerber-studio/geometry';
import { closestEdges } from '../geometry/clearance.js';
import { combineArtwork, geometryCentre, transformGeometry } from './replacement.js';
import { roundedRectangle } from './stencil-primitives.js';
import { type MixedUnits, mixedLength, validateMixedUnits } from './stencil-units.js';

export const gridLengths = ['marginXmm', 'marginYmm', 'webXmm', 'webYmm', 'radiusMm'] as const;
export type GridLength = (typeof gridLengths)[number];

// Margins bound the grid's local field; clipping still honours every actual hole and concavity.
export interface GridEdit {
  readonly kind: 'grid';
  // Percent webs/margins use the rotated original field axes; radius uses its shorter side.
  readonly dimensionUnits?: 'percent' | 'mm';
  readonly mixedUnits?: MixedUnits<GridLength>;
  readonly rows: number;
  readonly columns: number;
  readonly webXmm: number;
  readonly webYmm: number;
  readonly marginXmm: number;
  readonly marginYmm: number;
  readonly radiusMm: number;
  readonly rotationDegrees: number;
  readonly coveragePercent: number | null;
  // With one automatic dimension, all other settings stay fixed during the fit.
  readonly coverageSolve?: GridLength;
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

// Share count limits with the editor's increment buttons independently of dimensional validation.
export function validGridCounts(rows: number, columns: number): boolean {
  return (
    [rows, columns].every((count) => Number.isInteger(count) && count > 0 && count <= 100) &&
    rows * columns <= 1000
  );
}

export function validateGrid(e: GridEdit): void {
  validateMixedUnits(e.mixedUnits, gridLengths);
  if (e.coverageSolve === 'webXmm' && e.columns === 1)
    throw new Error('Solving horizontal web requires at least two columns.');
  if (e.coverageSolve === 'webYmm' && e.rows === 1)
    throw new Error('Solving vertical web requires at least two rows.');
  if (
    (e.dimensionUnits !== undefined && !['percent', 'mm'].includes(e.dimensionUnits)) ||
    !validGridCounts(e.rows, e.columns) ||
    !gridLengths.every((key) => Number.isFinite(e[key]) && e[key] >= 0 && e[key] <= 1000) ||
    !Number.isFinite(e.rotationDegrees) ||
    (e.coverageSolve !== 'webXmm' &&
      e.columns > 1 &&
      e.webXmm <= 0 &&
      !(e.mixedUnits?.webXmm && e.mixedUnits.webXmm > 0)) ||
    (e.coverageSolve !== 'webYmm' &&
      e.rows > 1 &&
      e.webYmm <= 0 &&
      !(e.mixedUnits?.webYmm && e.mixedUnits.webYmm > 0)) ||
    !['original', 'copper'].includes(e.coverageReference) ||
    (e.coverageSolve !== undefined &&
      (!gridLengths.includes(e.coverageSolve) || e.coveragePercent === null)) ||
    (e.coveragePercent !== null &&
      (!Number.isFinite(e.coveragePercent) || e.coveragePercent <= 0 || e.coveragePercent > 100))
  )
    throw new Error('Invalid grid dimensions, webs, margins or coverage.');
}
// Keep editor unit conversion in the same rotated frame used to construct and clip cells.
export function gridField(input: GeometryDocument, rotationDegrees: number) {
  const centre = geometryCentre(input),
    angle = (rotationDegrees * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const local = transformGeometry(input, {
    angle: -angle,
    translation: { x: -c * centre.x - s * centre.y, y: s * centre.x - c * centre.y },
  });
  return { centre, angle, local };
}
// Dimensions of the fitted cells in grid-frame mm before clipping. Uniform reduction
// increases edge clearances and webs while keeping the original cell centres fixed.
export type GridFitDimensions = Readonly<Record<GridLength, number>> & {
  readonly cellWidth: number;
  readonly cellHeight: number;
};

const gridUnit = 1 / INTEGER_SCALE;
type GridDimensions = ReturnType<typeof gridDimensions>;

export function advancedGrid(
  input: GeometryDocument,
  edit: GridEdit,
  referenceAreaMm2?: number,
): GeometryDocument {
  return fitAdvancedGrid(input, edit, referenceAreaMm2).geometry;
}

export function fitAdvancedGrid(
  input: GeometryDocument,
  edit: GridEdit,
  referenceAreaMm2?: number,
): { geometry: GeometryDocument; dimensions: GridFitDimensions } {
  validateGrid(edit);
  const { centre, angle, local } = gridField(input, edit.rotationDegrees);
  const b = local.boundsMm;
  if (!b) throw new Error('Grid target has no bounds.');
  const key = edit.coverageSolve;
  const initial = gridDimensions(edit, b, key ? { [key]: 0 } : undefined);
  validateGrid(initial.edit);
  const build = ({ edit: e, cellWidth: w, cellHeight: h }: GridDimensions, factor: number) => {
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
  const coverage = edit.coveragePercent;
  const copperArea = referenceAreaMm2 ?? 0;
  if (
    coverage !== null &&
    edit.coverageReference === 'copper' &&
    !(Number.isFinite(copperArea) && copperArea > 0)
  )
    throw new Error('Copper coverage requires a reviewed, explicitly paired reference.');
  const denominator = edit.coverageReference === 'copper' ? copperArea : input.areaMm2;
  const target = coverage === null ? 0 : (denominator * coverage) / 100;
  const tolerance = Math.max(1e-5, denominator * 1e-6);
  const usable = ({ edit: e, cellWidth, cellHeight }: GridDimensions) => {
    const shortSide = Math.min(cellWidth, cellHeight);
    return shortSide > gridUnit && e.radiusMm < shortSide / 2;
  };

  if (!usable(initial))
    throw new Error('Grid margins/webs leave no usable cells, or the radius does not fit.');

  let fitted = initial;
  let factor = 1;
  let result: GeometryDocument;
  if (key) {
    const { edit: e, cellWidth, cellHeight } = initial;
    // Leave a coordinate grid unit above the minimum span so trial cells and their
    // tangent points remain admissible at the top of the search range.
    const minSpan = Math.max(gridUnit, 2 * e.radiusMm) + gridUnit;
    const freeX = e.columns * (cellWidth - minSpan);
    const freeY = e.rows * (cellHeight - minSpan);
    const limits: Record<GridLength, number> = {
      webXmm: freeX / (e.columns - 1),
      webYmm: freeY / (e.rows - 1),
      marginXmm: freeX / 2,
      marginYmm: freeY / 2,
      radiusMm: (Math.min(cellWidth, cellHeight) - gridUnit) / 2,
    };
    const low = key === 'webXmm' || key === 'webYmm' ? gridUnit : 0;
    const high = Math.min(1000, Math.max(low, limits[key]));
    const trial = (value: number) => {
      const dimensions = gridDimensions(edit, b, { [key]: value });
      const geometry = usable(dimensions) ? build(dimensions, 1) : undefined;
      return { value, dimensions, geometry, error: (geometry?.areaMm2 ?? 0) - target };
    };
    let lower = trial(low);
    let upper = trial(high);
    const matches = (candidate: ReturnType<typeof trial>) =>
      candidate.geometry?.contours.length && Math.abs(candidate.error) <= tolerance;
    let solution = matches(lower) ? lower : matches(upper) ? upper : undefined;
    const bracketed = () => Math.sign(lower.error) !== Math.sign(upper.error);
    const shiftsInterior =
      (key === 'marginXmm' && e.columns > 2) || (key === 'marginYmm' && e.rows > 2);

    // Web and radius trials produce nested masks. A margin can shift interior
    // cells across clipped material, so probe for a sign change on that axis.
    if (!solution && !bracketed() && shiftsInterior) {
      for (let i = 1; i < 16; i++) {
        const next = trial(low + ((high - low) * i) / 16);
        if (matches(next)) {
          solution = next;
          break;
        }
        if (Math.sign(lower.error) !== Math.sign(next.error)) {
          upper = next;
          break;
        }
        lower = next;
      }
    }
    if (!solution && !bracketed())
      throw new Error(
        'No match found for this target coverage with the other grid dimensions fixed.',
      );
    for (let i = 0; !solution && i < 32; i++) {
      const next = trial((lower.value + upper.value) / 2);
      if (matches(next)) solution = next;
      else if (Math.sign(lower.error) === Math.sign(next.error)) lower = next;
      else upper = next;
    }
    if (!solution?.geometry)
      throw new Error('Coverage solver did not converge within the geometry grid.');
    fitted = solution.dimensions;
    result = solution.geometry;
  } else {
    result = build(initial, 1);
    if (coverage !== null) {
      if (target > result.areaMm2 + tolerance)
        throw new Error('Requested coverage exceeds the available clipped grid area.');
      let low = 0,
        high = 1;
      // Homothetic cells and radii are nested about fixed centres, so clipped area is monotone.
      for (let i = 0; i < 28 && Math.abs(result.areaMm2 - target) > tolerance; i++) {
        factor = (low + high) / 2;
        result = build(initial, factor);
        if (result.areaMm2 < target) low = factor;
        else high = factor;
      }
      if (Math.abs(result.areaMm2 - target) > tolerance)
        throw new Error('Coverage solver did not converge within the geometry grid.');
    }
  }
  if (!result.contours.length) throw new Error('Grid produces no material.');

  const { edit: e, cellWidth, cellHeight } = fitted;
  const lostWidth = cellWidth * (1 - factor);
  const lostHeight = cellHeight * (1 - factor);
  return {
    geometry: transformGeometry(result, { angle, translation: centre }),
    dimensions: {
      cellWidth: cellWidth * factor,
      cellHeight: cellHeight * factor,
      marginXmm: e.marginXmm + lostWidth / 2,
      marginYmm: e.marginYmm + lostHeight / 2,
      webXmm: e.webXmm + (e.columns > 1 ? lostWidth : 0),
      webYmm: e.webYmm + (e.rows > 1 ? lostHeight : 0),
      radiusMm: e.radiusMm * factor,
    },
  };
}

// Nominal dimensions use grid-frame mm before clipping or the optional coverage reduction.
// The editor can also inspect incomplete input. Admission remains in advancedGrid.
export function gridDimensions(
  edit: GridEdit,
  bounds: NonNullable<GeometryDocument['boundsMm']>,
  overrides?: Partial<Record<GridLength, number>>,
) {
  const { mixedUnits, ...grid } = edit;
  const width = bounds.max.x - bounds.min.x,
    height = bounds.max.y - bounds.min.y;
  const length = (key: GridLength, span: number) =>
    overrides?.[key] ??
    mixedLength(grid[key], mixedUnits?.[key], grid.dimensionUnits === 'percent', span);
  const resolved: GridEdit = {
    ...grid,
    dimensionUnits: 'mm',
    webXmm: length('webXmm', width),
    webYmm: length('webYmm', height),
    marginXmm: length('marginXmm', width),
    marginYmm: length('marginYmm', height),
    radiusMm: length('radiusMm', Math.min(width, height)),
  };
  return {
    edit: resolved,
    cellWidth:
      (width - 2 * resolved.marginXmm - (grid.columns - 1) * resolved.webXmm) / grid.columns,
    cellHeight: (height - 2 * resolved.marginYmm - (grid.rows - 1) * resolved.webYmm) / grid.rows,
  };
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
