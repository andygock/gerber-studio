import { type GeometryDocument, selectionItems } from '@gerber-studio/geometry';
import type { BoardDocument, PointMm } from '@gerber-studio/shared';
import { useState } from 'react';
import { artworkSubset } from '../artwork/geometry';
import { geometryCentre } from '../artwork/replacement';
import styles from './ToolsPanel.module.css';

// Alignment translates the selected group's bounding-box centre; it never rotates or scales artwork.
export function MovePanel({
  board,
  geometry,
  ids,
  disabled,
  onMove,
}: {
  board: BoardDocument<GeometryDocument>;
  geometry: GeometryDocument | null | undefined;
  ids: readonly string[];
  disabled: boolean;
  onMove: (offset: PointMm) => void;
}) {
  const [x, setX] = useState('0');
  const [y, setY] = useState('0');
  const [targetLayer, setTargetLayer] = useState('');
  const [targetId, setTargetId] = useState('');
  const layer = board.layers.find((entry) => entry.id === targetLayer);
  const items = layer?.geometry ? selectionItems(layer.geometry) : [];
  const target = items.find((item) => item.id === targetId);
  const unavailable = disabled || !geometry || !ids.length;
  return (
    <section className={styles.panel} aria-label="Move objects">
      <p>{ids.length} selected objects · world mm, Y up</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!unavailable && Number.isFinite(Number(x)) && Number.isFinite(Number(y)))
            onMove({ x: Number(x), y: Number(y) });
        }}
      >
        <label>
          ΔX mm
          <input
            aria-label="Move X offset (mm)"
            type="number"
            step="any"
            required
            value={x}
            onChange={(event) => setX(event.target.value)}
          />
        </label>
        <label>
          ΔY mm
          <input
            aria-label="Move Y offset (mm)"
            type="number"
            step="any"
            required
            value={y}
            onChange={(event) => setY(event.target.value)}
          />
        </label>
        <button type="submit" disabled={unavailable}>
          Move by offset
        </button>
      </form>
      <label>
        Target layer
        <select
          aria-label="Alignment target layer"
          value={targetLayer}
          onChange={(event) => {
            setTargetLayer(event.target.value);
            setTargetId('');
          }}
        >
          <option value="">Choose layer</option>
          {board.layers
            .filter((entry) => entry.state === 'ready' && entry.geometry)
            .map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.displayName}
              </option>
            ))}
        </select>
      </label>
      <label>
        Target object
        <select
          aria-label="Alignment target object"
          value={targetId}
          onChange={(event) => setTargetId(event.target.value)}
        >
          <option value="">Choose object</option>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.id} · {geometryCentre(item.geometry).x.toFixed(3)},{' '}
              {geometryCentre(item.geometry).y.toFixed(3)} mm
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        disabled={unavailable || !target}
        onClick={() => {
          if (!geometry || !target) return;
          const source = geometryCentre(artworkSubset(geometry, ids)),
            destination = geometryCentre(target.geometry);
          onMove({ x: destination.x - source.x, y: destination.y - source.y });
        }}
      >
        Align centres
      </button>
      <p>
        Aligns the selection bounding-box centre to the target bounding-box centre. Overlapping
        material merges.
      </p>
    </section>
  );
}
