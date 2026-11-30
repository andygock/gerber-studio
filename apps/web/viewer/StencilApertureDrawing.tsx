import { contourBounds, type GeometryDocument, unionBounds } from '@gerber-studio/geometry';
import { type ReactNode, useId, useMemo } from 'react';
import type { PaneDimensions, StencilEdit } from '../artwork/stencil';
import { inverseFrame, mapAperture } from '../artwork/stencil-shapes';
import { mixedLength } from '../artwork/stencil-units';
import { StencilDrawingDimension } from './StencilDrawingDimension';
import styles from './StencilGridDrawing.module.css';
import {
  type DrawingVisibility,
  drawingNumber,
  StencilDrawingMarker,
  StencilDrawingScale,
  StencilDrawingSheet,
  type StencilDrawingTarget,
  StencilOpeningContours,
} from './StencilOpeningDrawing';

type ApertureDrawingMode = 'offset' | 'dimensions' | 'area' | 'panes' | 'target';
type PaneEdit = Extract<StencilEdit, { kind: 'panes' }>;
type DrawingBounds = { left: number; right: number; top: number; bottom: number };
const centre = { x: 516, y: 181 };

function paneBridge(
  edit: PaneEdit,
  original: DrawingBounds,
  pieces: readonly DrawingBounds[],
  scale: number,
  solved: PaneDimensions | undefined,
) {
  const width = original.right - original.left;
  const height = original.bottom - original.top;
  const shortSide = Math.min(width, height) / scale;
  const inset =
    (solved?.insetMm ?? mixedLength(edit.insetMm, edit.mixedUnits?.inset, false, shortSide)) *
    scale;
  const web =
    (solved?.webMm ?? mixedLength(edit.webMm, edit.mixedUnits?.web, false, shortSide)) * scale;
  const pitchX = (width - 2 * inset + web) / edit.columns;
  const pitchY = (height - 2 * inset + web) / edit.rows;
  const cells = new Map<number, DrawingBounds>();

  // The bridge centres divide the nominal grid into bins. Coverage shrinks cells
  // towards their centres, and clipping can split a cell or remove it entirely.
  for (const piece of pieces) {
    const column = Math.floor(
      ((piece.left + piece.right) / 2 - original.left - inset + web / 2) / pitchX,
    );
    const row = Math.floor(
      ((piece.top + piece.bottom) / 2 - original.top - inset + web / 2) / pitchY,
    );
    if (column < 0 || column >= edit.columns || row < 0 || row >= edit.rows) continue;
    const index = row * edit.columns + column;
    const cell = cells.get(index);
    cells.set(
      index,
      cell
        ? {
            left: Math.min(cell.left, piece.left),
            right: Math.max(cell.right, piece.right),
            top: Math.min(cell.top, piece.top),
            bottom: Math.max(cell.bottom, piece.bottom),
          }
        : piece,
    );
  }

  // Prefer the lowest, rightmost horizontal pair so the witnesses run down to
  // the lower rail. If clipping leaves only vertical neighbours, use the side rail.
  for (const axis of ['x', 'y'] as const) {
    for (let index = edit.rows * edit.columns - 1; index >= 0; index--) {
      if (axis === 'x' && index % edit.columns === 0) continue;
      const next = cells.get(index);
      const prior = cells.get(index - (axis === 'x' ? 1 : edit.columns));
      if (!prior || !next) continue;
      const gap =
        axis === 'x'
          ? { axis, start: prior.right, end: next.left, from: prior.bottom, endFrom: next.bottom }
          : { axis, start: prior.bottom, end: next.top, from: prior.right, endFrom: next.right };
      if (gap.end > gap.start) return gap;
    }
  }
}

