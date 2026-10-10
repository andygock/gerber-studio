'use client';

import { containsPoint, type GeometryDocument } from '@gerber-studio/geometry';
import { drawGeometry } from '@gerber-studio/renderer';
import type { BoardDocument, PointMm } from '@gerber-studio/shared';
import { useEffect, useRef, useState } from 'react';
import { CoordinateField } from './CoordinateField';
import {
  type Camera,
  fitCamera,
  initialCamera,
  measurement,
  panCamera,
  screenToWorld,
  worldToScreen,
  zoomCamera,
} from './camera';
import styles from './Viewer.module.css';

export function Viewer({
  board,
  onInspect,
}: {
  board: BoardDocument<GeometryDocument>;
  onInspect: (id: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [viewport, setViewport] = useState({ width: 800, height: 600 });
  const [camera, setCamera] = useState(initialCamera);
  const [mode, setMode] = useState<'pan' | 'measure' | 'inspect'>('pan');
  const [cursor, setCursor] = useState<PointMm>({ x: 0, y: 0 });
  const [crosshair, setCrosshair] = useState(true);
  const [points, setPoints] = useState<readonly PointMm[]>([]);
  const [drawMs, setDrawMs] = useState(0);
  const drag = useRef<{ start: PointMm; camera: Camera } | null>(null);
  const bounds = board.boundsMm;
  const minX = bounds?.min.x,
    minY = bounds?.min.y,
    maxX = bounds?.max.x,
    maxY = bounds?.max.y;
  const { width, height } = viewport;
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setViewport({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const stableBounds =
      minX === undefined || minY === undefined || maxX === undefined || maxY === undefined
        ? null
        : { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } };
    const fit = fitCamera(stableBounds, { width, height });
    setCamera(fit);
    setCursor(fit.centre);
  }, [minX, minY, maxX, maxY, width, height]);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const anchor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      setCamera((current) =>
        zoomCamera(
          current,
          viewport,
          anchor,
          Math.exp(-Math.max(-1000, Math.min(1000, event.deltaY)) * 0.002),
        ),
      );
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [viewport]);
  useEffect(() => {
    const element = canvas.current,
      context = element?.getContext('2d');
    if (!element || !context) return;
    const ratio = window.devicePixelRatio || 1;
    element.width = Math.round(viewport.width * ratio);
    element.height = Math.round(viewport.height * ratio);
    context.clearRect(0, 0, element.width, element.height);
    context.setTransform(
      ratio * camera.pixelsPerMm,
      0,
      0,
      -ratio * camera.pixelsPerMm,
      ratio * (viewport.width / 2 - camera.centre.x * camera.pixelsPerMm),
      ratio * (viewport.height / 2 + camera.centre.y * camera.pixelsPerMm),
    );
    const start = performance.now();
    for (const layer of board.layers)
      if (layer.visible && layer.geometry && layer.opacity > 0) {
        context.globalAlpha = layer.opacity;
        drawGeometry(context, layer.geometry, layer.colour);
      }
    setDrawMs(performance.now() - start);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.globalAlpha = 1;
    const position = worldToScreen(cursor, camera, viewport);
    context.strokeStyle = '#ffffff';
    context.lineWidth = 1;
    if (crosshair) {
      context.beginPath();
      context.moveTo(position.x - 10, position.y);
      context.lineTo(position.x + 10, position.y);
      context.moveTo(position.x, position.y - 10);
      context.lineTo(position.x, position.y + 10);
      context.stroke();
    }
    if (points.length) {
      const first = points[0];
      if (first) {
        const a = worldToScreen(first, camera, viewport),
          b = worldToScreen(points[1] ?? cursor, camera, viewport);
        context.strokeStyle = '#ffffff';
        context.beginPath();
        context.arc(a.x, a.y, 4, 0, 2 * Math.PI);
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
        context.stroke();
        if (points[1]) {
          context.beginPath();
          context.arc(b.x, b.y, 4, 0, 2 * Math.PI);
          context.stroke();
        }
      }
    }
  }, [board, camera, viewport, cursor, crosshair, points]);
  const screen = (event: { clientX: number; clientY: number }): PointMm => {
    const rect = canvas.current?.getBoundingClientRect();
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  };
  const commitPoint = (point: PointMm) => {
    if (mode === 'measure')
      setPoints((current) => (current.length === 1 ? [current[0] as PointMm, point] : [point]));
    if (mode === 'inspect') {
      const layer = [...board.layers]
        .reverse()
        .find((l) => l.visible && l.opacity > 0 && l.geometry && containsPoint(l.geometry, point));
      if (layer) onInspect(layer.id);
    }
  };
  const zoom = (factor: number) =>
    setCamera((current) =>
      zoomCamera(current, viewport, { x: viewport.width / 2, y: viewport.height / 2 }, factor),
    );
  const a = points[0],
    b = points[1],
    measure = a && b ? measurement(a, b) : null;
  return (
    <div className={styles.viewer}>
      <div className={styles.toolbar} role="toolbar" aria-label="Viewer tools">
        <button type="button" onClick={() => setCamera(fitCamera(bounds, viewport))}>
          Fit all
        </button>
        <button type="button" aria-label="Zoom in" onClick={() => zoom(1.5)}>
          +
        </button>
        <button type="button" aria-label="Zoom out" onClick={() => zoom(1 / 1.5)}>
          −
        </button>
        {(['pan', 'measure', 'inspect'] as const).map((tool) => (
          <button
            key={tool}
            type="button"
            aria-pressed={mode === tool}
            onClick={() => setMode(tool)}
          >
            {tool === 'pan' ? 'Pan' : tool === 'measure' ? 'Measure' : 'Inspect'}
          </button>
        ))}
        <label>
          <input
            type="checkbox"
            checked={crosshair}
            onChange={(e) => setCrosshair(e.target.checked)}
          />
          Crosshair
        </label>
        {mode === 'measure' && (
          <>
            <CoordinateField
              axis="X"
              value={cursor.x}
              onChange={(x) => setCursor({ ...cursor, x })}
            />
            <CoordinateField
              axis="Y"
              value={cursor.y}
              onChange={(y) => setCursor({ ...cursor, y })}
            />
            <button type="button" onClick={() => commitPoint(cursor)}>
              Add point
            </button>
            <button type="button" onClick={() => setPoints([])}>
              Clear
            </button>
          </>
        )}
      </div>
      <canvas
        ref={canvas}
        tabIndex={0}
        aria-label="Gerber canvas: arrows pan, plus/minus zoom, F fits, Escape clears; Measure or Inspect uses arrows and Enter"
        data-scale={camera.pixelsPerMm}
        data-centre-x={camera.centre.x}
        data-centre-y={camera.centre.y}
        data-draw-ms={drawMs}
        onPointerDown={(event) => {
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          if (mode === 'pan') drag.current = { start: screen(event), camera };
        }}
        onPointerMove={(event) => {
          const p = screen(event);
          if (drag.current)
            setCamera(
              panCamera(
                drag.current.camera,
                p.x - drag.current.start.x,
                p.y - drag.current.start.y,
              ),
            );
          setCursor(screenToWorld(p, camera, viewport));
        }}
        onPointerUp={(event) => {
          if (mode !== 'pan') commitPoint(screenToWorld(screen(event), camera, viewport));
          drag.current = null;
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onKeyDown={(event) => {
          const delta = event.shiftKey ? 1 : 20;
          const x = event.key === 'ArrowLeft' ? -delta : event.key === 'ArrowRight' ? delta : 0,
            y = event.key === 'ArrowUp' ? -delta : event.key === 'ArrowDown' ? delta : 0;
          if (x || y) {
            event.preventDefault();
            if (mode === 'pan') setCamera((current) => panCamera(current, x, y));
            else
              setCursor((current) => ({
                x: current.x + x / camera.pixelsPerMm,
                y: current.y - y / camera.pixelsPerMm,
              }));
          } else if (['+', '=', '-', 'f', 'F', 'Escape', 'Enter'].includes(event.key)) {
            event.preventDefault();
            if (event.key === '+' || event.key === '=') zoom(1.5);
            else if (event.key === '-') zoom(1 / 1.5);
            else if (event.key === 'f' || event.key === 'F') setCamera(fitCamera(bounds, viewport));
            else if (event.key === 'Escape') setPoints([]);
            else commitPoint(cursor);
          }
        }}
      />
      <div className={styles.readout}>
        <span>
          X {cursor.x.toFixed(3)} · Y {cursor.y.toFixed(3)} mm
        </span>
        <output aria-label="Measured distance">
          {measure
            ? `${measure.distance.toFixed(3)} mm · ΔX ${measure.dx.toFixed(3)} · ΔY ${measure.dy.toFixed(3)}`
            : points.length
              ? 'Choose second point'
              : 'No measurement'}
        </output>
        <span>
          {camera.pixelsPerMm.toFixed(2)} px/mm · draw {drawMs.toFixed(2)} ms
        </span>
      </div>
    </div>
  );
}
