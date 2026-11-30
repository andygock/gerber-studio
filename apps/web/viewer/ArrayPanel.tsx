'use client';
import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer, DrawingArray } from '@gerber-studio/shared';
import { useEffect, useId, useState } from 'react';
import { validateArray } from '../artwork/arrays';
import type { ArtworkEditing } from '../artwork/types';
import type { CoordinateFrame } from './coordinates';
import styles from './DrawingPanel.module.css';
import { readSessionSetting, writeSessionSetting } from './session-setting';

// With no reusable parameters, a new array defaults to the current drafting frame.
const defaultArray = (kind: DrawingArray['kind'], frame: CoordinateFrame): DrawingArray =>
  kind === 'polar'
    ? { kind, count: 4, centre: frame.origin, sweep: 360, rotateItems: true }
    : { kind, rows: 2, columns: 2, rowPitch: 10, columnPitch: 10, angle: frame.angle };

// Drawing arrays remain parametric; selected resolved material arrays are independent, baked copies.
export function ArrayPanel({
  layer,
  ids,
  editing,
  kind,
  onKind,
  frame,
  drawingId,
  onDrawingSelected,
}: {
  layer: BoardLayer<GeometryDocument> | undefined;
  ids: readonly string[];
  editing: ArtworkEditing | undefined;
  kind: DrawingArray['kind'];
  onKind: (kind: DrawingArray['kind']) => void;
  frame: CoordinateFrame;
  drawingId?: string | null | undefined;
  onDrawingSelected?: ((id: string | null) => void) | undefined;
}) {
  const [chosen, setChosen] = useState(''),
    [status, setStatus] = useState('');
  const definitions = layer?.drawings ?? [];
  // The current selection owns the source; stale form choices must not target a different shape.
  const source = ids.length
    ? 'material'
    : drawingId && definitions.some((d) => d.id === drawingId)
      ? drawingId
      : definitions.some((d) => d.id === chosen)
        ? chosen
        : (definitions.at(-1)?.id ?? 'material');
  const definition = definitions.find((d) => d.id === source);
  const [array, setArray] = useState<DrawingArray>(defaultArray(kind, frame));
  // biome-ignore lint/correctness/useExhaustiveDependencies: layer/source ownership resets form state even when both shapes have no saved array.
  useEffect(() => {
    const fallback = defaultArray(kind, frame);
    const remembered = readSessionSetting<DrawingArray>(`array.${kind}`, (value) => {
      validateArray(value);
      return value.kind === kind;
    });
    // Stored drawing arrays own their parameters. New polar arrays acquire a centre from the
    // current drafting frame because a previous centre can refer to different artwork.
    setArray(
      definition?.array?.kind === kind
        ? definition.array
        : remembered?.kind === 'polar'
          ? { ...remembered, centre: frame.origin }
          : (remembered ?? fallback),
    );
    setStatus('');
  }, [definition?.array, kind, frame, layer?.id, source]);
  const updateArray = (next: DrawingArray) => {
    setArray(next);
    if (!definition?.array) {
      const reusable = next.kind === 'polar' ? { ...next, centre: { x: 0, y: 0 } } : next;
      writeSessionSetting(`array.${next.kind}`, reusable, (value) => {
        validateArray(value);
        return true;
      });
    }
  };
  const reasonId = useId();
  // Explain the first unmet prerequisite beside Apply; validation remains enforced on submission.
  let unavailable = !layer?.geometry
    ? 'Choose a ready layer.'
    : editing?.disabled
      ? 'Wait for the current edit to finish.'
      : source === 'material' && !ids.length
        ? 'Select material to copy, or choose an editable shape.'
        : source === 'material' && !editing?.onArray
          ? 'Array editing is unavailable for this selection.'
          : source !== 'material' && (!definition || !editing?.onDrawings)
            ? 'Choose an editable shape.'
            : '';
  if (!unavailable) {
    try {
      validateArray(array);
    } catch (error) {
      unavailable = error instanceof Error ? error.message : 'Check array dimensions.';
    }
  }
  const disabled = !!unavailable;
  const number = (label: string, value: number, change: (value: number) => void) => (
    <label key={label}>
      {label}
      <input
        aria-label={`Array ${label}`}
        type="number"
        step="any"
        value={Number.isFinite(value) ? value : ''}
        onChange={(event) =>
          change(event.target.value === '' ? Number.NaN : Number(event.target.value))
        }
      />
    </label>
  );
  return (
    <form
      className={`${styles.panel} ${styles.editor}`}
      aria-label="Array settings"
      onSubmit={(event) => {
        event.preventDefault();
        void (async () => {
          try {
            if (disabled || !layer?.geometry)
              throw new Error('Choose an editable shape or select material first.');
            validateArray(array);
            const ok =
              source === 'material'
                ? await editing?.onArray?.(layer.id, layer.geometry, ids, array)
                : await editing?.onDrawings?.(
                    layer.id,
                    layer.geometry,
                    definitions.map((d) => (d.id === source ? { ...d, array } : d)),
                  );
            setStatus(ok ? 'Array applied.' : 'Array not applied; see application status.');
          } catch (error) {
            setStatus(error instanceof Error ? error.message : String(error));
          }
        })();
      }}
    >
      <div className={styles.editorBody}>
        <label>
          Type{' '}
          <select
            aria-label="Array type"
            value={kind}
            onChange={(event) => onKind(event.target.value as DrawingArray['kind'])}
          >
            <option value="rectangular">Rectangular</option>
            <option value="polar">Polar</option>
          </select>
        </label>
        <label>
          Source{' '}
          <select
            aria-label="Array source"
            value={source}
            onChange={(event) => {
              setChosen(event.target.value);
              onDrawingSelected?.(event.target.value === 'material' ? null : event.target.value);
            }}
          >
            {ids.length > 0 && <option value="material">Selected material ({ids.length})</option>}
            {definitions.map((d, index) => (
              <option key={d.id} value={d.id}>
                {index + 1}. {d.primitive.kind} (editable)
              </option>
            ))}
          </select>
        </label>
        <p>
          {source === 'material'
            ? 'Copies selected material; bakes shape definitions.'
            : 'Keeps shape dimensions and array settings editable.'}{' '}
          Counts include the original.
        </p>
        {array.kind === 'rectangular' ? (
          <>
            <div className={styles.pair}>
              {number('Rows', array.rows, (rows) => updateArray({ ...array, rows }))}
              {number('Columns', array.columns, (columns) => updateArray({ ...array, columns }))}
            </div>
            <div className={styles.pair}>
              {number('Row pitch (mm)', array.rowPitch, (rowPitch) =>
                updateArray({ ...array, rowPitch }),
              )}
              {number('Column pitch (mm)', array.columnPitch, (columnPitch) =>
                updateArray({ ...array, columnPitch }),
              )}
            </div>
            {number('Angle (degrees)', array.angle, (angle) => updateArray({ ...array, angle }))}
          </>
        ) : (
          <>
            {number('Count', array.count, (count) => updateArray({ ...array, count }))}
            {number('Centre X (world mm)', array.centre.x, (x) =>
              setArray({ ...array, centre: { ...array.centre, x } }),
            )}
            {number('Centre Y (world mm)', array.centre.y, (y) =>
              setArray({ ...array, centre: { ...array.centre, y } }),
            )}
            {number('Sweep (degrees)', array.sweep, (sweep) => updateArray({ ...array, sweep }))}
            <label>
              <input
                aria-label="Array Rotate items"
                type="checkbox"
                checked={array.rotateItems}
                onChange={(event) => updateArray({ ...array, rotateItems: event.target.checked })}
              />{' '}
              Rotate items
            </label>
          </>
        )}
      </div>
      <footer className={styles.editorFooter}>
        <div className={styles.actions}>
          <button
            type="submit"
            disabled={disabled}
            aria-describedby={unavailable ? reasonId : undefined}
          >
            Apply array
          </button>
          {definition?.array && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                if (layer?.geometry)
                  void editing?.onDrawings?.(
                    layer.id,
                    layer.geometry,
                    definitions.map((d) => {
                      if (d.id !== source) return d;
                      const { array: _array, ...single } = d;
                      return single;
                    }),
                  );
              }}
            >
              Remove array
            </button>
          )}
        </div>
        <p role="status" id={reasonId}>
          {unavailable ||
            status ||
            (kind === 'polar'
              ? 'Full turns exclude a duplicate endpoint; partial sweeps include both ends. Positive angles are anticlockwise.'
              : 'Rectangular array; negative pitches reverse direction.')}
        </p>
      </footer>
    </form>
  );
}
