import {
  boundaryEdges,
  edgePoint,
  type GeometryDocument,
  selectionItems,
} from '@gerber-studio/geometry';
import { drawGeometry } from '@gerber-studio/renderer';
import type { PointMm } from '@gerber-studio/shared';
import { useEffect, useRef } from 'react';
import { nearestPoint } from '../viewer/measurements';
import styles from './ReplacementPanel.module.css';

// Local Y-up DXF view; screen fitting changes only the camera, never the pattern's physical scale or origin.
export function PatternPreview({
  geometry,
  onPoint,
  anchors,
}: {
  geometry: GeometryDocument;
  onPoint: (point: PointMm) => void;
  anchors: readonly PointMm[];
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    bounds = geometry.boundsMm;
  const width = 240,
    height = 160;
  const scale = bounds
    ? Math.min(
        (width - 20) / (bounds.max.x - bounds.min.x),
        (height - 20) / (bounds.max.y - bounds.min.y),
      )
    : 1;
  const centre = bounds
    ? { x: (bounds.min.x + bounds.max.x) / 2, y: (bounds.min.y + bounds.max.y) / 2 }
    : { x: 0, y: 0 };
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, width, height);
    context.setTransform(
      scale,
      0,
      0,
      -scale,
      width / 2 - centre.x * scale,
      height / 2 + centre.y * scale,
    );
    drawGeometry(context, geometry, '#8ee1bf');
    context.strokeStyle = '#ffd166';
    // Convert marker sizes from screen pixels to world units so anchor feedback stays readable at any fit scale.
    context.lineWidth = 1.5 / scale;
    for (const p of anchors) {
      context.beginPath();
      context.arc(p.x, p.y, 4 / scale, 0, 2 * Math.PI);
      context.stroke();
    }
  }, [geometry, anchors, centre.x, centre.y, scale]);
  return (
    <canvas
      ref={canvas}
      className={styles.preview}
      width={width}
      height={height}
      aria-label="DXF pattern preview"
      role="img"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        // CSS can resize the canvas; map through its backing dimensions before converting to physical millimetres.
        const rect = event.currentTarget.getBoundingClientRect();
        const p = {
          x: centre.x + (((event.clientX - rect.left) * width) / rect.width - width / 2) / scale,
          y: centre.y - (((event.clientY - rect.top) * height) / rect.height - height / 2) / scale,
        };
        // Share analytic boundary/centre snapping with the board so curved anchors do not depend on display pixels.
        const candidates = [
          ...selectionItems(geometry).map((item) => item.centre),
          ...geometry.contours.flatMap((contour) =>
            boundaryEdges(contour).flatMap((edge) => [
              edge.start,
              edge.end,
              edgePoint(edge, 0.5),
              nearestPoint(p, edge),
            ]),
          ),
        ];
        let best = p,
          distance = 8 / scale;
        for (const point of candidates) {
          const d = Math.hypot(point.x - p.x, point.y - p.y);
          if (d < distance) {
            best = point;
            distance = d;
          }
        }
        onPoint(best);
      }}
    />
  );
}
