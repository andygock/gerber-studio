import {
  type Centroid,
  type CentroidSet,
  type CentroidSourceRow,
  centroidLimits,
} from '@gerber-studio/project/project/centroids';
import type { BoundsMm } from '@gerber-studio/shared';

export { type Centroid, type CentroidSet, type CentroidSourceRow, centroidLimits };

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