function StencilPaneDimensions({
  edit,
  original,
  result,
  pieces,
  scale,
  worldScale,
  solved,
  arrow,
}: {
  edit: PaneEdit;
  original: DrawingBounds;
  result: DrawingBounds;
  pieces: readonly DrawingBounds[];
  scale: number;
  worldScale: number;
  solved: PaneDimensions | undefined;
  arrow: string;
}) {
  const bridge = paneBridge(edit, original, pieces, scale, solved);
  const right = original.right;
  const clearance = Math.max(0, right - result.right);
  const measured = (pixels: number) => `Result ${drawingNumber((pixels * worldScale) / scale)} mm`;

  // The projected bounds give an axis clearance even when the opening is curved.
  // The input rows sit on the 20% and 80% rails and retain the editable settings.
  return (
    <>
      <g aria-label="Boundary inset dimension">
        <StencilDrawingDimension
          axis="x"
          start={right - clearance}
          end={right}
          from={result.top}
          endFrom={original.top}
          rail={76}
          arrow={arrow}
        />
        <path d={`M ${right + 12} 76 H 822`} />
        <text className={styles.detailCaption} x="822" y="69" textAnchor="end">
          {measured(clearance)}
        </text>
      </g>
      {bridge && (
        <g aria-label="Bridge width dimension">
          <StencilDrawingDimension
            {...bridge}
            rail={bridge.axis === 'x' ? 304 : 778}
            arrow={arrow}
          />
          <path
            d={
              bridge.axis === 'x'
                ? `M ${bridge.end + 12} 304 H 822`
                : `M 778 ${(bridge.start + bridge.end) / 2} L 802 304 H 822`
            }
          />
          <text className={styles.detailCaption} x="822" y="297" textAnchor="end">
            {measured(bridge.end - bridge.start)}
          </text>
        </g>
      )}
    </>
  );
}

