import { unionBounds } from '@gerber-studio/geometry';
import type { BoardLayer, BoundsMm } from '@gerber-studio/shared';
import { type Centroid, validCentroidCoordinate } from './model';

// One mil is one thousandth of an international inch. All downstream positions are in mm.
export const millimetresPerCentroidUnit = { mm: 1, in: 25.4, mil: 0.0254, um: 0.001 } as const;
export type CentroidUnit = keyof typeof millimetresPerCentroidUnit;
export const centroidUnitOptions = ['mm', 'in', 'mil', 'um'] as const;

export const centroidUnitNames = {
  mm: 'Millimetres (mm)',
  in: 'Inches (in)',
  mil: 'Mils (mil)',
  um: 'Microns (µm)',
};

// Exports use ASCII u, the micro sign or Greek mu for the same SI prefix.
const micronPattern = '[uµμ]m|microns?|micromet(?:re|er)s?';
const micronUnit = new RegExp(`^(?:${micronPattern})$`, 'i');
export const centroidUnitPattern = `mm|mils?|thou|inches|inch|in|${micronPattern}`;

export function parseCentroidUnit(label: string | undefined): CentroidUnit | null {
  if (!label) return null;
  if (/^mm$/i.test(label)) return 'mm';
  if (/^(?:mils?|thou)$/i.test(label)) return 'mil';
  if (micronUnit.test(label)) return 'um';
  return /^in(?:ch(?:es)?)?$/i.test(label) ? 'in' : null;
}

// Retain the imported positions in memory until alignment changes the coordinate frame.
// Every adjustment starts from these positions, so switching units never compounds rounding.
export interface CentroidUnitSource {
  readonly points: readonly Centroid[];
  readonly declaredUnit: CentroidUnit | null;
  readonly chosenUnit: CentroidUnit | null;
}

const unitCorrection = (from: CentroidUnit, to: CentroidUnit) =>
  millimetresPerCentroidUnit[to] / millimetresPerCentroidUnit[from];

export function convertCentroidUnits(
  points: readonly Centroid[],
  unit: CentroidUnit,
  importedAs: CentroidUnit = 'mm',
): readonly Centroid[] | null {
  if (unit === importedAs) return points;
  const factor = unitCorrection(importedAs, unit);
  const converted: Centroid[] = [];
  for (const point of points) {
    const position = { x: point.position.x * factor, y: point.position.y * factor };
    if (!validCentroidCoordinate(position.x) || !validCentroidCoordinate(position.y)) return null;
    converted.push({ ...point, position });
  }
  return converted;
}

// Use resolved world-mm bounds from Gerber sources, regardless of layer visibility.
export function centroidGerberBounds(layers: readonly BoardLayer<unknown>[]): BoundsMm | null {
  return unionBounds(
    layers
      .filter(
        (layer) =>
          layer.state === 'ready' &&
          (layer.sourceFormat === undefined || layer.sourceFormat === 'gerber') &&
          layer.sourceUnits !== null &&
          layer.source.length > 0,
      )
      .map(({ boundsMm }) => boundsMm),
  );
}

// Conservative bounds check. A translation alone cannot change the span, and a single point
// gives no scale evidence. Compare in the original frame so a conversion must also fit the board.
export function suggestCentroidUnit(
  positions: BoundsMm | null,
  board: BoundsMm | null,
  importedAs: CentroidUnit = 'mm',
): CentroidUnit | null {
  if (!positions || !board) return null;
  const width = board.max.x - board.min.x;
  const height = board.max.y - board.min.y;
  if (width <= 0 || height <= 0) return null;
  const span = Math.max(
    (positions.max.x - positions.min.x) / width,
    (positions.max.y - positions.min.y) / height,
  );

  // Allow a small margin for centroids near the edge of a partial Gerber layer.
  const fits = (axis: 'x' | 'y', margin: number, factor: number) =>
    positions.min[axis] * factor >= board.min[axis] - margin &&
    positions.max[axis] * factor <= board.max[axis] + margin;
  for (const unit of centroidUnitOptions) {
    if (unit === importedAs) continue;
    const factor = unitCorrection(importedAs, unit);
    const correctedSpan = span * factor;

    // An inch file can look like a small cluster even inside the board. Require substantial
    // coverage after enlarging to reduce false positives for legitimate millimetre clusters.
    const plausible =
      factor > 1 ? span <= 0.05 && correctedSpan >= 0.45 : span >= 3 && correctedSpan >= 0.15;
    if (plausible && fits('x', width * 0.1, factor) && fits('y', height * 0.1, factor)) return unit;
  }
  return null;
}
