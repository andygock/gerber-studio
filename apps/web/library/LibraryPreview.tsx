import type { GeometryDocument } from '@gerber-studio/geometry';
import { drawGeometry } from '@gerber-studio/renderer';
import type { PointMm } from '@gerber-studio/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fitCamera, screenToWorld, worldToScreen } from '../viewer/camera';
import styles from './LibraryPanel.module.css';

// This camera is presentation only: library geometry and anchors always retain their Y-up mm frame.
export function LibraryPreview({
  geometry,
  anchor,
  onPoint,
}: {
  geometry: GeometryDocument;
  anchor: PointMm;
  onPoint?: ((point: PointMm) => void) | undefined;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [viewport, setViewport] = useState({ width: 640, height: 480 });
  const bounds = geometry.boundsMm;
  const camera = useMemo(() => fitCamera(bounds, viewport), [bounds, viewport]);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0 && entry.contentRect.height > 0)
        setViewport({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!context || !element) return;
    // Backing pixels follow device resolution; pointer and camera calculations remain CSS pixels.
    const ratio = window.devicePixelRatio || 1;
    element.width = Math.round(viewport.width * ratio);
    element.height = Math.round(viewport.height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, viewport.width, viewport.height);
    const scale = camera.pixelsPerMm;
    context.setTransform(
      ratio * scale,
      0,
      0,
      -ratio * scale,
      ratio * (viewport.width / 2 - camera.centre.x * scale),
      ratio * (viewport.height / 2 + camera.centre.y * scale),
    );
    drawGeometry(context, geometry, '#8ee1bf');
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const p = worldToScreen(anchor, camera, viewport);
    context.strokeStyle = '#ffd166';
    context.lineWidth = 1.5;
    context.beginPath();
    context.arc(p.x, p.y, 5, 0, Math.PI * 2);
    context.moveTo(p.x - 9, p.y);
    context.lineTo(p.x + 9, p.y);
    context.moveTo(p.x, p.y - 9);
    context.lineTo(p.x, p.y + 9);
    context.stroke();
  }, [geometry, anchor, camera, viewport]);
  return (
    <div className={styles.previewView}>
      <div className={styles.dimensions}>
        {bounds && (
          <span>
            {(bounds.max.x - bounds.min.x).toFixed(3)} × {(bounds.max.y - bounds.min.y).toFixed(3)}{' '}
            mm
          </span>
        )}
        <span>
          Anchor: {anchor.x.toFixed(3)}, {anchor.y.toFixed(3)} mm
        </span>
      </div>
      <canvas
        ref={canvas}
        className={styles.previewCanvas}
        role="img"
        aria-label="Library shape preview"
        onPointerDown={(event) => {
          if (event.button !== 0 || !onPoint) return;
          const rect = event.currentTarget.getBoundingClientRect();
          onPoint(
            screenToWorld(
              { x: event.clientX - rect.left, y: event.clientY - rect.top },
              camera,
              viewport,
            ),
          );
        }}
      />
      <p className={styles.dimensions}>
        {onPoint ? 'Click preview to place anchor. ' : ''}Yellow cross: placement anchor · Y up · mm
      </p>
    </div>
  );
}