export function StencilApertureDrawing({
  mode,
  target,
  result,
  previous,
  boundaryChange,
  paneEdit,
  paneDimensions,
  shortAxis,
  children,
}: {
  mode: ApertureDrawingMode;
  target: StencilDrawingTarget | undefined;
  result: GeometryDocument | undefined;
  previous: boolean;
  boundaryChange: number;
  paneEdit: PaneEdit | undefined;
  paneDimensions: PaneDimensions | undefined;
  shortAxis: 'x' | 'y';
  children: ReactNode;
}) {
  const original = target?.working;
  // The Worker publishes world-space output. Project back into the original working frame to
  // measure along the recipe axes, including inherited rotation, mirroring and scale.
  const localResult = useMemo(
    // This display projection can enlarge screen coordinates without changing the admitted output.
    () =>
      result && target
        ? mapAperture({ ...result, approximated: false }, inverseFrame(target.placement))
        : undefined,
    [result, target],
  );
  const bounds = original?.boundsMm;
  const resultBounds = localResult?.boundsMm;
  const fitBounds = bounds && unionBounds([bounds, resultBounds ?? null]);
  const arrowId = useId();
  const arrow = `url(#${arrowId})`;
  const panes = mode === 'panes';
  const originalEdge = 783;
  const resultEdge =
    originalEdge - (Number.isFinite(boundaryChange) ? Math.sign(boundaryChange) * 17 : 0);
  const size = mode === 'dimensions' || mode === 'target';
  const geometry = original && bounds && fitBounds;
  const scale = fitBounds
    ? Math.min(480 / (fitBounds.max.x - fitBounds.min.x), 182 / (fitBounds.max.y - fitBounds.min.y))
    : 1;
  const x = fitBounds ? (fitBounds.min.x + fitBounds.max.x) / 2 : 0;
  const y = fitBounds ? (fitBounds.min.y + fitBounds.max.y) / 2 : 0;
  const fit = `translate(${centre.x} ${centre.y}) scale(${scale} ${-scale}) translate(${-x} ${-y})`;
  const worldScale = target ? Math.hypot(target.placement.a, target.placement.b) : 1;
  const measure = (extent: NonNullable<GeometryDocument['boundsMm']>) => ({
    left: centre.x + (extent.min.x - x) * scale,
    right: centre.x + (extent.max.x - x) * scale,
    top: centre.y - (extent.max.y - y) * scale,
    bottom: centre.y - (extent.min.y - y) * scale,
  });
  const dims = resultBounds ? measure(resultBounds) : undefined;
  const originalDims = bounds ? measure(bounds) : undefined;
  const width = bounds ? (bounds.max.x - bounds.min.x) * worldScale : 0;
  const height = bounds ? (bounds.max.y - bounds.min.y) * worldScale : 0;
  const resultName = panes ? 'clipped openings' : 'modified opening';
  const dimensions = (d: NonNullable<typeof dims>, axis: 'x' | 'y', rail: number) => (
    <StencilDrawingDimension
      axis={axis}
      start={axis === 'x' ? d.left : d.top}
      end={axis === 'x' ? d.right : d.bottom}
      from={axis === 'x' ? d.bottom : d.right}
      rail={rail}
      arrow={arrow}
    />
  );
  const svg = ({ showOriginal, showResult }: DrawingVisibility) => (
    <svg
      className={styles.drawing}
      viewBox="0 0 1000 380"
      role="img"
      aria-label={
        geometry && localResult && showResult
          ? `${showOriginal ? 'Original opening overlaid with the' : 'Showing the'} ${previous ? 'previous ' : ''}${resultName}.`
          : geometry && showOriginal
            ? 'Showing the original opening.'
            : 'No opening contours displayed.'
      }
    >
      <StencilDrawingMarker id={arrowId} />
      {geometry ? (
        <>
          <StencilOpeningContours
            original={original}
            result={localResult}
            fit={fit}
            previous={previous}
            showOriginal={showOriginal}
            showResult={showResult}
          />
          {mode === 'area' && target && (
            <>
              <text x="26" y="232">
                Original area {drawingNumber(target.input.areaMm2)} mm²
              </text>
              {result && (
                <text x="26" y="252">
                  {previous ? 'Previous' : 'Result'} area {drawingNumber(result.areaMm2)} mm²
                </text>
              )}
            </>
          )}
          <text x="26" y="280">
            {drawingNumber(width)} × {drawingNumber(height)} mm original
          </text>
          <StencilDrawingScale width={width} pixelsPerMm={scale / worldScale} />
        </>
      ) : (
        <text x={centre.x} y={centre.y} textAnchor="middle">
          No opening to draw.
        </text>
      )}
      <g className={styles.dimension}>
        {dims && showResult && (
          <>
            {size && dimensions(dims, 'x', 306)}
            {size && dimensions(dims, 'y', 793)}
            {(size || (mode === 'area' && shortAxis === 'x')) && (
              <path d={`M ${(dims.left + dims.right) / 2} 306 L 516 318`} />
            )}
            {(size || (mode === 'area' && shortAxis === 'y')) && (
              <path d={`M 793 ${(dims.top + dims.bottom) / 2} L 813 178 H 822`} />
            )}
            {mode === 'area' && originalDims && (
              <>
                {showOriginal && (
                  <g className={styles.referenceAxis}>
                    {dimensions(originalDims, shortAxis, shortAxis === 'x' ? 290 : 776)}
                  </g>
                )}
                {dimensions(dims, shortAxis, shortAxis === 'x' ? 306 : 793)}
              </>
            )}
          </>
        )}
        {paneEdit && originalDims && dims && localResult && showResult && !previous && (
          <StencilPaneDimensions
            edit={paneEdit}
            original={originalDims}
            result={dims}
            pieces={localResult.contours
              .filter(({ depth }) => depth % 2 === 0)
              .map((contour) => measure(contourBounds(contour)))}
            scale={scale}
            worldScale={worldScale}
            solved={paneDimensions}
            arrow={arrow}
          />
        )}
        {mode === 'offset' && (
          <>
            {/* A straight-edge section describes the setting even when the real boundary is curved,
                clipped or has no face parallel to a drawing axis. The overlay stays to scale. */}
            <text x="760" y="86" className={styles.detailCaption}>
              Edge detail (schematic)
            </text>
            {resultEdge !== originalEdge && (
              <path className={styles.referenceAxis} d={`M ${originalEdge} 100 v 30`} />
            )}
            <path d={`M ${resultEdge} 100 v 30`} />
            <StencilDrawingDimension
              axis="x"
              start={Math.min(originalEdge, resultEdge)}
              end={Math.max(originalEdge, resultEdge)}
              from={130}
              rail={146}
              arrow={arrow}
            />
            <path d="M 804 146 h 16" />
          </>
        )}
      </g>
    </svg>
  );
  return (
    <StencilDrawingSheet
      resultLabel={panes ? 'Clipped panes' : 'Modified opening'}
      previous={previous}
      drawing={svg}
    >
      {children}
    </StencilDrawingSheet>
  );
}
