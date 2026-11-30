import { boundaryEdges, type GeometryDocument, selectionItems } from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';

export interface StencilReleaseSettings {
  readonly thicknessMm: number;
  readonly minimumAreaRatio: number;
}
export interface StencilReleaseRow {
  readonly id: string;
  readonly centre: PointMm;
  readonly areaMm2: number;
  readonly perimeterMm: number;
  readonly wallAreaMm2: number;
  readonly volumeMm3: number;
  readonly areaRatio: number;
  readonly ratioRange: readonly [number, number] | null;
  readonly status: 'within limit' | 'below limit' | 'uncertain' | 'unverified';
}
export interface StencilReleaseReport {
  readonly rows: readonly StencilReleaseRow[];
  readonly totalVolumeMm3: number;
  readonly minimumAreaRatio: number | null;
  readonly note: string;
}
export function validateStencilRelease(settings: StencilReleaseSettings) {
  if (
    !Number.isFinite(settings.thicknessMm) ||
    settings.thicknessMm <= 0 ||
    settings.thicknessMm > 10
  )
    throw new Error('Foil thickness must be above 0 and at most 10 mm.');
  if (
    !Number.isFinite(settings.minimumAreaRatio) ||
    settings.minimumAreaRatio < 0 ||
    settings.minimumAreaRatio > 100
  )
    throw new Error('Minimum area ratio must be from 0 to 100.');
}

// Straight-wall area ratio A/(P*t) includes every owned hole wall; nominal volume A*t assumes filled openings.
// Independent square/circle expectations and Indium's opening-area/wall-area definition are recorded in M16.
export function analyseStencilRelease(
  document: GeometryDocument,
  settings: StencilReleaseSettings,
): StencilReleaseReport {
  validateStencilRelease(settings);
  const items = selectionItems(document);
  if (!items.length) throw new Error('Layer contains no stencil openings.');
  if (items.length > 10000) throw new Error('Release analysis exceeds 10000 openings.');
  let edges = 0;
  const rows = items.map((item): StencilReleaseRow => {
    const count = item.geometry.contours.reduce((n, c) => n + boundaryEdges(c).length, 0);
    edges += count;
    if (edges > 200000) throw new Error('Release analysis exceeds 200000 boundaries.');
    const area = item.geometry.areaMm2,
      perimeter = item.perimeter,
      wall = perimeter * settings.thicknessMm;
    if (!(area > 0) || !(wall > 0)) throw new Error('Opening has degenerate area or perimeter.');
    const ratio = area / wall;
    let range: readonly [number, number] | null = null;
    if (!item.geometry.approximated) {
      // Exact boundary coordinates still carry the 1 nm grid allowance. Conservative fixed-boundary perturbations
      // bound area by a tubular neighbourhood and perimeter by endpoint/circular-radius uncertainty.
      const epsilon = item.uncertaintyMm;
      const areaError = perimeter * epsilon + count * Math.PI * epsilon ** 2;
      const perimeterError = item.geometry.contours.reduce((sum, contour) => {
        if (contour.kind === 'circle') return sum + 2 * Math.PI * epsilon;
        return (
          sum +
          boundaryEdges(contour).reduce((total, edge) => {
            // At fixed bulge, arc length is chord length times θ/(2 sin(θ/2)); major arcs amplify endpoint error.
            const factor = edge.arc
              ? Math.abs(edge.arc.sweep) / (2 * Math.abs(Math.sin(edge.arc.sweep / 2)))
              : 1;
            return total + 2 * epsilon * factor;
          }, 0)
        );
      }, 0);
      if (perimeter > perimeterError)
        range = [
          Math.max(0, area - areaError) / ((perimeter + perimeterError) * settings.thicknessMm),
          (area + areaError) / ((perimeter - perimeterError) * settings.thicknessMm),
        ];
    }
    // Hausdorff boundary error alone cannot bound an arbitrary sampled perimeter; never invent a verified range.
    const status = !range
      ? 'unverified'
      : range[1] < settings.minimumAreaRatio
        ? 'below limit'
        : range[0] < settings.minimumAreaRatio
          ? 'uncertain'
          : 'within limit';
    return {
      id: item.id,
      centre: item.centre,
      areaMm2: area,
      perimeterMm: perimeter,
      wallAreaMm2: wall,
      volumeMm3: area * settings.thicknessMm,
      areaRatio: ratio,
      ratioRange: range,
      status,
    };
  });
  return {
    rows,
    totalVolumeMm3: rows.reduce((sum, row) => sum + row.volumeMm3, 0),
    minimumAreaRatio: rows.reduce((minimum, row) => Math.min(minimum, row.areaRatio), Infinity),
    note: 'Straight walls and uniform entered thickness. Nominal filled-opening volume is not deposited paste volume or a release-efficiency prediction. Approximated boundaries have unverified ratio bounds.',
  };
}
