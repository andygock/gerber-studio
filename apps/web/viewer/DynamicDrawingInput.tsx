import type { PointMm } from '@gerber-studio/shared';
import { type Ref, useImperativeHandle, useRef, useState } from 'react';
import { Tooltip } from '../ui/Tooltip';
import { toLocal, toWorld } from './coordinates';
import styles from './DynamicDrawingInput.module.css';
import { type DrawingInput, drawingDimension, type drawingPoint } from './drawing-input';

// Draft strings preserve partial numeric entry; only Enter resolves a physical point/primitive.
// Blank fields follow the cursor, while typed fields lock that dimension in the captured UCS.
export interface DynamicDrawingInputHandle {
  begin: (text: string) => void;
  focus: () => void;
}
export function DynamicDrawingInput({
  input,
  cursor,
  position,
  onPoint,
  onPrimitive,
  inputRef,
  onCancel,
  onDraft,
}: {
  input: DrawingInput;
  cursor: PointMm;
  position: PointMm;
  onPoint: (point: PointMm) => void;
  onPrimitive: (primitive: NonNullable<ReturnType<typeof drawingPoint>['primitive']>) => void;
  inputRef?: Ref<DynamicDrawingInputHandle>;
  onCancel?: () => void;
  onDraft?: (values: readonly string[], diameter: boolean) => void;
}) {
  const [values, setValues] = useState(['', '']);
  const [diameter, setDiameter] = useState(input.dimensionMode === 'diameter');
  const firstField = useRef<HTMLInputElement>(null);
  // Canvas typing hands the initial character to the controlled draft, without synthetic DOM mutation.
  useImperativeHandle(inputRef, () => ({
    begin: (text) => {
      setValues([text, '']);
      onDraft?.([text, ''], diameter);
      firstField.current?.focus();
    },
    focus: () => firstField.current?.focus(),
  }));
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
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel?.();
        }
      }}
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
                  dimensionMode: diameter && input.kind === 'circle' ? 'diameter' : 'rectangle',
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
            ref={i === 0 ? firstField : undefined}
            value={values[i]}
            placeholder={live[i]?.toFixed(3)}
            onChange={(event) => {
              const next = values.map((value, index) => (index === i ? event.target.value : value));
              setValues(next);
              onDraft?.(next, diameter);
            }}
          />
        </label>
      ))}
      {input.kind === 'circle' && (
        <Tooltip
          asChild
          description={
            diameter
              ? 'Enter a radius instead of a diameter'
              : 'Enter a diameter instead of a radius'
          }
        >
          <button
            type="button"
            aria-label={diameter ? 'Use radius' : 'Use diameter'}
            onClick={() => {
              setDiameter(!diameter);
              setValues(['', '']);
              onDraft?.(['', ''], !diameter);
            }}
          >
            {diameter ? 'Ø' : 'R'}
          </button>
        </Tooltip>
      )}
      <Tooltip asChild description="Place (Enter)">
        <button type="submit" aria-label="Place">
          ↵
        </button>
      </Tooltip>
      {error && <span role="alert">{error}</span>}
    </form>
  );
}
