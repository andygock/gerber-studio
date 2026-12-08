import {
  GEOMETRY_GRID_MM,
  type GeometryDocument,
  type SelectionItem,
  scaledCoordinate,
  selectionItems,
} from '@gerber-studio/geometry';
import { gerberAnchors } from '@gerber-studio/project/artwork/gerber-anchors';
import type { PointMm } from '@gerber-studio/shared';
import { type Layer, measurements, stencilEligibility } from './measurements.js';
import type { ApertureFilters } from './schema.js';

export function apertureGeometry(layer: Layer) {
  const reason = stencilEligibility(layer);
  if (reason || !layer.geometry) throw new Error(reason ?? 'The layer has no geometry.');
  return layer.geometry;
}

function apertureShape({ geometry }: SelectionItem): 'circle' | 'rectangle' | 'other' {
  const outer = geometry.contours[0];
  if (outer?.kind === 'circle') return 'circle';
  if (
    !outer ||
    outer.approximated ||
    outer.vertices.length !== 4 ||
    outer.vertices.some((v) => v[2])
  )
    return 'other';
  const [a, b, c, d] = outer.vertices;
  if (!a || !b || !c || !d) return 'other';
  const ux = b[0] - a[0],
    uy = b[1] - a[1];
  const vx = d[0] - a[0],
    vy = d[1] - a[1];
  // Quantised rotated corners can differ by a grid unit. Check both closure and the right angle.
  const tolerance = 2 * GEOMETRY_GRID_MM;
  const u = Math.hypot(ux, uy),
    v = Math.hypot(vx, vy);
  return u > tolerance &&
    v > tolerance &&
    Math.hypot(c[0] - b[0] - vx, c[1] - b[1] - vy) <= tolerance &&
    Math.abs(ux * vx + uy * vy) <= tolerance * (u + v)
    ? 'rectangle'
    : 'other';
}

export function inspectApertures(layer: Layer, offset: number) {
  const items = selectionItems(apertureGeometry(layer));
  const end = Math.min(offset + 50, items.length);
  return {
    layerId: layer.id,
    total: items.length,
    nextOffset: end < items.length ? end : null,
    items: items.slice(offset, end).map(({ id, geometry }) => ({ id, ...measurements(geometry) })),
  };
}

function apertureDcodes(geometry: GeometryDocument) {
  const pointKey = ({ x, y }: PointMm) => `${scaledCoordinate(x)}:${scaledCoordinate(y)}`;
  const codes = new Map<string, number | null>();
  // The anchor resolver can merge coincident equivalent pads for placement. D-code search needs
  // a unique source code even when two definitions share the same datum and boundary.
  for (const { polarity, metadata } of geometry.sourceOperations ?? []) {
    const point = metadata.flash?.origin ?? metadata.blockFlashOrigin;
    if (polarity !== 'dark' || !point || metadata.aperture === null) continue;
    const key = pointKey(point);
    const existing = codes.get(key);
    codes.set(
      key,
      existing === undefined || existing === metadata.aperture ? metadata.aperture : null,
    );
  }
  return new Map<string, number>(
    gerberAnchors(geometry).flatMap(({ contour, point, provenance, custom }) => {
      if (custom || provenance?.nonFlash) return [];
      const dcode = codes.get(pointKey(point));
      return dcode && (!provenance || dcode === provenance.aperture)
        ? [[`item-${contour}`, dcode] as const]
        : [];
    }),
  );
}

export function findApertures(layer: Layer, filters: ApertureFilters, offset: number) {
  const geometry = apertureGeometry(layer);
  const provenance = apertureDcodes(geometry);
  const inRange = (value: number, range: { min: number; max: number } | undefined) =>
    !range || (value >= range.min && value <= range.max);
  let total = 0;
  const items = [];
  for (const item of selectionItems(geometry)) {
    const { min, max } = item.bounds;
    const widthMm = max.x - min.x,
      heightMm = max.y - min.y;
    const dcode = provenance.get(item.id) ?? null;
    if (
      !inRange(widthMm, filters.widthMm) ||
      !inRange(heightMm, filters.heightMm) ||
      !inRange(item.geometry.areaMm2, filters.areaMm2) ||
      (filters.dcode !== undefined && filters.dcode !== dcode)
    )
      continue;
    const shape = apertureShape(item);
    if (filters.shape && shape !== filters.shape) continue;
    if (total >= offset && items.length < 50)
      items.push({ id: item.id, widthMm, heightMm, shape, dcode, ...measurements(item.geometry) });
    total++;
  }
  const end = offset + items.length;
  return { layerId: layer.id, total, nextOffset: end < total ? end : null, items };
}
