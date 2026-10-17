import type { GridEdit } from '../artwork/stencil-grid';
import styles from './StencilWorkspace.module.css';
// Cells shrink homothetically for target coverage, including their corner radius; margins and pitches stay fixed.
export function StencilGridFields({
  edit,
  onChange,
}: {
  edit: GridEdit;
  onChange: (edit: GridEdit) => void;
}) {
  const proportional = edit.dimensionUnits === 'percent';
  const number = (
    label: string,
    key:
      | 'rows'
      | 'columns'
      | 'webXmm'
      | 'webYmm'
      | 'marginXmm'
      | 'marginYmm'
      | 'radiusMm'
      | 'rotationDegrees',
  ) => (
    <div className={styles.proportionField}>
      <span>{label}</span>
      {proportional && ['webXmm', 'webYmm', 'marginXmm', 'marginYmm', 'radiusMm'].includes(key) && (
        <input
          aria-label={`${label} slider`}
          type="range"
          min="0"
          max="50"
          step="0.5"
          value={edit[key]}
          onChange={(e) => onChange({ ...edit, [key]: Number(e.target.value) })}
        />
      )}
      <input
        aria-label={label}
        type="number"
        step="any"
        value={Number.isFinite(edit[key]) ? edit[key] : ''}
        onChange={(e) =>
          onChange({ ...edit, [key]: e.target.value === '' ? Number.NaN : Number(e.target.value) })
        }
      />
    </div>
  );
  return (
    <>
      <div className={styles.pairs}>
        {number('Grid rows', 'rows')}
        {number('Grid columns', 'columns')}
        {number(proportional ? 'Horizontal web (%)' : 'Horizontal web (mm)', 'webXmm')}
        {number(proportional ? 'Vertical web (%)' : 'Vertical web (mm)', 'webYmm')}
        {number(
          proportional ? 'Horizontal edge margin (%)' : 'Horizontal edge margin (mm)',
          'marginXmm',
        )}
        {number(
          proportional ? 'Vertical edge margin (%)' : 'Vertical edge margin (mm)',
          'marginYmm',
        )}
        {number(proportional ? 'Cell corner radius (%)' : 'Cell corner radius (mm)', 'radiusMm')}
        {number('Grid rotation (degrees)', 'rotationDegrees')}
      </div>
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
      <label>
        Target coverage (%) — optional
        <input
          aria-label="Grid target coverage (%)"
          type="number"
          step="any"
          value={edit.coveragePercent ?? ''}
          onChange={(e) =>
            onChange({
              ...edit,
              coveragePercent: e.target.value === '' ? null : Number(e.target.value),
            })
          }
        />
      </label>
      {proportional && (
        <p>
          Webs and margins use each original opening’s grid-axis width/height; radius uses its
          shorter side.
        </p>
      )}
      <p>
        Margins bound the rotated grid field. Actual material clips cells around holes and
        concavities. Coverage shrinks cells and their corner radii about fixed centres.
      </p>
    </>
  );
}
