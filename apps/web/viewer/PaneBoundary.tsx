import { useRef } from 'react';
import styles from './PaneBoundary.module.css';

const sidePaneRange = { minimum: 240, maximum: 480, reset: 280 };

// Sizes are CSS pixels. Pointer capture keeps resizing active outside the narrow grip.
export function PaneBoundary({
  label,
  size,
  onSize,
  edge,
  range = sidePaneRange,
}: {
  label: string;
  size: number;
  onSize: (size: number) => void;
  edge: 'left' | 'right' | 'top';
  range?: { minimum: number; maximum: number; reset: number };
}) {
  const drag = useRef<{ position: number; size: number; pointerId: number } | null>(null);
  const horizontal = edge === 'top';
  const direction = edge === 'left' ? 1 : -1;
  const resize = (value: number) => onSize(Math.max(range.minimum, Math.min(range.maximum, value)));
  return (
    <hr
      className={styles.boundary}
      tabIndex={0}
      aria-label={label}
      aria-orientation={horizontal ? 'horizontal' : 'vertical'}
      aria-valuemin={range.minimum}
      aria-valuemax={range.maximum}
      aria-valuenow={size}
      onPointerDown={(event) => {
        if (event.button !== 0 || drag.current) return;
        event.preventDefault();
        drag.current = {
          position: horizontal ? event.clientY : event.clientX,
          size,
          pointerId: event.pointerId,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const active = drag.current;
        if (!active || active.pointerId !== event.pointerId) return;
        const position = horizontal ? event.clientY : event.clientX;
        resize(active.size + direction * (position - active.position));
      }}
      onPointerUp={(event) => {
        if (!drag.current || drag.current.pointerId !== event.pointerId) return;
        drag.current = null;
        event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onDoubleClick={() => resize(range.reset)}
      onKeyDown={(event) => {
        const previous = horizontal ? 'ArrowUp' : 'ArrowLeft';
        const next = horizontal ? 'ArrowDown' : 'ArrowRight';
        if (event.key === previous || event.key === next) {
          event.preventDefault();
          resize(size + direction * (event.key === next ? 1 : -1) * (event.shiftKey ? 40 : 10));
        } else if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault();
          resize(event.key === 'Home' ? range.minimum : range.maximum);
        }
      }}
    />
  );
}
