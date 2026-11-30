import type { DrawingDefinition } from '@gerber-studio/shared';
import { useState } from 'react';
import { offsetDrawing } from '../artwork/drawing-offset';
import { Tooltip } from '../ui/Tooltip';
import styles from './DrawingPanel.module.css';
import { finiteNumberText, useSessionSetting } from './session-setting';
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
  const [distance, setDistance] = useSessionSetting<string>(
      'draw.offset.distance',
      '1',
      (value) =>
        finiteNumberText(value) && Number(value) !== 0 && Math.abs(Number(value)) <= 1_000_000,
    ),
    [copy, setCopy] = useSessionSetting(
      'draw.offset.copy',
      true,
      (value) => typeof value === 'boolean',
    ),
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
      <Tooltip
        asChild
        description="Positive: outside closed shapes / left of open paths; negative reverses side"
      >
        <button
          type="button"
          disabled={disabled}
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
      </Tooltip>
      {status && <p role="status">{status}</p>}
    </section>
  );
}
