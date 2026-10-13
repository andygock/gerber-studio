import { type ReactNode, useEffect, useRef, useState } from 'react';
import styles from './SplitPanels.module.css';

// Independent scrolling keeps the selected object's properties visible while browsing a long list.
// Fractional sizing follows dock/viewport resizing without storing device-specific pixel heights.
export function SplitPanels({
  primary,
  secondary,
  primaryLabel,
  secondaryLabel,
  resetKey,
  ratio,
  onRatio,
}: {
  primary: ReactNode;
  secondary: ReactNode;
  primaryLabel: string;
  secondaryLabel: string;
  resetKey: string | number | null;
  ratio?: number | undefined;
  onRatio?: ((ratio: number) => void) | undefined;
}) {
  const root = useRef<HTMLDivElement>(null),
    lower = useRef<HTMLElement>(null);
  const [localRatio, setLocalRatio] = useState(0.55);
  const fraction = ratio ?? localRatio;
  const dragging = useRef(false);
  const resize = (value: number) => {
    const next = Math.max(0.25, Math.min(0.75, value));
    setLocalRatio(next);
    onRatio?.(next);
  };
  // A new selection reveals properties from the top without moving the user's list scroll position.
  // biome-ignore lint/correctness/useExhaustiveDependencies: selection identity intentionally resets the independent properties scroll.
  useEffect(() => {
    if (lower.current) lower.current.scrollTop = 0;
  }, [resetKey]);
  return (
    <div
      ref={root}
      className={styles.split}
      style={{
        gridTemplateRows: `minmax(80px, ${fraction}fr) 6px minmax(120px, ${1 - fraction}fr)`,
      }}
    >
      <section className={styles.primary} aria-label={primaryLabel}>
        {primary}
      </section>
      <hr
        className={styles.grip}
        aria-label={`Resize ${secondaryLabel}`}
        aria-orientation="horizontal"
        aria-valuemin={25}
        aria-valuemax={75}
        aria-valuenow={Math.round(fraction * 100)}
        tabIndex={0}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          dragging.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!dragging.current || !root.current) return;
          const rect = root.current.getBoundingClientRect();
          if (rect.height > 0) resize((event.clientY - rect.top) / rect.height);
        }}
        onPointerUp={(event) => {
          dragging.current = false;
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
        onLostPointerCapture={() => {
          dragging.current = false;
        }}
        onDoubleClick={() => resize(0.55)}
        onKeyDown={(event) => {
          if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            resize(
              event.key === 'Home'
                ? 0.25
                : event.key === 'End'
                  ? 0.75
                  : fraction + (event.key === 'ArrowUp' ? -0.05 : 0.05),
            );
          }
        }}
      />
      <section ref={lower} className={styles.secondary} aria-label={secondaryLabel}>
        {secondary}
      </section>
    </div>
  );
}
