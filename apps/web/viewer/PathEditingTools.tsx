import type { DrawingDefinition } from '@gerber-studio/shared';
import { useState } from 'react';
import styles from './DrawingPanel.module.css';
export type PathOperation = 'trim' | 'extend' | 'break';
// Boundary selection precedes picking the part/endpoint; arrays and Boolean results require explicit source selection.
export function PathEditingTools({
  definitions,
  selected,
  disabled,
  start,
}: {
  definitions: readonly DrawingDefinition[];
  selected: DrawingDefinition;
  disabled: boolean;
  start: (
    operation: PathOperation,
    selected: DrawingDefinition,
    boundary: DrawingDefinition,
  ) => void;
}) {
  const [boundaryId, setBoundaryId] = useState('');
  const p = selected.primitive;
  if (
    selected.boolean ||
    selected.array ||
    (p.kind !== 'line' && p.kind !== 'polyline') ||
    p.closed
  )
    return null;
  const candidates = definitions.filter((d) => d.id !== selected.id && !d.boolean && !d.array);
  const boundary = candidates.find((d) => d.id === boundaryId) ?? candidates[0];
  return (
    <section className={styles.form} aria-label="Path editing">
      <button type="button" disabled={disabled} onClick={() => start('break', selected, selected)}>
        Break at point
      </button>
      {boundary && (
        <>
          <label>
            Cutting boundary
            <select
              aria-label="Cutting boundary"
              value={boundary.id}
              onChange={(event) => setBoundaryId(event.target.value)}
            >
              {candidates.map((d, i) => (
                <option key={d.id} value={d.id}>
                  {i + 1}. {d.primitive.kind} ({d.id})
                </option>
              ))}
            </select>
          </label>
          <div className={styles.actions}>
            {(['trim', 'extend'] as const).map((operation) => (
              <button
                key={operation}
                type="button"
                disabled={disabled}
                onClick={() => start(operation, selected, boundary)}
              >
                {operation === 'trim' ? 'Trim' : 'Extend'}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
