import { contourPath } from '@gerber-studio/exporter-svg';
import type { GeometryDocument } from '@gerber-studio/geometry';
import { type ReactNode, useMemo, useState } from 'react';
import { validGridCounts } from '../artwork/stencil-grid';
import type { stencilTargetFrame } from '../artwork/stencil-modifications';
import styles from './StencilGridDrawing.module.css';
import { StencilNumberInput } from './StencilNumberInput';

export type StencilDrawingTarget = ReturnType<typeof stencilTargetFrame>;

export interface DrawingVisibility {
  showOriginal: boolean;
  showResult: boolean;
}

export function StencilDrawingSheet({
  resultLabel,
  previous,
  drawing,
  children,
}: {
  resultLabel: string;
  previous: boolean;
  drawing: (visibility: DrawingVisibility) => ReactNode;
  children: ReactNode;
}) {
  const [showOriginal, setShowOriginal] = useState(true);
  const [showResult, setShowResult] = useState(true);
  return (
    <div className={styles.sheet}>
      {drawing({ showOriginal, showResult })}
      <fieldset className={styles.legend}>
        <legend>Opening overlay</legend>
        <label>
          <input
            type="checkbox"
            checked={showOriginal}
            onChange={(e) => setShowOriginal(e.target.checked)}
          />
          <span className={styles.originalSwatch} aria-hidden="true" />
          Original opening
        </label>
        <label>
          <input
            type="checkbox"
            checked={showResult}
            onChange={(e) => setShowResult(e.target.checked)}
          />
          <span
            className={previous ? styles.previousSwatch : styles.resultSwatch}
            aria-hidden="true"
          />
          {previous ? `Previous ${resultLabel.toLowerCase()}` : resultLabel}
        </label>
      </fieldset>
      {children}
    </div>
  );
}

// Keep the original and result in one drawing transform so the overlay shares its origin and scale.
export function StencilOpeningContours({
  original,
  result,
  fit,
  frame,
  resultTransform,
  previous,
  showOriginal,
  showResult,
}: DrawingVisibility & {
  original: GeometryDocument;
  result: GeometryDocument | undefined;
  fit: string;
  frame?: string;
  resultTransform?: string | undefined;
  previous: boolean;
}) {
  const before = useMemo(() => original.contours.map(contourPath).join(' '), [original]);
  const after = useMemo(() => result?.contours.map(contourPath).join(' '), [result]);
  return (
    <g transform={fit}>
      <g transform={frame}>
        {showOriginal && <path className={styles.original} d={before} />}
        {showResult && after && (
          <path
            className={previous ? styles.previousResult : styles.result}
            d={after}
            transform={resultTransform}
          />
        )}
        {showOriginal && <path className={styles.originalOutline} d={before} />}
      </g>
    </g>
  );
}

export function StencilDrawingMarker({ id }: { id: string }) {
  return (
    <defs>
      <marker
        id={id}
        viewBox="0 0 6 6"
        refX="6"
        refY="3"
        markerWidth="6"
        markerHeight="6"
        orient="auto-start-reverse"
      >
        <path className={styles.arrow} d="M 0 0 L 6 3 L 0 6 Z" />
      </marker>
    </defs>
  );
}

export function StencilDrawingScale({
  width,
  pixelsPerMm,
}: {
  width: number;
  pixelsPerMm: number;
}) {
  const quarter = width / 4;
  const power = 10 ** Math.floor(Math.log10(quarter));
  const length = ([5, 2, 1].find((n) => n * power <= quarter) ?? 1) * power;
  const pixels = length * pixelsPerMm;
  return (
    <>
      <path className={styles.scaleBar} d={`M 27 289 v 8 h ${pixels} v -8`} />
      <text x={37 + pixels} y="300">
        {drawingNumber(length)} mm
      </text>
    </>
  );
}

export const drawingNumber = (value: number) => Number(value.toPrecision(4)).toString();

export function StencilGridLayout({
  rows,
  columns,
  onChange,
}: {
  rows: number;
  columns: number;
  onChange: (key: 'rows' | 'columns', value: number) => void;
}) {
  const count = (key: 'rows' | 'columns', label: string, current: number, canIncrease: boolean) => (
    <div className={styles.countRow}>
      <span>{label}</span>
      <button
        type="button"
        aria-label={`Decrease grid ${key}`}
        disabled={!Number.isInteger(current) || current <= 1}
        onClick={() => onChange(key, current - 1)}
      >
        −
      </button>
      <StencilNumberInput
        label={`Grid ${key}`}
        step="1"
        value={current}
        onChange={(value) => onChange(key, value)}
      />
      <button
        type="button"
        aria-label={`Increase grid ${key}`}
        disabled={!canIncrease}
        onClick={() => onChange(key, current + 1)}
      >
        +
      </button>
    </div>
  );
  return (
    <fieldset className={styles.gridLayout}>
      <legend>Grid layout</legend>
      {count('columns', 'Columns', columns, validGridCounts(rows, columns + 1))}
      {count('rows', 'Rows', rows, validGridCounts(rows + 1, columns))}
    </fieldset>
  );
}
