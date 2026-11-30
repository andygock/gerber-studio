import { type GeometryDocument, selectionItems } from '@gerber-studio/geometry';
import type { BoardDocument, BoundsMm, PointMm } from '@gerber-studio/shared';
import { type ReactNode, useEffect, useId, useMemo, useState } from 'react';
import { geometryCentre } from '../artwork/replacement';
import { finiteNumberText, useSessionSetting } from './session-setting';
import styles from './ToolsPanel.module.css';

// Targets carry their immutable owner: an item ID alone cannot authorise alignment after an edit.
export interface MoveTarget {
  layerId: string;
  itemId: string;
  owner: GeometryDocument;
}

// Alignment translates the selected group's bounding-box centre; it never rotates or scales artwork.
export function MovePanel({
  board,
  selectedBounds,
  disabled,
  onMove,
  pickedTarget,
  onPickTarget,
  picking = false,
  onCancelPick,
  onHighlight,
  candidates,
}: {
  candidates?: ReactNode;
  pickedTarget?: MoveTarget | null;
  onPickTarget?: () => void;
  picking?: boolean;
  onCancelPick?: () => void;
  onHighlight?: (target: MoveTarget | null) => void;
  board: BoardDocument<GeometryDocument>;
  selectedBounds: BoundsMm | null;
  disabled: boolean;
  onMove: (offset: PointMm) => void;
}) {
  const [x, setX] = useSessionSetting<string>('move.x', '0', finiteNumberText);
  const [y, setY] = useSessionSetting<string>('move.y', '0', finiteNumberText);
  const [targetLayer, setTargetLayer] = useState('');
  const [targetId, setTargetId] = useState('');
  const [targetOwner, setTargetOwner] = useState<GeometryDocument | null>(null);
  useEffect(() => {
    if (!pickedTarget) return;
    setTargetLayer(pickedTarget.layerId);
    setTargetId(pickedTarget.itemId);
    setTargetOwner(pickedTarget.owner);
  }, [pickedTarget]);
  const layer = board.layers.find((entry) => entry.id === targetLayer);
  const items = useMemo(
    () => (layer?.geometry ? selectionItems(layer.geometry) : []),
    [layer?.geometry],
  );
  const target =
    layer?.geometry === targetOwner ? items.find((item) => item.id === targetId) : undefined;
  // Highlighting is presentation-only and never changes the source selection or camera.
  useEffect(() => {
    onHighlight?.(
      target && targetOwner
        ? { layerId: targetLayer, itemId: target.id, owner: targetOwner }
        : null,
    );
  }, [target, targetOwner, targetLayer, onHighlight]);
  const unavailable = disabled || !selectedBounds;
  const reasonId = useId();
  const formId = useId();
  const reason = disabled
    ? 'Wait for the current edit, or choose an editable layer.'
    : !selectedBounds
      ? 'Select objects to move.'
      : !target
        ? 'Pick or choose a target to align centres.'
        : '';

  return (
    <section className={`${styles.panel} ${styles.editor}`} aria-label="Move objects">
      <div className={styles.editorBody}>
        <p>World mm, Y up</p>
        <form
          className={styles.offsets}
          id={formId}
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
        </form>
        {onPickTarget && (
          <button
            type="button"
            disabled={unavailable}
            onClick={picking ? onCancelPick : onPickTarget}
          >
            {picking ? 'Cancel target pick' : 'Pick target'}
          </button>
        )}
        {picking && (
          <p role="status">
            Click target material on the canvas. Overlapping targets appear below; Escape cancels.
          </p>
        )}
        {candidates}
        <label>
          Target layer
          <select
            aria-label="Alignment target layer"
            value={targetLayer}
            onChange={(event) => {
              setTargetLayer(event.target.value);
              setTargetId('');
              setTargetOwner(null);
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
            onChange={(event) => {
              setTargetId(event.target.value);
              setTargetOwner(layer?.geometry ?? null);
            }}
          >
            <option value="">Choose object</option>
            {items.map((item, index) => (
              <option key={item.id} value={item.id}>
                Object {index + 1} · {geometryCentre(item.geometry).x.toFixed(3)},{' '}
                {geometryCentre(item.geometry).y.toFixed(3)} mm
              </option>
            ))}
          </select>
        </label>
        {target && (
          <p role="status">
            Target: {layer?.displayName} · object {items.indexOf(target) + 1} · centre{' '}
            {geometryCentre(target.geometry).x.toFixed(3)},{' '}
            {geometryCentre(target.geometry).y.toFixed(3)} mm
          </p>
        )}
        {targetId && !target && <p role="status">Target changed; pick or choose it again.</p>}

        <p>
          Aligns the selection bounding-box centre to the target bounding-box centre. Overlapping
          material merges.
        </p>
      </div>
      <footer className={styles.editorFooter}>
        <div className={styles.actions}>
          <button type="submit" form={formId} disabled={unavailable}>
            Move by offset
          </button>
          <button
            type="button"
            disabled={unavailable || !target}
            aria-describedby={reason ? reasonId : undefined}
            onClick={() => {
              if (!selectedBounds || !target) return;
              const source = geometryCentre({ boundsMm: selectedBounds }),
                destination = geometryCentre(target.geometry);
              onMove({ x: destination.x - source.x, y: destination.y - source.y });
            }}
          >
            Align centres
          </button>
        </div>
        {reason && <p id={reasonId}>{reason}</p>}
      </footer>
    </section>
  );
}
