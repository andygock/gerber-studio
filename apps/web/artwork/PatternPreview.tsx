import {
  boundaryEdges,
  edgePoint,
  type GeometryDocument,
  selectionItems,
} from '@gerber-studio/geometry';
import { drawGeometry } from '@gerber-studio/renderer';
import type { PointMm } from '@gerber-studio/shared';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fitCamera, screenToWorld, type Viewport } from '../viewer/camera';
import { nearestPoint } from '../viewer/measurements';
import styles from './ReplacementPanel.module.css';

// Local Y-up artwork view; screen fitting changes only the camera, never physical scale or origin.
export function PatternPreview({
  geometry,
  onPoint,
  anchors,
}: {
  geometry: GeometryDocument;
  onPoint: (point: PointMm) => void;
  anchors: readonly PointMm[];
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [viewport, setViewport] = useState<Viewport | null>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      // Tool panels stay mounted when hidden. Fit only once the canvas has a visible content box.
      if (width > 0 && height > 0) setViewport({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const camera = viewport && fitCamera(geometry.boundsMm, viewport, 10);
  useLayoutEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context || !viewport || !camera) return;
    const { width, height } = viewport;
    const { pixelsPerMm: scale, centre } = camera;
    const ratio = window.devicePixelRatio || 1;
    // Setting the backing dimensions also clears pixels from the previous fit.
    element.width = Math.max(1, Math.round(width * ratio));
    element.height = Math.max(1, Math.round(height * ratio));
    // Undo each axis's backing-pixel rounding so the displayed CSS-pixel scale is exactly uniform.
    const ratioX = element.width / width;
    const ratioY = element.height / height;
    context.setTransform(
      ratioX * scale,
      0,
      0,
      -ratioY * scale,
      ratioX * (width / 2 - centre.x * scale),
      ratioY * (height / 2 + centre.y * scale),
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
  }, [geometry, anchors, viewport, camera]);
  return (
    <div className={styles.previewFrame}>
      <canvas
        ref={canvas}
        className={styles.preview}
        aria-label="Replacement pattern preview"
        role="img"
        onPointerDown={(event) => {
          if (event.button !== 0 || !viewport || !camera) return;
          // Use the same CSS-pixel viewport as the drawing. The frame border is outside the canvas.
          const rect = event.currentTarget.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          const p = screenToWorld(
            {
              x: ((event.clientX - rect.left) * viewport.width) / rect.width,
              y: ((event.clientY - rect.top) * viewport.height) / rect.height,
            },
            camera,
            viewport,
          );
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
            distance = 8 / camera.pixelsPerMm;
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
    </div>
  );
}
