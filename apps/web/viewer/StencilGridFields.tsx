import type { GeometryDocument } from '@gerber-studio/geometry';
import {
  type GridEdit,
  type GridFitDimensions,
  type GridLength,
  gridLengths,
} from '../artwork/stencil-grid';
import { linkedStencilValues, withMixedUnit } from '../artwork/stencil-units';
import { type GridDrawingField, StencilGridDrawing } from './StencilGridDrawing';
import styles from './StencilGridDrawing.module.css';
import { StencilNumberInput } from './StencilNumberInput';
import {
  drawingNumber,
  StencilDrawingSheet,
  type StencilDrawingTarget,
  StencilGridLayout,
} from './StencilOpeningDrawing';

const lengthLabels: Record<GridLength, string> = {
  marginXmm: 'Horizontal edge margin',
  marginYmm: 'Vertical edge margin',
  webXmm: 'Horizontal web',
  webYmm: 'Vertical web',
  radiusMm: 'Cell corner radius',
};

// Keep the editable settings when coverage changes. Fitted figures belong to the current sample.
export function StencilGridFields({
  edit,
  onChange,
  combineUnits,
  target,
  grid,
  result,
  fitted,
  previousResult,
}: {
  edit: GridEdit;
  onChange: (edit: GridEdit) => void;
  combineUnits: boolean;
  target: StencilDrawingTarget | undefined;
  grid: GridDrawingField | undefined;
  result: GeometryDocument | undefined;
  fitted: GridFitDimensions | undefined;
  previousResult: boolean;
}) {
  const bounds = grid?.local.boundsMm;
  const width = bounds ? bounds.max.x - bounds.min.x : 0;
  const height = bounds ? bounds.max.y - bounds.min.y : 0;
  const proportional = edit.dimensionUnits === 'percent';
  const length = (label: string, key: GridLength) => {
    const span = key === 'radiusMm' ? Math.min(width, height) : key.includes('X') ? width : height;
    const automatic = edit.coverageSolve === key;
    const measured = fitted?.[key];
    const fittedPercent = span > 0 && measured !== undefined ? (100 * measured) / span : undefined;
    const [primary, secondary] = automatic
      ? proportional
        ? [fittedPercent, measured]
        : [measured, fittedPercent]
      : combineUnits
        ? [edit[key], edit.mixedUnits?.[key]]
        : linkedStencilValues(edit[key], edit.mixedUnits?.[key], proportional, span);
    const unit = proportional ? '%' : 'mm';
    const other = proportional ? 'mm' : '%';
    return (
      <fieldset key={key} className={`${styles.control} ${styles[key]}`}>
        <legend>
          {label}
          {automatic ? ' (auto)' : ''}
        </legend>
        <div className={styles.length}>
          <div>
            <StencilNumberInput
              label={`${label} (${unit})`}
              disabled={automatic}
              step={proportional ? 'any' : '0.01'}
              value={primary}
              onChange={(n) =>
                onChange({ ...(combineUnits ? edit : withMixedUnit(edit, key, 0)), [key]: n })
              }
            />
            <span aria-hidden="true">{unit}</span>
          </div>
          {combineUnits && !automatic && <span aria-hidden="true">+</span>}
          <div>
            <StencilNumberInput
              label={`${label}${combineUnits && !automatic ? ' adjustment' : ''} (${other})`}
              disabled={automatic || (!combineUnits && !span)}
              step={proportional ? '0.01' : 'any'}
              value={secondary}
              onChange={(value) =>
                onChange(
                  withMixedUnit(
                    combineUnits ? edit : { ...edit, [key]: 0 },
                    key,
                    combineUnits && Number.isNaN(value) ? 0 : value,
                  ),
                )
              }
            />
            <span aria-hidden="true">{other}</span>
          </div>
        </div>
        {edit.coveragePercent !== null &&
          !edit.coverageSolve &&
          measured !== undefined &&
          (key !== 'webXmm' || edit.columns > 1) &&
          (key !== 'webYmm' || edit.rows > 1) && (
            <div className={styles.fittedDimension}>Grid {drawingNumber(measured)} mm</div>
          )}
      </fieldset>
    );
  };
  return (
    <>
      <StencilDrawingSheet
        resultLabel="Clipped panes"
        previous={previousResult}
        drawing={(visibility) => (
          <StencilGridDrawing
            target={target}
            field={grid}
            result={result}
            fitted={fitted}
            edit={edit}
            previousResult={previousResult}
            {...visibility}
          />
        )}
      >
        <StencilGridLayout
          rows={edit.rows}
          columns={edit.columns}
          onChange={(key, value) => onChange({ ...edit, [key]: value })}
        />
        {gridLengths.map((key) => length(lengthLabels[key], key))}
        <div className={`${styles.control} ${styles.rotation}`}>
          <StencilNumberInput
            caption="Grid rotation (°)"
            label="Grid rotation (degrees)"
            step="1"
            value={edit.rotationDegrees}
            onChange={(rotationDegrees) => onChange({ ...edit, rotationDegrees })}
          />
        </div>
      </StencilDrawingSheet>
      <div className={styles.coverage}>
        <label>
          Coverage reference
          <select
            aria-label="Grid coverage reference"
            value={edit.coverageReference}
            onChange={(e) =>
              onChange({
                ...edit,
                coverageReference: e.target.value as GridEdit['coverageReference'],
              })
            }
          >
            <option value="original">Original paste opening</option>
            <option value="copper">Explicitly paired copper pad</option>
          </select>
        </label>
        <StencilNumberInput
          caption="Target coverage (%) — optional"
          label="Grid target coverage (%)"
          value={edit.coveragePercent}
          onChange={(value) => {
            if (Number.isNaN(value)) {
              const { coverageSolve: _automatic, ...settings } = edit;
              onChange({ ...settings, coveragePercent: null });
            } else onChange({ ...edit, coveragePercent: value });
          }}
        />
        {edit.coveragePercent !== null && (
          <label>
            Coverage adjustment
            <select
              value={edit.coverageSolve ?? 'uniform'}
              onChange={(event) => {
                const choice = gridLengths.find((key) => key === event.target.value);
                const { coverageSolve: _automatic, ...settings } = edit;
                onChange(choice ? { ...settings, coverageSolve: choice } : settings);
              }}
            >
              <option value="uniform">Shrink panes uniformly</option>
              {gridLengths.map((key) => (
                <option
                  key={key}
                  value={key}
                  disabled={
                    (key === 'webXmm' && edit.columns < 2) || (key === 'webYmm' && edit.rows < 2)
                  }
                >
                  Solve {lengthLabels[key].toLowerCase()}
                </option>
              ))}
            </select>
          </label>
        )}
        <p>
          {edit.coverageSolve &&
            'The auto dimension is calculated per opening. Other settings are held fixed. '}
          Arrows and dashed guides show the fitted grid before clipping.
          {edit.coveragePercent === null &&
            ' Percentages use the grid-axis spans, with the shorter span for radius.'}
        </p>
      </div>
    </>
  );
}
