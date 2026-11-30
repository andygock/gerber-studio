import { type GeometryDocument, unionBounds } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import {
  defaultMapLeaderLayout,
  fitCentroidMap,
  layoutCentroidMap,
  type MapLeaderLayout,
  mapCalloutCapacity,
} from './leader-map';
import { mapArtworkBounds, mapRouteObstacles } from './leader-routing';
import { defaultMapPdfArrowheads, type MapPdfOptions } from './map-pdf-options';
import { type Centroid, type CentroidSideFilter, centroidBounds } from './model';

export function printMapFrame(
  layers: readonly BoardLayer<GeometryDocument>[],
  points: readonly Centroid[],
) {
  const locatedBounds = centroidBounds(points);
  if (!locatedBounds) throw new Error('Select designators to export a map.');
  const visibleLayers = layers.filter(
    (layer) => layer.visible && layer.geometry && layer.opacity > 0,
  );
  const artworkBounds = mapArtworkBounds(visibleLayers);
  return {
    visibleLayers,
    extent: unionBounds([artworkBounds, locatedBounds]) ?? locatedBounds,
    outline: artworkBounds ?? locatedBounds,
  };
}

export const mapTitle = (sourceName: string, side: CentroidSideFilter) =>
  `${sourceName} — ${side === 'both' ? 'both sides' : side} centroid map`;

export async function exportCentroidMapPdf(
  layers: readonly BoardLayer<GeometryDocument>[],
  points: readonly Centroid[],
  sourceName: string,
  side: CentroidSideFilter,
  { strokeWidthMm, arrowheads = defaultMapPdfArrowheads }: MapPdfOptions = {},
  layout: MapLeaderLayout = defaultMapLeaderLayout,
): Promise<Uint8Array> {
  if (
    !Number.isFinite(arrowheads.sizePercent) ||
    arrowheads.sizePercent < 1 ||
    arrowheads.sizePercent > 100
  )
    throw new Error('PDF arrowhead size must be between 1% and 100%.');
  const arrowScale = arrowheads.sizePercent / 100;
  const { exportPdfOutlineMap, PDF_POINTS_PER_MM } = await import('@gerber-studio/exporter-pdf');
  const { visibleLayers, extent, outline } = printMapFrame(layers, points);
  const page = { width: 297 * PDF_POINTS_PER_MM, height: 210 * PDF_POINTS_PER_MM, margin: 24 };
  const viewport = { width: page.width - 2 * page.margin, height: page.height - 2 * page.margin };
  // Reserve paper for the longest designator. Short reference labels leave
  // more of a landscape sheet available for pad detail and escape channels.
  const gutter = points.reduce(
    (width, point) => Math.max(width, 32 + point.designator.length * 10),
    54,
  );
  const camera = fitCentroidMap(extent, viewport, gutter);
  const capacity = mapCalloutCapacity(viewport.height);
  const obstacles = mapRouteObstacles(visibleLayers);
  // Keep the same board frame on every A4 sheet and paginate using the guaranteed side capacity.
  const sheets = [];
  for (let start = 0; start < points.length; start += capacity) {
    const { callouts, omitted } = layoutCentroidMap(
      new Map(points.slice(start, start + capacity).map((point) => [point, 'selected' as const])),
      outline,
      camera,
      viewport,
      obstacles,
      undefined,
      layout,
    );
    if (omitted) throw new Error('The PDF map could not lay out every designator.');
    sheets.push(
      callouts.map((callout) => {
        const [tip, left, right] = callout.arrow;
        const [base, elbow, end] = callout.leader;
        // Scale the wings and shaft junction about the exact centroid, keeping routing unchanged.
        const scale = (point: typeof tip) => ({
          x: tip.x + (point.x - tip.x) * arrowScale,
          y: tip.y + (point.y - tip.y) * arrowScale,
        });
        return {
          ...callout,
          leader: [arrowheads.visible ? scale(base) : tip, elbow, end] as const,
          arrow: arrowheads.visible ? ([tip, scale(left), scale(right)] as const) : null,
        };
      }),
    );
  }
  return exportPdfOutlineMap(visibleLayers, {
    page,
    ...(strokeWidthMm === undefined ? {} : { strokeWidthMm }),
    camera: { centre: camera.centre, pointsPerMm: camera.pixelsPerMm },
    sheets,
    title: mapTitle(sourceName, side),
  });
}
