import {
  boundaryEdges,
  edgePoint,
  type GeometryDocument,
  selectionItems,
  unionBounds,
} from '@gerber-studio/geometry';
import { drawGeometry, strokeGeometry } from '@gerber-studio/renderer';
import type { PointMm } from '@gerber-studio/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type Camera,
  fitCamera,
  panCamera,
  screenToWorld,
  worldToScreen,
  zoomCamera,
} from '../viewer/camera';
import { nearestPoint } from '../viewer/measurements';
import styles from './LibraryPanel.module.css';

// This camera is presentation only: library geometry and anchors always retain their Y-up mm frame.
export function LibraryPreview({
  geometry,
  anchor,
  onPoint,
  before,
}: {
  geometry: GeometryDocument;
  anchor: PointMm;
  onPoint?: ((point: PointMm) => void) | undefined;
  before?: GeometryDocument | undefined;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [viewport, setViewport] = useState({ width: 640, height: 480 });
  const [showBefore, setShowBefore] = useState(true);
  // Keep the same physical scale and alignment when the outline is toggled.
  const bounds = useMemo(
    () => unionBounds([geometry.boundsMm, before?.boundsMm ?? null]),
    [geometry, before],
  );
  const resultBounds = geometry.boundsMm;
  // Navigation belongs to one immutable geometry/viewport pair; switching entries or resizing refits it.
  const [navigation, setNavigation] = useState<{
    geometry: GeometryDocument;
    viewport: typeof viewport;
    camera: Camera;
  } | null>(null);
  const [axes, setAxes] = useState(true);
  const drag = useRef<{ pointer: number; x: number; y: number } | null>(null);
  const fitted = useMemo(() => fitCamera(bounds, viewport), [bounds, viewport]);
  const camera =
    navigation?.geometry === geometry && navigation.viewport === viewport
      ? navigation.camera
      : fitted;
  const navigate = (next: Camera) => setNavigation({ geometry, viewport, camera: next });
  const fit = () => {
    // Include a deliberately offset anchor on demand without changing the stored geometry or source origin.
    const valid = Number.isFinite(anchor.x) && Number.isFinite(anchor.y);
    navigate(
      fitCamera(
        bounds && valid
          ? {
              min: { x: Math.min(bounds.min.x, anchor.x), y: Math.min(bounds.min.y, anchor.y) },
              max: { x: Math.max(bounds.max.x, anchor.x), y: Math.max(bounds.max.y, anchor.y) },
            }
          : bounds,
        viewport,
      ),
    );
  };
  const zoom = (factor: number) =>
    navigate(
      zoomCamera(camera, viewport, { x: viewport.width / 2, y: viewport.height / 2 }, factor),
    );
  const features = useMemo(
    () => ({
      centres: selectionItems(geometry).map((item) => item.centre),
      edges: geometry.contours.flatMap((contour) => boundaryEdges(contour)),
    }),
    [geometry],
  );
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
    if (before && showBefore) {
      context.lineWidth = 1.5 / scale;
      strokeGeometry(context, before, 'rgba(190, 209, 211, 0.65)');
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (axes) {
      const origin = worldToScreen({ x: 0, y: 0 }, camera, viewport);
      context.strokeStyle = '#526b70';
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(0, origin.y);
      context.lineTo(viewport.width, origin.y);
      context.moveTo(origin.x, 0);
      context.lineTo(origin.x, viewport.height);
      context.stroke();
      context.fillStyle = '#adc0bd';
      context.font = '12px Arial';
      context.fillText(
        'X',
        viewport.width - 16,
        Math.max(14, Math.min(viewport.height - 8, origin.y - 6)),
      );
      context.fillText('Y', Math.max(8, Math.min(viewport.width - 16, origin.x + 6)), 14);
    }
    if (!Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) return;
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
  }, [geometry, anchor, camera, viewport, axes, before, showBefore]);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const delta =
        event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.height : 1);
      setNavigation({
        geometry,
        viewport,
        camera: zoomCamera(
          camera,
          viewport,
          { x: event.clientX - rect.left, y: event.clientY - rect.top },
          Math.exp(-Math.max(-500, Math.min(500, delta)) * 0.002),
        ),
      });
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [camera, geometry, viewport]);
  return (
    <div className={styles.previewView}>
      <div className={styles.dimensions}>
        <button type="button" onClick={fit}>
          Fit shape and anchor
        </button>
        <button type="button" aria-label="Zoom out library preview" onClick={() => zoom(1 / 1.25)}>
          −
        </button>
        <button type="button" aria-label="Zoom in library preview" onClick={() => zoom(1.25)}>
          +
        </button>
        <button type="button" aria-pressed={axes} onClick={() => setAxes(!axes)}>
          Axes
        </button>
        {before && (
          <label>
            <input
              type="checkbox"
              checked={showBefore}
              onChange={(event) => setShowBefore(event.target.checked)}
            />
            Show before outline
          </label>
        )}
      </div>
      <div className={styles.dimensions}>
        {resultBounds && (
          <span>
            {before && 'After: '}
            {(resultBounds.max.x - resultBounds.min.x).toFixed(3)} ×{' '}
            {(resultBounds.max.y - resultBounds.min.y).toFixed(3)} mm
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
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'f' || event.key === 'F') fit();
          else if (event.key === '+' || event.key === '=') zoom(1.25);
          else if (event.key === '-') zoom(1 / 1.25);
          else if (event.key.startsWith('Arrow'))
            navigate(
              panCamera(
                camera,
                event.key === 'ArrowLeft' ? 32 : event.key === 'ArrowRight' ? -32 : 0,
                event.key === 'ArrowUp' ? 32 : event.key === 'ArrowDown' ? -32 : 0,
              ),
            );
          else return;
          event.preventDefault();
        }}
        aria-label={
          before && showBefore ? 'Stencil sample before and after preview' : 'Library shape preview'
        }
        onPointerDown={(event) => {
          if (event.button === 1) {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
            return;
          }
          if (event.button !== 0 || !onPoint) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const point = screenToWorld(
            { x: event.clientX - rect.left, y: event.clientY - rect.top },
            camera,
            viewport,
          );
          // Bound snapping work; exact coordinate entry remains available for exceptionally complex shapes.
          const candidates =
            features.edges.length <= 20000
              ? [
                  ...features.centres,
                  ...features.edges.flatMap((edge) => [
                    edge.start,
                    edge.end,
                    edgePoint(edge, 0.5),
                    nearestPoint(point, edge),
                  ]),
                ]
              : [];
          let best = point,
            distance = 8 / camera.pixelsPerMm;
          for (const candidate of candidates) {
            const next = Math.hypot(candidate.x - point.x, candidate.y - point.y);
            if (next < distance) {
              best = candidate;
              distance = next;
            }
          }
          onPoint(best);
        }}
        onPointerMove={(event) => {
          const previous = drag.current;
          if (!previous || previous.pointer !== event.pointerId) return;
          navigate(panCamera(camera, event.clientX - previous.x, event.clientY - previous.y));
          drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
        }}
        onPointerUp={(event) => {
          if (drag.current?.pointer === event.pointerId) {
            drag.current = null;
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      />
      <p className={styles.dimensions}>
        {onPoint ? 'Click preview to place anchor. ' : ''}Wheel: zoom · Middle drag: pan · F: fit ·
        Yellow cross: anchor · Y up · mm
      </p>
    </div>
  );
}
