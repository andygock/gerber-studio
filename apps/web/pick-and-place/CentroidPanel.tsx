import type { PointMm } from '@gerber-studio/shared';
import { useId, useState } from 'react';
import type { MenuAction } from '../viewer/MenuBar';
import { CentroidIconButton, CentroidSideOption } from './CentroidControl';
import styles from './CentroidPanel.module.css';
import { DesignatorBrowser, type PadSelectionControls } from './DesignatorBrowser';
import type { MapLeaderLayout } from './leader-map';
import {
  type CentroidSet,
  type CentroidSideFilter,
  centroidBounds,
  type DesignatorLocatorKey,
} from './model';
import { type CentroidUnit, centroidUnitNames, centroidUnitOptions } from './units';

export type CentroidOperation =
  | { kind: 'move' }
  | { kind: 'rotate'; degrees: number }
  | { kind: 'mirror' };

const sides = ['both', 'top', 'bottom'] as const;

export function CentroidPanel({
  sets,
  active,
  disabled,
  showAngles,
  onAngles,
  designatorsOnly,
  onDesignatorsOnly,
  mapMode,
  onMapMode,
  leaderLayout,
  onLeaderLayout,
  side,
  onSide,
  padSelection,
  clearSelectionAction,
  onActive,
  onVisible,
  onRemove,
  onFit,
  unit,
  suggestedUnit,
  onUnit,
  onStart,
  onFlip,
  locatedDesignators,
  onLocateDesignators,
  onPreviewDesignator,
}: {
  sets: readonly CentroidSet[];
  active: CentroidSet;
  disabled: boolean;
  showAngles: boolean;
  onAngles: (value: boolean) => void;
  designatorsOnly: boolean;
  onDesignatorsOnly: (value: boolean) => void;
  mapMode: boolean;
  leaderLayout: MapLeaderLayout;
  onLeaderLayout: (layout: MapLeaderLayout) => void;
  onMapMode: (value: boolean) => void;
  side: CentroidSideFilter;
  onSide: (side: CentroidSideFilter) => void;
  padSelection: PadSelectionControls;
  clearSelectionAction: MenuAction;
  onActive: (id: string) => void;
  onVisible: (value: boolean) => void;
  onRemove: () => void;
  onFit: () => void;
  unit: CentroidUnit | null | undefined;
  suggestedUnit: CentroidUnit | undefined;
  onUnit: (unit: CentroidUnit) => string | undefined;
  onStart: (operation: CentroidOperation) => void;
  onFlip: (axis: 'x' | 'y', centre: PointMm) => void;
  locatedDesignators: ReadonlySet<DesignatorLocatorKey>;
  onLocateDesignators: (designators: ReadonlySet<DesignatorLocatorKey>, fit: boolean) => void;
  onPreviewDesignator: (key: DesignatorLocatorKey | null) => void;
}) {
  const sideName = useId();
  const [degrees, setDegrees] = useState('90');
  const [unitError, setUnitError] = useState<string>();
  const canEdit = !disabled && active.visible;
  const flip = (axis: 'x' | 'y') => {
    // The side filter is for viewing and searching. Flip about the full file's bounds.
    const bounds = centroidBounds(active.points);
    if (bounds)
      onFlip(axis, { x: (bounds.min.x + bounds.max.x) / 2, y: (bounds.min.y + bounds.max.y) / 2 });
  };
  return (
    <section className={styles.layout} aria-label="Pick and place tools">
      <div className={styles.row}>
        <select
          className={styles.fill}
          aria-label="Centroid file"
          value={active.id}
          onChange={(event) => onActive(event.target.value)}
        >
          {sets.map((set) => (
            <option key={set.id} value={set.id}>
              {set.name} ({set.points.length})
            </option>
          ))}
        </select>
        <CentroidIconButton
          icon="fit"
          label={mapMode ? 'Fit map' : 'Zoom to centroids'}
          disabled={!active.visible}
          onClick={onFit}
        />
        <CentroidIconButton
          icon="remove"
          label="Remove file"
          disabled={disabled}
          onClick={onRemove}
        />
      </div>
      {unit !== undefined && (
        <fieldset className={styles.units} aria-label="Source units" disabled={disabled}>
          <div className={styles.row}>
            <span className={styles.unitsLabel} aria-hidden="true">
              Source units
            </span>
            {centroidUnitOptions.map((option) => (
              <button
                key={option}
                type="button"
                className={styles.unitOption}
                aria-pressed={option === unit}
                onClick={() => setUnitError(onUnit(option))}
              >
                {option === 'um' ? 'µm' : option}
              </button>
            ))}
          </div>
          {suggestedUnit && (
            <p className={styles.notice} role="status">
              Placement scale differs from the Gerber artwork. Suggested source units:{' '}
              <strong>{centroidUnitNames[suggestedUnit]}</strong>.
            </p>
          )}
          {unitError && (
            <p className={styles.notice} role="status">
              {unitError}
            </p>
          )}
        </fieldset>
      )}
      <div className={styles.viewOptions}>
        <div className={styles.row}>
          <CentroidIconButton
            icon="centroids"
            label="Show centroids"
            aria-pressed={active.visible}
            disabled={disabled}
            onClick={() => onVisible(!active.visible)}
          />
          <CentroidIconButton
            icon="arrows"
            label="Show rotation arrows"
            aria-pressed={showAngles}
            disabled={designatorsOnly || mapMode}
            onClick={() => onAngles(!showAngles)}
          />
          <CentroidIconButton
            icon="designators"
            label="Designators only"
            aria-pressed={designatorsOnly}
            disabled={mapMode}
            onClick={() => onDesignatorsOnly(!designatorsOnly)}
          />
          <CentroidIconButton
            icon="map"
            label="Map mode"
            aria-pressed={mapMode}
            onClick={() => onMapMode(!mapMode)}
          />
        </div>
        <div className={styles.sideOptions} role="radiogroup" aria-label="Centroid side">
          {sides.map((option) => (
            <CentroidSideOption
              key={option}
              name={sideName}
              side={option}
              checked={side === option}
              onChange={() => onSide(option)}
            />
          ))}
        </div>
      </div>
      {mapMode && (
        <label className={styles.row}>
          Leader layout
          <select
            className={styles.fill}
            value={leaderLayout}
            onChange={(event) =>
              onLeaderLayout(event.target.value === 'straight' ? 'straight' : 'obstacle-aware')
            }
          >
            <option value="straight">Straight leaders</option>
            <option value="obstacle-aware">Route around obstacles</option>
          </select>
        </label>
      )}
      <DesignatorBrowser
        mapMode={mapMode}
        key={side}
        points={active.points}
        side={side}
        disabled={!active.visible}
        selected={locatedDesignators}
        padSelection={padSelection}
        clearSelectionAction={clearSelectionAction}
        onLocate={onLocateDesignators}
        onPreview={onPreviewDesignator}
      />
      <fieldset className={styles.section} disabled={!canEdit}>
        <legend>Align file</legend>
        <form
          className={styles.alignment}
          onSubmit={(event) => {
            event.preventDefault();
            if (degrees.trim() && Number.isFinite(Number(degrees)))
              onStart({ kind: 'rotate', degrees: Number(degrees) % 360 });
          }}
        >
          <div className={styles.row}>
            <CentroidIconButton
              icon="move"
              label="Move by centroid"
              onClick={() => onStart({ kind: 'move' })}
            />
            <CentroidIconButton
              icon="mirror"
              label="Mirror by line"
              onClick={() => onStart({ kind: 'mirror' })}
            />
            <CentroidIconButton
              icon="flipHorizontal"
              label="Flip left/right"
              onClick={() => flip('x')}
            />
            <CentroidIconButton
              icon="flipVertical"
              label="Flip up/down"
              onClick={() => flip('y')}
            />
          </div>
          <div className={styles.rotation}>
            <label className={styles.row}>
              <input
                className={styles.degrees}
                type="number"
                aria-label="Rotation (°, positive anticlockwise)"
                required
                step="any"
                value={degrees}
                onChange={(event) => setDegrees(event.target.value)}
              />
              <span aria-hidden="true">°</span>
            </label>
            <CentroidIconButton
              icon="rotate"
              label="Rotate about point"
              description="Rotate about point. Positive angles turn anticlockwise."
              type="submit"
            />
          </div>
        </form>
      </fieldset>
    </section>
  );
}
