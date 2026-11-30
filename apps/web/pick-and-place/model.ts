import type { BoundsMm, PointMm } from '@gerber-studio/shared';

export const centroidLimits = {
  files: 8,
  rows: 5_000,
  columns: 128,
  fields: 16,
  fieldLength: 256,
  fileBytes: 8 * 1024 * 1024,
  coordinateMm: 1_000_000,
};

// Keep source positions when blank rows are dropped or a quoted field spans several lines.
export type CentroidSourceRow = { cells: string[]; line: number };

// Positions are world millimetres with Y up. Headings are anticlockwise from +X.
export interface Centroid {
  readonly designator: string;
  readonly position: PointMm;
  readonly angle: number | null;
  readonly fields: readonly { label: string; value: string }[];
}

export interface CentroidSet {
  readonly id: string;
  readonly name: string;
  readonly visible: boolean;
  readonly points: readonly Centroid[];
}

export const noCentroidSets: readonly CentroidSet[] = [];
export const normaliseHeading = (degrees: number) => ((degrees % 360) + 360) % 360;
export const validCentroidCoordinate = (value: number) =>
  Number.isFinite(value) && Math.abs(value) <= centroidLimits.coordinateMm;

export type CentroidSideFilter = 'both' | 'top' | 'bottom';

export const validPadRadius = (radius: number) => radius > 0 && validCentroidCoordinate(radius);

const normaliseSideLabel = (text: string) => text.toLowerCase().replace(/[^a-z]/g, '');
export const centroidSideHeaders = [
  'Side',
  'Layer',
  'Board Side',
  'PCB Layer',
  'PCB Side',
  'Mount Side',
  'Placement Side',
  'Component Layer',
] as const;
const sideHeaders = new Set(centroidSideHeaders.map(normaliseSideLabel));

// Side stays in the imported fields so saved projects also benefit from the filter.
export function matchesCentroidSide(point: Centroid, filter: CentroidSideFilter): boolean {
  if (filter === 'both') return true;
  for (const { label, value } of point.fields) {
    if (!sideHeaders.has(normaliseSideLabel(label))) continue;
    const name = normaliseSideLabel(value);
    if (/^(top(layer|side)?|front(layer|side)?|fcu|t|f)$/.test(name)) return filter === 'top';
    if (/^(bottom(layer|side)?|back(layer|side)?|bcu|b|bot)$/.test(name))
      return filter === 'bottom';
  }
  return false;
}

export function centroidBounds(points: readonly Centroid[]): BoundsMm | null {
  if (!points.length) return null;
  const min = { x: Infinity, y: Infinity },
    max = { x: -Infinity, y: -Infinity };
  for (const {
    position: { x, y },
  } of points) {
    min.x = Math.min(min.x, x);
    min.y = Math.min(min.y, y);
    max.x = Math.max(max.x, x);
    max.y = Math.max(max.y, y);
  }
  return { min, max };
}

// Single selection uses a row index, which survives alignment. Multiple selection groups by name.
export type DesignatorLocatorKey = number | string;

// Resolve against the current file positions so locator marks follow alignment edits.
export function locateDesignators(
  set: CentroidSet,
  keys: ReadonlySet<DesignatorLocatorKey>,
  side: CentroidSideFilter,
): readonly Centroid[] {
  return set.points.filter(
    (point, index) =>
      (keys.has(index) || keys.has(point.designator.toUpperCase())) &&
      matchesCentroidSide(point, side),
  );
}
