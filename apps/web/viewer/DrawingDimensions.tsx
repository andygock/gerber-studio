import type { DrawingDefinition, DrawingPrimitive, PointMm } from '@gerber-studio/shared';
import { useState } from 'react';
import styles from './DynamicDrawingInput.module.css';

// An annotation edits its source definition, never reverse-engineers a merged material contour.
export function DrawingDimensions({
  definition,
  position,
  disabled,
  save,
}: {
  definition: DrawingDefinition;
  position: PointMm;
  disabled: boolean;
  save: (definition: DrawingDefinition) => Promise<boolean>;
}) {
  const [status, setStatus] = useState('');
  const p = definition.primitive;
  const fields: { name: string; value: number; update: (value: number) => DrawingPrimitive }[] = [];
  if (p.kind === 'circle' || p.kind === 'polygon')
    fields.push({ name: 'Radius', value: p.radius, update: (radius) => ({ ...p, radius }) });
  if (p.kind === 'rectangle')
    fields.push(
      { name: 'Width', value: p.width, update: (width) => ({ ...p, width }) },
      { name: 'Height', value: p.height, update: (height) => ({ ...p, height }) },
    );
  if (p.kind === 'line' || p.kind === 'polyline') {
    for (let i = 1; i < p.points.length; i++) {
      const a = p.points[i - 1],
        b = p.points[i];
      if (!a || !b) continue;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      fields.push({
        name: `Segment ${i}`,
        value: length,
        update: (value) => ({
          ...p,
          points: p.points.map((point, index) =>
            index === i
              ? { x: a.x + ((b.x - a.x) * value) / length, y: a.y + ((b.y - a.y) * value) / length }
              : point,
          ),
        }),
      });
    }
  }
  return (
    <section
      className={styles.input}
      style={{ left: Math.max(4, position.x), top: Math.max(4, position.y), flexWrap: 'wrap' }}
      aria-label="Drawing dimensions"
    >
      {fields.map((field) => (
        <label key={field.name}>
          {field.name} (mm)
          <input
            key={`${definition.id}:${field.value}`}
            aria-label={`Dimension ${field.name}`}
            defaultValue={field.value.toFixed(4)}
            disabled={disabled}
            inputMode="decimal"
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              const value = Number(event.currentTarget.value);
              if (!event.currentTarget.value.trim() || !Number.isFinite(value) || value <= 0) {
                setStatus('Enter a positive dimension.');
                return;
              }
              void save({ ...definition, primitive: field.update(value) })
                .then((ok) => setStatus(ok ? 'Dimension applied.' : 'Dimension not applied.'))
                .catch((error) => setStatus(String(error)));
            }}
          />
        </label>
      ))}
      {status && <span role="status">{status}</span>}
    </section>
  );
}
