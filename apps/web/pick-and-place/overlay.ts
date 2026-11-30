import type { PointMm } from '@gerber-studio/shared';
import { type Camera, type Viewport, worldToScreen } from '../viewer/camera';
import {
  type Centroid,
  type CentroidSet,
  type CentroidSideFilter,
  matchesCentroidSide,
} from './model';

export interface CentroidHit {
  readonly set: CentroidSet;
  readonly point: Centroid;
}

export const centroidHitRadius = 8;
export type CentroidEmphasis = 'selected' | 'flash' | 'hover';

export function hitCentroid(
  sets: readonly CentroidSet[],
  position: PointMm,
  tolerance: number,
  { onlySet, side = 'both' }: { onlySet?: CentroidSet | undefined; side?: CentroidSideFilter } = {},
): CentroidHit | null {
  let hit: CentroidHit | null = null;
  let distance = tolerance ** 2;
  for (const set of sets) {
    if (!set.visible || (onlySet && set !== onlySet)) continue;
    for (const point of set.points) {
      if (!matchesCentroidSide(point, side)) continue;
      const next = (point.position.x - position.x) ** 2 + (point.position.y - position.y) ** 2;
      if (next > distance) continue;
      hit = { set, point };
      distance = next;
    }
  }
  return hit;
}

// Draw at screen scale so labels, arrows and hit targets stay usable at any zoom.
export function drawCentroids(
  context: CanvasRenderingContext2D,
  sets: readonly CentroidSet[],
  camera: Camera,
  viewport: Viewport,
  {
    showAngles,
    designatorsOnly = false,
    side = 'both',
    preview,
    highlights,
  }: {
    showAngles: boolean;
    designatorsOnly?: boolean;
    side?: CentroidSideFilter;
    preview?: { set: CentroidSet; points: readonly Centroid[] } | undefined;
    highlights?: ReadonlyMap<Centroid, CentroidEmphasis>;
  },
) {
  if (!sets.some(({ visible }) => visible)) return;
  context.save();
  context.font = '11px sans-serif';
  context.lineJoin = 'round';
  context.textAlign = designatorsOnly ? 'center' : 'left';
  context.textBaseline = designatorsOnly ? 'middle' : 'alphabetic';
  for (const set of sets) {
    if (!set.visible) continue;
    const moving = preview?.set === set;
    const colour = moving ? '#ffd166' : '#68efff';
    for (const point of moving ? preview.points : set.points) {
      // A highlighted location gets one centred label in its locator ring.
      if (highlights?.has(point)) continue;
      if (!matchesCentroidSide(point, side)) continue;
      const { position, designator, angle } = point;
      const { x, y } = worldToScreen(position, camera, viewport);
      if (x < -20 || x > viewport.width + 20 || y < -20 || y > viewport.height + 20) continue;
      if (!designatorsOnly) {
        context.beginPath();
        context.arc(x, y, 3, 0, 2 * Math.PI);
        if (showAngles && angle !== null) {
          // Canvas Y reverses world Y, so positive angles still turn anticlockwise on screen.
          const heading = (-angle * Math.PI) / 180;
          const tipX = x + 16 * Math.cos(heading),
            tipY = y + 16 * Math.sin(heading);
          context.moveTo(x, y);
          context.lineTo(tipX, tipY);
          for (const wing of [-0.53, 0.53]) {
            context.moveTo(tipX, tipY);
            context.lineTo(
              tipX - 5 * Math.cos(heading + wing),
              tipY - 5 * Math.sin(heading + wing),
            );
          }
        }
        context.strokeStyle = '#101820';
        context.lineWidth = 4;
        context.stroke();
        context.strokeStyle = colour;
        context.lineWidth = 1.5;
        context.stroke();
      }
      const labelX = designatorsOnly ? x : x + 7;
      const labelY = designatorsOnly ? y : y - 5;
      context.strokeStyle = '#101820';
      context.lineWidth = 3;
      context.strokeText?.(designator, labelX, labelY);
      context.fillStyle = colour;
      context.fillText?.(designator, labelX, labelY);
    }
  }
  context.restore();
}

// The search radius is a world distance. Convert it with the same camera as the centroid positions.
export function drawPadRadius(
  context: CanvasRenderingContext2D,
  positions: readonly PointMm[],
  radius: number,
  camera: Camera,
  viewport: Viewport,
) {
  if (!positions.length) return;
  const pixels = radius * camera.pixelsPerMm;
  context.save();
  context.globalAlpha = 0.8;
  context.strokeStyle = '#68efff';
  context.lineWidth = 1;
  context.beginPath();
  for (const position of positions) {
    const { x, y } = worldToScreen(position, camera, viewport);
    context.moveTo(x + pixels, y);
    context.arc(x, y, pixels, 0, 2 * Math.PI);
  }
  context.stroke();
  context.restore();
}

// Locator rings stay screen-sized. A single bright pulse leaves a steady mark on each selection.
// Hover takes precedence when the same centroid is also selected.
export function drawLocatedCentroids(
  context: CanvasRenderingContext2D,
  highlights: ReadonlyMap<Centroid, CentroidEmphasis>,
  camera: Camera,
  viewport: Viewport,
) {
  if (!highlights.size) return;
  context.save();
  context.font = '11px sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const labels = [];
  for (const [{ position, designator }, emphasis] of highlights) {
    const { x, y } = worldToScreen(position, camera, viewport);
    const text = context.measureText(designator);
    // Fit the corners of the ink bounds inside the circle, with room for padding and the stroke.
    const halfWidth = Math.max(
      text.width / 2,
      text.actualBoundingBoxLeft || 0,
      text.actualBoundingBoxRight || 0,
    );
    const halfHeight = Math.max(
      6,
      Math.abs(text.actualBoundingBoxAscent || 0),
      Math.abs(text.actualBoundingBoxDescent || 0),
    );
    const inset = emphasis === 'flash' ? 8 : emphasis === 'hover' ? 6 : 4;
    const radius = Math.ceil(Math.hypot(halfWidth, halfHeight)) + inset;
    const colour = emphasis === 'hover' ? '#8ee1bf' : '#ffd166';
    context.beginPath();
    context.arc(x, y, radius, 0, 2 * Math.PI);
    // Tint the artwork beneath the ring while keeping the outline and text opaque.
    context.fillStyle = 'rgba(16, 24, 32, 0.35)';
    context.fill();
    context.strokeStyle = '#101820';
    context.lineWidth = 5;
    context.stroke();
    context.strokeStyle = colour;
    context.lineWidth = emphasis === 'flash' ? 3 : emphasis === 'hover' ? 2 : 1.5;
    context.stroke();
    labels.push({ designator, x, y, colour });
  }
  // Paint all labels above the rings, including where neighbouring outlines cross.
  context.strokeStyle = '#101820';
  context.lineWidth = 2;
  for (const { designator, x, y, colour } of labels) {
    context.strokeText?.(designator, x, y);
    context.fillStyle = colour;
    context.fillText(designator, x, y);
  }
  context.restore();
}
