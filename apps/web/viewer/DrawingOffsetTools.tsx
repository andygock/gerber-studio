import type { DrawingDefinition } from '@gerber-studio/shared';
import { useState } from 'react';
import { offsetDrawing } from '../artwork/drawing-offset';
import styles from './DrawingPanel.module.css';
// Copy is explicit so offset outlines do not unexpectedly resize the seed.
export function DrawingOffsetTools({
  definition,
  disabled,
  save,
}: {
  definition: DrawingDefinition;
  disabled: boolean;
  save: (definition: DrawingDefinition, copy: boolean) => Promise<boolean>;
}) {
  const [distance, setDistance] = useState('1'),
    [copy, setCopy] = useState(true),
    [status, setStatus] = useState('');
  if (definition.boolean) return null;
  return (
    <section className={styles.form} aria-label="Offset drawing">
      <label>
        Offset (mm)
        <input
          aria-label="Offset distance"
          value={distance}
          onChange={(event) => setDistance(event.target.value)}
          inputMode="decimal"
        />
      </label>
      <label>
        <input type="checkbox" checked={copy} onChange={(event) => setCopy(event.target.checked)} />
        Create copy
      </label>
      <button
        type="button"
        disabled={disabled}
        title="Positive: outside closed shapes / left of open paths; negative reverses side"
        onClick={() => {
          try {
            const primitive = offsetDrawing(definition.primitive, Number(distance));
            void save(
              { ...definition, id: copy ? crypto.randomUUID() : definition.id, primitive },
              copy,
            )
              .then((ok) => setStatus(ok ? 'Offset applied.' : 'Offset not applied.'))
              .catch((error) => setStatus(String(error)));
          } catch (error) {
            setStatus(String(error));
          }
        }}
      >
        Offset
      </button>
      {status && <p role="status">{status}</p>}
    </section>
  );
}
