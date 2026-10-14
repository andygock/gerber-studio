import type { PointMm } from '@gerber-studio/shared';
import { useState } from 'react';
import { toLocal, toWorld } from './coordinates';
import styles from './DynamicDrawingInput.module.css';
import { type DrawingInput, drawingDimension, type drawingPoint } from './drawing-input';

// Draft strings preserve partial numeric entry; only Enter resolves a physical point/primitive.
// Blank fields follow the cursor, while typed fields lock that dimension in the captured UCS.
export function DynamicDrawingInput({
  input,
  cursor,
  position,
  onPoint,
  onPrimitive,
}: {
  input: DrawingInput;
  cursor: PointMm;
  position: PointMm;
  onPoint: (point: PointMm) => void;
  onPrimitive: (primitive: NonNullable<ReturnType<typeof drawingPoint>['primitive']>) => void;
}) {
  const [values, setValues] = useState(['', '']);
  const [diameter, setDiameter] = useState(false);
  const [error, setError] = useState('');
  const base = input.points.at(-1);
  if (!base) return null;
  const local = toLocal(cursor, { ...input.frame, origin: base });
  const radial = input.kind === 'circle' || input.kind === 'polygon';
  const rectangle = input.kind === 'rectangle';
  const labels = radial
    ? [diameter ? 'Diameter' : 'Radius']
    : rectangle
      ? ['Width', 'Height']
      : ['Length', 'Angle'];
  const live = radial
    ? [Math.hypot(local.x, local.y) * (diameter ? 2 : 1)]
    : rectangle
      ? [Math.abs(local.x), Math.abs(local.y)]
      : [Math.hypot(local.x, local.y), (Math.atan2(local.y, local.x) * 180) / Math.PI];
  return (
    <form
      className={styles.input}
      style={{ left: Math.max(4, position.x + 18), top: Math.max(4, position.y + 18) }}
      aria-label="Dynamic dimensions"
      onSubmit={(event) => {
        event.preventDefault();
        try {
          const numbers = labels.map((_, i) => (values[i]?.trim() ? Number(values[i]) : live[i]));
          if (
            !numbers.every((n) => n !== undefined && Number.isFinite(n)) ||
            !(Number(numbers[0]) > 0) ||
            (rectangle && !(Number(numbers[1]) > 0))
          )
            throw new Error('Enter positive dimensions and a finite angle.');
          if (radial || rectangle)
            onPrimitive(
              drawingDimension(
                {
                  ...input,
                  ...(diameter && input.kind === 'circle'
                    ? { dimensionMode: 'diameter' as const }
                    : {}),
                },
                radial ? String(numbers[0]) : numbers.join(','),
              ),
            );
          else {
            const angle = (Number(numbers[1]) * Math.PI) / 180;
            onPoint(
              toWorld(
                {
                  x: Number(numbers[0]) * Math.cos(angle),
                  y: Number(numbers[0]) * Math.sin(angle),
                },
                { ...input.frame, origin: base },
              ),
            );
          }
          setValues(['', '']);
          setError('');
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure));
        }
      }}
    >
      {labels.map((label, i) => (
        <label key={label}>
          {label}
          <input
            aria-label={`Dynamic ${label}`}
            inputMode="decimal"
            value={values[i]}
            placeholder={live[i]?.toFixed(3)}
            onChange={(event) =>
              setValues(values.map((value, index) => (index === i ? event.target.value : value)))
            }
          />
        </label>
      ))}
      {input.kind === 'circle' && (
        <button
          type="button"
          title="Toggle radius/diameter"
          onClick={() => {
            setDiameter(!diameter);
            setValues(['', '']);
          }}
        >
          {diameter ? 'Ø' : 'R'}
        </button>
      )}
      <button type="submit" title="Place (Enter)">
        ↵
      </button>
      {error && <span role="alert">{error}</span>}
    </form>
  );
}
