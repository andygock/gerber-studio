import { type GeometryDocument, INTEGER_SCALE } from '@gerber-studio/geometry';
import { useId } from 'react';
import {
  type GridEdit,
  type GridFitDimensions,
  gridDimensions,
  type gridField,
  validateGrid,
} from '../artwork/stencil-grid';
import { inverseFrame } from '../artwork/stencil-shapes';
import { StencilDrawingDimension } from './StencilDrawingDimension';
import styles from './StencilGridDrawing.module.css';
import {
  drawingNumber,
  StencilDrawingMarker,
  StencilDrawingScale,
  type StencilDrawingTarget,
  StencilOpeningContours,
} from './StencilOpeningDrawing';

export type GridDrawingField = ReturnType<typeof gridField>;

const drawingX = 516;
const drawingY = 181;

// Put both operands in the source's grid frame. The result must never fit or recenter independently.
export function StencilGridDrawing({
  target,
  field,
  result,
  fitted,
  edit,
  previousResult,
  showOriginal,
  showResult,
}: {
  target: StencilDrawingTarget | undefined;
  field: GridDrawingField | undefined;
  result: GeometryDocument | undefined;
  fitted: GridFitDimensions | undefined;
  edit: GridEdit;
  previousResult: boolean;
  showOriginal: boolean;
  showResult: boolean;
}) {
  const arrowId = useId();
  const arrow = `url(#${arrowId})`;
  const bounds = field?.local.boundsMm;
  const width = bounds ? bounds.max.x - bounds.min.x : 0;
  const height = bounds ? bounds.max.y - bounds.min.y : 0;
  const scale = Math.min(480 / width, 182 / height);
  const geometry = target && field && bounds && width > 0 && height > 0;
  const left = drawingX - (scale * width) / 2;
  const right = drawingX + (scale * width) / 2;
  const top = drawingY - (scale * height) / 2;
  const bottom = drawingY + (scale * height) / 2;
  const dimensions = (() => {
    if (!geometry || !bounds || previousResult || !showResult) return;
    if (fitted) return fitted;
    if (edit.coveragePercent !== null) return;
    try {
      validateGrid(edit);
      const nominal = gridDimensions(edit, bounds);
      validateGrid(nominal.edit);
      if (
        Math.min(nominal.cellWidth, nominal.cellHeight) > 1 / INTEGER_SCALE &&
        nominal.edit.radiusMm < Math.min(nominal.cellWidth, nominal.cellHeight) / 2
      )
        return { ...nominal.edit, cellWidth: nominal.cellWidth, cellHeight: nominal.cellHeight };
    } catch {
      // The dialog status reports invalid settings. Avoid drawing misleading construction lines.
    }
  })();
  const gridTransform = field
    ? `rotate(${(-field.angle * 180) / Math.PI}) translate(${-field.centre.x} ${-field.centre.y})`
    : '';
  const centreX = bounds ? (bounds.min.x + bounds.max.x) / 2 : 0;
  const centreY = bounds ? (bounds.min.y + bounds.max.y) / 2 : 0;
  const fit = `translate(${drawingX} ${drawingY}) scale(${scale} ${-scale}) translate(${-centreX} ${-centreY})`;
  const worldScale = target ? Math.hypot(target.placement.a, target.placement.b) : 1;
  const inverse = target && inverseFrame(target.placement);
  const matrix =
    inverse &&
    `matrix(${inverse.a} ${inverse.b} ${inverse.c} ${inverse.d} ${inverse.x} ${inverse.y})`;
  const angle = Number.isFinite(edit.rotationDegrees)
    ? (((edit.rotationDegrees % 360) + 540) % 360) - 180
    : 0;
  const radians = (angle * Math.PI) / 180;
  const mx = dimensions ? dimensions.marginXmm * scale : 0;
  const my = dimensions ? dimensions.marginYmm * scale : 0;
  const wx = dimensions ? dimensions.webXmm * scale : 0;
  const wy = dimensions ? dimensions.webYmm * scale : 0;
  const rr = dimensions ? dimensions.radiusMm * scale : 0;
  const cellWidth = dimensions ? dimensions.cellWidth * scale : 0;
  const cellHeight = dimensions ? dimensions.cellHeight * scale : 0;
  const webX = left + mx + cellWidth;
  const webY = top + my + cellHeight;
  const cornerX = right - mx;
  const cornerY = bottom - my;
  const radiusX = cornerX - rr + rr / Math.SQRT2;
  const radiusY = cornerY - rr + rr / Math.SQRT2;
  const stub = Math.min(12, cellWidth / 2, cellHeight / 2);
  return (
    <svg
      className={styles.drawing}
      viewBox="0 0 1000 380"
      role="img"
      aria-label={
        geometry && result && showResult
          ? `${showOriginal ? 'Original opening overlaid with the' : 'Showing the'} ${previousResult ? 'previous ' : ''}clipped openings.`
          : geometry && showOriginal
            ? 'Showing the original opening.'
            : 'No opening contours displayed.'
      }
    >
      <StencilDrawingMarker id={arrowId} />
      {geometry && (
        <>
          <StencilOpeningContours
            original={target.working}
            result={result}
            fit={fit}
            frame={gridTransform}
            resultTransform={matrix}
            previous={previousResult}
            showOriginal={showOriginal}
            showResult={showResult}
          />
          <rect
            className={styles.field}
            x={left}
            y={top}
            width={right - left}
            height={bottom - top}
          />
          <text x="26" y="280">
            {drawingNumber(width * worldScale)} × {drawingNumber(height * worldScale)} mm along grid
            axes
          </text>
          <StencilDrawingScale width={width * worldScale} pixelsPerMm={scale / worldScale} />
        </>
      )}
      {!geometry && (
        <text x={drawingX} y={drawingY} textAnchor="middle">
          {target ? 'Grid drawing unavailable for this rotation.' : 'No opening to draw.'}
        </text>
      )}
      {dimensions && (
        <g className={styles.nominalGuide}>
          {/* Project the fitted faces where rounded corners or clipping remove their intersections. */}
          <path
            d={`M ${left + mx} ${cornerY - stub} v ${stub} h ${stub}
            M ${cornerX - stub} ${top + my} h ${stub} v ${stub}`}
          />
          <rect
            x={cornerX - cellWidth}
            y={cornerY - cellHeight}
            width={cellWidth}
            height={cellHeight}
            rx={rr}
          />
          {edit.columns > 1 && (
            <path
              d={`M ${webX} ${cornerY} v ${-cellHeight / 2} M ${webX + wx} ${cornerY} v ${-cellHeight / 2}`}
            />
          )}
          {edit.rows > 1 && (
            <path
              d={`M ${cornerX} ${webY} h ${-cellWidth / 2} M ${cornerX} ${webY + wy} h ${-cellWidth / 2}`}
            />
          )}
        </g>
      )}
      <g className={styles.dimension}>
        {dimensions && (
          <>
            <StencilDrawingDimension
              axis="x"
              start={left}
              end={left + mx}
              from={bottom}
              endFrom={cornerY}
              rail={293}
              arrow={arrow}
            />
            <path d={`M ${left + mx / 2} 293 L 422 318`} />
            <StencilDrawingDimension
              axis="y"
              start={top}
              end={top + my}
              from={right}
              endFrom={cornerX}
              rail={778}
              arrow={arrow}
            />
            <path d={`M 778 ${top + my / 2} L 795 149 H 822`} />
            {edit.columns > 1 && (
              <g aria-label="Horizontal web dimension">
                <StencilDrawingDimension
                  axis="x"
                  start={webX}
                  end={webX + wx}
                  from={bottom - my}
                  rail={311}
                  arrow={arrow}
                />
                <path d={`M ${webX + wx / 2} 311 L 638 318`} />
              </g>
            )}
            {edit.rows > 1 && (
              <g aria-label="Vertical web dimension">
                <StencilDrawingDimension
                  axis="y"
                  start={webY}
                  end={webY + wy}
                  from={right - mx}
                  rail={778}
                  arrow={arrow}
                />
                <path d={`M 778 ${webY + wy / 2} L 795 219 H 822`} />
              </g>
            )}
            <path d={`M 822 293 H 798 L ${radiusX} ${radiusY}`} markerEnd={arrow} />
            {rr > 0 && <path d={`M ${cornerX - rr} ${cornerY - rr} L ${radiusX} ${radiusY}`} />}
          </>
        )}
        <g transform="translate(91 332)">
          <path
            className={styles.referenceAxis}
            d={`M 0 0 L ${28 * Math.cos(radians)} ${28 * Math.sin(radians)}`}
          />
          <path d="M 0 0 H 48" markerEnd={arrow} />
          {!!angle && (
            <path
              d={`M ${22 * Math.cos(radians)} ${22 * Math.sin(radians)} A 22 22 0 0 ${angle < 0 ? 1 : 0} 22 0`}
              markerEnd={arrow}
            />
          )}
          <path d="M 53 0 H 109" />
        </g>
      </g>
      <text x="26" y="373">
        Dashed: aperture X · Solid: grid X
      </text>
    </svg>
  );
}
