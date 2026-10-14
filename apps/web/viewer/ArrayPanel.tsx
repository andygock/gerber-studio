'use client';
import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer, DrawingArray } from '@gerber-studio/shared';
import { useEffect, useState } from 'react';
import { validateArray } from '../artwork/arrays';
import type { ArtworkEditing } from '../artwork/types';
import type { CoordinateFrame } from './coordinates';
import styles from './DrawingPanel.module.css';

// Drawing arrays remain parametric; selected resolved material arrays are independent, baked copies.
export function ArrayPanel({
  layer,
  ids,
  editing,
  kind,
  frame,
}: {
  layer: BoardLayer<GeometryDocument> | undefined;
  ids: readonly string[];
  editing: ArtworkEditing | undefined;
  kind: DrawingArray['kind'];
  frame: CoordinateFrame;
}) {
  const [chosen, setChosen] = useState(''),
    [status, setStatus] = useState('');
  const definitions = layer?.drawings ?? [];
  const source =
    chosen === 'material' || definitions.some((d) => d.id === chosen)
      ? chosen
      : ids.length
        ? 'material'
        : (definitions.at(-1)?.id ?? 'material');
  const definition = definitions.find((d) => d.id === source);
  const [array, setArray] = useState<DrawingArray>({
    kind: 'rectangular',
    rows: 2,
    columns: 2,
    rowPitch: 10,
    columnPitch: 10,
    angle: frame.angle,
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: layer/source ownership resets form state even when both shapes have no saved array.
  useEffect(() => {
    setArray(
      definition?.array?.kind === kind
        ? definition.array
        : {
            kind: 'rectangular',
            rows: 2,
            columns: 2,
            rowPitch: 10,
            columnPitch: 10,
            angle: frame.angle,
          },
    );
    setStatus('');
  }, [definition?.array, kind, frame.angle, layer?.id, source]);
  const disabled =
    !layer?.geometry ||
    !!editing?.disabled ||
    (source === 'material'
      ? !ids.length || !editing?.onArray
      : !definition || !editing?.onDrawings);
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
      className={styles.panel}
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
      <label>
        Source{' '}
        <select
          aria-label="Array source"
          value={source}
          onChange={(event) => setChosen(event.target.value)}
        >
          <option value="material">Selected material ({ids.length})</option>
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
      {number('Rows', array.rows, (rows) => setArray({ ...array, rows }))}
      {number('Columns', array.columns, (columns) => setArray({ ...array, columns }))}
      {number('Row pitch (mm)', array.rowPitch, (rowPitch) => setArray({ ...array, rowPitch }))}
      {number('Column pitch (mm)', array.columnPitch, (columnPitch) =>
        setArray({ ...array, columnPitch }),
      )}
      {number('Angle (degrees)', array.angle, (angle) => setArray({ ...array, angle }))}
      <div className={styles.actions}>
        <button type="submit" disabled={disabled}>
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
      <p role="status">{status || 'Rectangular array; negative pitches reverse direction.'}</p>
    </form>
  );
}
