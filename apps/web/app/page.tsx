'use client';

import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { drawGeometry } from '@gerber-studio/renderer';
import { useEffect, useRef, useState } from 'react';
import {
  emptyBoard,
  type ImportFile,
  importFiles,
  selectedFiles,
  withLayers,
} from '../import/board';
import styles from './page.module.css';

export default function Home() {
  const [board, setBoard] = useState(emptyBoard);
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Choose or drop Gerber files.');
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const queue = useRef(Promise.resolve());
  const layerCount = useRef(0);
  const pending = useRef(0);
  const importBatch = (files: readonly ImportFile[]) => {
    if (!files.length) return;
    pending.current++;
    setBusy(true);
    setStatus(`Reading ${files.length} files…`);
    queue.current = queue.current
      .then(async () => {
        const layers = await importFiles(files, () => crypto.randomUUID(), layerCount.current);
        layerCount.current += layers.length;
        setBoard((current) => withLayers([...current.layers, ...layers]));
        const rejected = layers.filter((layer) => layer.state === 'error').length;
        setStatus(`${layers.length - rejected} imported, ${rejected} rejected.`);
      })
      .finally(() => {
        pending.current--;
        setBusy(pending.current > 0);
      });
  };
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const paint = () => {
      const context = element.getContext('2d');
      if (!context) return;
      const width = element.clientWidth;
      const height = element.clientHeight;
      const ratio = window.devicePixelRatio || 1;
      element.width = width * ratio;
      element.height = height * ratio;
      context.clearRect(0, 0, element.width, element.height);
      const b = board.boundsMm;
      if (!b) return;
      const scale = Math.min(
        (width - 48) / (b.max.x - b.min.x),
        (height - 48) / (b.max.y - b.min.y),
      );
      context.setTransform(
        ratio * scale,
        0,
        0,
        -ratio * scale,
        ratio * (width / 2 - (scale * (b.min.x + b.max.x)) / 2),
        ratio * (height / 2 + (scale * (b.min.y + b.max.y)) / 2),
      );
      for (const layer of board.layers)
        if (layer.visible && layer.geometry) {
          context.globalAlpha = layer.opacity;
          drawGeometry(context, layer.geometry, layer.colour);
        }
    };
    const observer = new ResizeObserver(paint);
    observer.observe(element);
    paint();
    return () => observer.disconnect();
  }, [board]);
  const save = (id: string, type: 'svg' | 'dxf') => {
    const layer = board.layers.find((item) => item.id === id);
    if (!layer?.geometry?.boundsMm || layer.state !== 'ready') return;
    const data = type === 'svg' ? exportSvg(layer.geometry) : exportDxf(layer.geometry);
    const url = URL.createObjectURL(
      new Blob([data], { type: type === 'svg' ? 'image/svg+xml' : 'application/dxf' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `${layer.sourceName.replace(/\.[^.]+$/, '')}.${type}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const bounds = board.boundsMm;
  return (
    <main className={styles.workspace}>
      <header className={styles.header}>
        <h1>Gerber Studio</h1>
        <button type="button" onClick={() => input.current?.click()}>
          Choose files
        </button>
        <input
          ref={input}
          className={styles.fileInput}
          aria-label="Choose Gerber files"
          type="file"
          multiple
          onChange={(event) => {
            if (event.target.files) importBatch(selectedFiles(event.target.files));
            event.target.value = '';
          }}
        />
      </header>
      <aside className={styles.layers} aria-label="Layers">
        <h2>Layers ({board.layers.length})</h2>
        {board.layers.map((layer) => (
          <section key={layer.id} className={styles.layer}>
            <label>
              <input
                type="checkbox"
                checked={layer.visible}
                onChange={() =>
                  setBoard((current) =>
                    withLayers(
                      current.layers.map((item) =>
                        item.id === layer.id ? { ...item, visible: !item.visible } : item,
                      ),
                    ),
                  )
                }
              />
              {layer.displayName}
            </label>
            <span>
              {layer.sourceUnits ?? '—'} · {layer.state}
            </span>
            {layer.boundsMm && (
              <span>
                {(layer.boundsMm.max.x - layer.boundsMm.min.x).toFixed(3)} ×{' '}
                {(layer.boundsMm.max.y - layer.boundsMm.min.y).toFixed(3)} mm
              </span>
            )}
            {layer.diagnostics.map((diagnostic) => (
              <p key={`${diagnostic.code}-${diagnostic.span?.startOffset}-${diagnostic.message}`}>
                {diagnostic.span
                  ? `${diagnostic.span.startLine}:${diagnostic.span.startColumn} `
                  : ''}
                {diagnostic.code}: {diagnostic.message}
              </p>
            ))}
            <div className={styles.exports}>
              <button
                type="button"
                disabled={!layer.geometry?.boundsMm}
                onClick={() => save(layer.id, 'svg')}
              >
                SVG artwork
              </button>
              <button
                type="button"
                disabled={!layer.geometry?.boundsMm}
                onClick={() => save(layer.id, 'dxf')}
              >
                DXF outlines
              </button>
            </div>
          </section>
        ))}
      </aside>
      <section
        aria-label="Aligned Gerber preview"
        className={`${styles.preview} ${dragActive ? styles.dragActive : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            setDragActive(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragActive(false);
          importBatch(selectedFiles(event.dataTransfer.files));
        }}
      >
        <canvas ref={canvas} aria-label="Gerber artwork in absolute millimetre coordinates" />
        {(!board.layers.length || dragActive) && (
          <button
            type="button"
            className={styles.dropPrompt}
            onClick={() => input.current?.click()}
          >
            Drop Gerber files here or choose files
          </button>
        )}
      </section>
      <footer className={styles.status} role="status" aria-live="polite" aria-busy={busy}>
        <span>{status}</span>
        {bounds && (
          <span>
            Bounds: ({bounds.min.x.toFixed(3)}, {bounds.min.y.toFixed(3)})–(
            {bounds.max.x.toFixed(3)}, {bounds.max.y.toFixed(3)}) mm · Y up
          </span>
        )}
      </footer>
    </main>
  );
}
