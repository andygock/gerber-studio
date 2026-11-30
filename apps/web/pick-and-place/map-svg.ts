import { contourPath } from '@gerber-studio/exporter-svg';
import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer, PointMm } from '@gerber-studio/shared';
import {
  defaultMapLeaderLayout,
  fitCentroidMap,
  layoutCentroidMap,
  type MapLeaderLayout,
  minimumMapHeight,
} from './leader-map';
import { mapRouteObstacles } from './leader-routing';
import { mapTitle, printMapFrame } from './map-print';
import type { Centroid, CentroidSideFilter } from './model';

// Source filenames, layer names and designators are untrusted XML text.
const xmlText = (value: string) =>
  value
    .replace(/[^\t\r\n\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

function boardArtwork(layers: readonly BoardLayer<GeometryDocument>[]) {
  return layers
    .map((layer) => {
      const geometry = layer.geometry;
      if (!geometry) return '';
      const contours = geometry.contours.map(contourPath).join(' ');
      const guides = geometry.previewHairlines
        ?.map(({ start, end }) => `M ${start.x} ${start.y} L ${end.x} ${end.y}`)
        .join(' ');
      // Stroke both material and hole boundaries with a consistent print width.
      const path = [contours, guides].filter(Boolean).join(' ');
      return `<g><title>${xmlText(layer.displayName)}</title>${path ? `<path d="${path}" vector-effect="non-scaling-stroke"/>` : ''}</g>`;
    })
    .join('');
}

// A reference map is framed independently of the current camera and carries all selected leaders.
export function exportCentroidMapSvg(
  layers: readonly BoardLayer<GeometryDocument>[],
  points: readonly Centroid[],
  sourceName: string,
  side: CentroidSideFilter,
  layout: MapLeaderLayout = defaultMapLeaderLayout,
): string {
  const { visibleLayers, extent, outline } = printMapFrame(layers, points);
  // Allow for fallback font advances because standalone SVG cannot measure text on export.
  const labelWidth = points.reduce(
    (width, point) => Math.max(width, point.designator.length * 14),
    20,
  );
  const gutter = Math.max(100, labelWidth + 36);
  const viewport = {
    width: Math.max(800 + 2 * gutter, 4 * gutter),
    height: Math.max(640, minimumMapHeight(points.length)),
  };
  const camera = fitCentroidMap(extent, viewport, gutter);
  const { callouts, omitted } = layoutCentroidMap(
    new Map(points.map((point) => [point, 'selected' as const])),
    outline,
    camera,
    viewport,
    mapRouteObstacles(visibleLayers),
    labelWidth,
    layout,
  );
  if (omitted) throw new Error('The map could not lay out every selected designator.');
  const coordinates = (vertices: readonly PointMm[]) =>
    vertices.map(({ x, y }) => `${x},${y}`).join(' ');
  const leaders = callouts
    .map(
      ({ leader, arrow, label, labelPosition, labelAlign }) =>
        `<g><polyline points="${coordinates(leader)}"/><polygon points="${coordinates(arrow)}"/><text x="${labelPosition.x}" y="${labelPosition.y}" text-anchor="${{ left: 'start', center: 'middle', right: 'end' }[labelAlign]}" stroke="none" fill="#000">${xmlText(label)}</text></g>`,
    )
    .join('');
  const scale = camera.pixelsPerMm;
  const transform = `translate(${viewport.width / 2 - camera.centre.x * scale},${viewport.height / 2 + camera.centre.y * scale}) scale(${scale},${-scale})`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${viewport.width}" height="${viewport.height}" viewBox="0 0 ${viewport.width} ${viewport.height}"><title>${xmlText(mapTitle(sourceName, side))}</title><rect width="100%" height="100%" fill="#fff"/><g transform="${transform}" fill="none" stroke="#000" stroke-width="0.75" stroke-linejoin="round">${boardArtwork(visibleLayers)}</g><g font-family="sans-serif" font-size="11" dominant-baseline="central" fill="none" stroke="#000" stroke-linejoin="round">${leaders}</g></svg>\n`;
}
