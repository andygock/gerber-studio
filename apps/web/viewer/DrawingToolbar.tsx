'use client';
import styles from './DrawingToolbar.module.css';
import type { DrawingKind } from './drawing-input';
import { drawingTools } from './drawing-input';

// Small text buttons retain discoverable names and keyboard access without introducing a second editor.
export function DrawingToolbar({
  disabled,
  active,
  start,
  width,
  onWidth,
  polarity,
  onPolarity,
}: {
  disabled: boolean;
  active?: DrawingKind | undefined;
  start: (kind: DrawingKind) => void;
  width: number;
  onWidth: (value: number) => void;
  polarity: 'dark' | 'clear';
  onPolarity: (value: 'dark' | 'clear') => void;
}) {
  return (
    <fieldset className={styles.bar} aria-label="Drawing tools">
      {drawingTools.map((kind) => (
        <button
          key={kind}
          type="button"
          disabled={disabled}
          aria-pressed={active === kind}
          onClick={() => start(kind)}
        >
          {kind === 'polyline' ? 'Polyline' : kind.charAt(0).toUpperCase() + kind.slice(1)}
        </button>
      ))}
      <label>
        Width{' '}
        <input
          aria-label="Drawing width (mm)"
          type="number"
          min="0.000001"
          max="1000000"
          step="0.1"
          value={width}
          onChange={(event) => onWidth(Number(event.target.value))}
        />{' '}
        mm
      </label>
      <label>
        Operation{' '}
        <select
          aria-label="Drawing operation"
          value={polarity}
          onChange={(event) => onPolarity(event.target.value as 'dark' | 'clear')}
        >
          <option value="dark">Add material</option>
          <option value="clear">Cut hole</option>
        </select>
      </label>
    </fieldset>
  );
}
