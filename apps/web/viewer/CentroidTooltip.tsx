import { useLayoutEffect, useRef } from 'react';
import { type CentroidHit, centroidHitRadius } from '../pick-and-place/overlay';
import { placeTooltip, type TooltipPoint } from '../ui/tooltip-placement';
import styles from './CentroidTooltip.module.css';

export function CentroidTooltip({
  hit,
  x,
  y,
  pointer,
  width,
  height,
}: {
  hit: CentroidHit;
  x: number;
  y: number;
  pointer: TooltipPoint | undefined;
  width: number;
  height: number;
}) {
  const popup = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = popup.current;
    if (!element) return;
    function position() {
      if (!element) return;
      // Artwork positions here are canvas-local CSS pixels. Keep the entire hit
      // area clear when space allows, using the cursor at the end of the dwell.
      const anchor = {
        left: x - centroidHitRadius,
        top: y - centroidHitRadius,
        right: x + centroidHitRadius,
        bottom: y + centroidHitRadius,
      };
      const placement = placeTooltip(
        anchor,
        anchor,
        element.getBoundingClientRect(),
        { left: 0, top: 0, right: width, bottom: height },
        [],
        pointer,
      );
      element.toggleAttribute('data-positioned', !!placement);
      if (placement) {
        element.style.setProperty('--tooltip-x', `${placement.x}px`);
        element.style.setProperty('--tooltip-y', `${placement.y}px`);
      }
    }

    position();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(position);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [x, y, width, height, pointer]);

  const { point, set } = hit;
  return (
    <div ref={popup} role="tooltip" className={styles.centroidTooltip}>
      <strong>{point.designator}</strong>
      <span>{set.name}</span>
      <span>
        X {point.position.x.toFixed(3)} · Y {point.position.y.toFixed(3)} mm
      </span>
      {point.angle !== null && <span>Rotation {Number(point.angle.toFixed(3))}°</span>}
      {[...new Set(point.fields.map(({ label, value }) => `${label} · ${value}`))].map((detail) => (
        <span key={detail}>{detail}</span>
      ))}
    </div>
  );
}
