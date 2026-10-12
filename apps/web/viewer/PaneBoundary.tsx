import { useRef } from 'react';
import styles from './PaneBoundary.module.css';

// Widths are CSS pixels. Pointer capture keeps resizing active outside the narrow grip.
export function PaneBoundary({
  label,
  width,
  onWidth,
  side,
}: {
  label: string;
  width: number;
  onWidth: (width: number) => void;
  side: 'left' | 'right';
}) {
  const drag = useRef<{ x: number; width: number; pointerId: number } | null>(null);
  const direction = side === 'left' ? 1 : -1;
  const resize = (value: number) => onWidth(Math.max(240, Math.min(480, value)));
  return (
    <hr
      className={styles.boundary}
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={240}
      aria-valuemax={480}
      aria-valuenow={width}
      onPointerDown={(event) => {
        if (event.button !== 0 || drag.current) return;
        event.preventDefault();
        drag.current = { x: event.clientX, width, pointerId: event.pointerId };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (drag.current) resize(drag.current.width + direction * (event.clientX - drag.current.x));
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
      onDoubleClick={() => onWidth(280)}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          resize(
            width + direction * (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 40 : 10),
          );
        } else if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault();
          resize(event.key === 'Home' ? 240 : 480);
        }
      }}
    />
  );
}
