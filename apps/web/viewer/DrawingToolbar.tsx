'use client';
import { DrawingPictogram } from './DrawingPictogram';
import styles from './DrawingToolbar.module.css';
import type { DrawingKind } from './drawing-input';
import { drawingTools } from './drawing-input';

// Pictograms keep the bar compact; explicit names and native tooltips preserve discoverability and keyboard access.
export function DrawingToolbar({
  disabled,
  arrayDisabled,
  active,
  start,
  width,
  onWidth,
  polarity,
  onPolarity,
  ortho,
  onOrtho,
  increment,
  onIncrement,
  onRectArray,
  onPolarArray,
}: {
  disabled: boolean;
  arrayDisabled?: boolean;
  active?: DrawingKind | undefined;
  start: (kind: DrawingKind) => void;
  width: number;
  onWidth: (value: number) => void;
  polarity: 'dark' | 'clear';
  onPolarity: (value: 'dark' | 'clear') => void;
  ortho: boolean;
  onOrtho: (value: boolean) => void;
  increment: number;
  onIncrement: (value: number) => void;
  onRectArray: () => void;
  onPolarArray: () => void;
}) {
  return (
    <fieldset className={styles.bar} aria-label="Drawing tools">
      {drawingTools.map((kind) => (
        <button
          key={kind}
          type="button"
          disabled={disabled}
          aria-label={kind.charAt(0).toUpperCase() + kind.slice(1)}
          title={`${kind.charAt(0).toUpperCase() + kind.slice(1)} (${kind === 'polyline' ? 'PLINE' : kind.toUpperCase()})`}
          aria-pressed={active === kind}
          onClick={() => start(kind)}
        >
          <DrawingPictogram kind={kind} />
        </button>
      ))}
      <button
        type="button"
        disabled={arrayDisabled ?? disabled}
        aria-label="Rect array"
        title="Rectangular array (ARRAYRECT)"
        onClick={onRectArray}
      >
        <DrawingPictogram kind="rect-array" />
      </button>
      <button
        type="button"
        disabled={arrayDisabled ?? disabled}
        aria-label="Polar array"
        title="Polar array (ARRAYPOLAR)"
        onClick={onPolarArray}
      >
        <DrawingPictogram kind="polar-array" />
      </button>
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
        <select
          aria-label="Drawing operation"
          title="Drawing operation"
          value={polarity}
          onChange={(event) => onPolarity(event.target.value as 'dark' | 'clear')}
        >
          <option value="dark">Add material</option>
          <option value="clear">Cut hole</option>
        </select>
      </label>
      <button
        type="button"
        aria-label="Ortho"
        aria-pressed={ortho}
        title="Ortho (F8)"
        onClick={() => onOrtho(!ortho)}
      >
        <DrawingPictogram kind="ortho" />
      </button>
      <label>
        Angle{' '}
        <select
          aria-label="Drawing angle increment"
          value={increment}
          onChange={(event) => onIncrement(Number(event.target.value))}
        >
          <option value={0}>Off</option>
          {[15, 30, 45, 90].map((angle) => (
            <option key={angle} value={angle}>
              {angle}°
            </option>
          ))}
        </select>
      </label>
    </fieldset>
  );
}
