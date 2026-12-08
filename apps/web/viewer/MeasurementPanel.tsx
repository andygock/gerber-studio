import type { MeasurementKind } from '@gerber-studio/project/project/pins';
import type { PointMm } from '@gerber-studio/shared';
import { Tooltip } from '../ui/Tooltip';
import { CoordinateField } from './CoordinateField';
import type { ClearanceResult } from './clearance';
import styles from './InspectorPanel.module.css';
import type { InspectionLayer } from './inspection';
import { distanceSummary, type SnapTarget } from './measurements';
import { PinnedMeasurements } from './PinnedMeasurements';
import type { PinnedMeasurement } from './pinned-measurements';

export type { MeasurementKind };
// Present world-mm measurements from the viewer; clearance uses boundary witnesses rather than picked centroids.
export function MeasurementPanel({
  active,
  onStart,
  cursor,
  onCursor,
  onAddPoint,
  kind,
  onKind,
  layers,
  targetLayer,
  onLayer,
  snapping,
  onSnapping,
  targets,
  hover,
  onClear,
  clearance,
  pins,
  onPin,
  onRemovePin,
  onRenamePin,
  onClearPins,
}: {
  active: boolean;
  onStart: () => void;
  cursor: PointMm;
  onCursor: (point: PointMm) => void;
  onAddPoint: () => void;
  kind: MeasurementKind;
  onKind: (kind: MeasurementKind) => void;
  layers: readonly InspectionLayer[];
  targetLayer: string;
  onLayer: (id: string) => void;
  snapping: boolean;
  onSnapping: (enabled: boolean) => void;
  targets: readonly SnapTarget[];
  hover: SnapTarget | null;
  onClear: () => void;
  clearance: { result: ClearanceResult | null; busy: boolean; error: string | null };
  pins: readonly PinnedMeasurement[];
  onPin: () => void;
  onRemovePin: (id: number) => void;
  onRenamePin: (id: number, label: string) => void;
  onClearPins: () => void;
}) {
  const first = targets[0],
    second = targets[1],
    result =
      kind !== 'clearance' && first && second ? distanceSummary(first.point, second.point) : null;
  return (
    <aside className={styles.panel} aria-label="Measurement controls">
      <label>
        Method{' '}
        <select
          aria-label="Measurement method"
          value={kind}
          onChange={(event) => onKind(event.target.value as MeasurementKind)}
        >
          <option value="point">Point distance</option>
          <option value="centre">Centre distance</option>
          <option value="clearance">Edge clearance</option>
        </select>
      </label>
      {active ? (
        <p>
          {kind === 'clearance'
            ? 'Choose two different artwork items. Closest material boundaries include holes.'
            : kind === 'point'
              ? 'Choose two points.'
              : 'Choose two artwork items. Centres use material centroids.'}
        </p>
      ) : (
        <button type="button" onClick={onStart}>
          Start measurement
        </button>
      )}
      <label>
        Target layer{' '}
        <select
          aria-label="Measurement target layer"
          value={targetLayer}
          onChange={(event) => onLayer(event.target.value)}
        >
          <option value="">All visible layers</option>
          {layers.map(({ layer }) => (
            <option key={layer.id} value={layer.id}>
              {layer.displayName}
            </option>
          ))}
        </select>
      </label>
      {kind === 'point' && (
        <p>
          <label>
            <input
              type="checkbox"
              checked={snapping}
              onChange={(event) => onSnapping(event.target.checked)}
            />{' '}
            Snap to geometry
          </label>
        </p>
      )}
      {kind === 'point' && (
        <div className={styles.coordinates}>
          <CoordinateField axis="X" value={cursor.x} onChange={(x) => onCursor({ ...cursor, x })} />
          <CoordinateField axis="Y" value={cursor.y} onChange={(y) => onCursor({ ...cursor, y })} />
          <Tooltip asChild description="Coordinate entry uses exact values">
            <button type="button" disabled={!active} onClick={onAddPoint}>
              Add point
            </button>
          </Tooltip>
        </div>
      )}
      <output aria-label="Measurement target">{hover?.label ?? 'Move over artwork'}</output>
      {targets.map((target, index) => (
        <p key={index === 0 ? 'first' : 'second'}>
          {index === 0 ? 'A' : 'B'}: {target.point.x.toFixed(6)}, {target.point.y.toFixed(6)} mm ·{' '}
          {target.label}
        </p>
      ))}
      {result && (
        <dl>
          <dt>Distance mm</dt>
          <dd>{result.distance.toFixed(6)}</dd>
          <dt>ΔX / ΔY mm</dt>
          <dd>
            {result.dx.toFixed(6)} / {result.dy.toFixed(6)}
          </dd>
          <dt>Angle</dt>
          <dd>
            {result.distance ? `${result.angle.toFixed(3)}°` : 'Undefined · coincident points'}
          </dd>
        </dl>
      )}
      {kind === 'clearance' && (
        <>
          {clearance.busy && <p role="status">Calculating clearance…</p>}
          {clearance.error && <p role="alert">{clearance.error}</p>}
          {clearance.result && (
            <dl>
              <dt>Edge clearance mm</dt>
              <dd>{clearance.result.distance.toFixed(6)}</dd>
              <dt>Relationship</dt>
              <dd>
                {clearance.result.relation === 'gap'
                  ? 'Separated'
                  : clearance.result.relation === 'overlap'
                    ? 'Overlapping material'
                    : 'Touching / overlapping within boundary tolerance'}
              </dd>
              <dt>Boundary uncertainty mm</dt>
              <dd>± {clearance.result.uncertaintyMm.toFixed(6)}</dd>
              <dt>Closest points mm</dt>
              <dd>
                {clearance.result.a.x.toFixed(6)}, {clearance.result.a.y.toFixed(6)} →{' '}
                {clearance.result.b.x.toFixed(6)}, {clearance.result.b.y.toFixed(6)}
              </dd>
            </dl>
          )}
        </>
      )}
      <button type="button" disabled={!targets.length} onClick={onClear}>
        {clearance.busy ? 'Cancel clearance' : 'Clear measurement'}
      </button>{' '}
      <button
        type="button"
        disabled={
          targets.length !== 2 || (kind === 'clearance' && !clearance.result) || pins.length >= 100
        }
        onClick={onPin}
      >
        Pin measurement
      </button>
      {pins.length >= 100 && <p>100-pin limit reached. Remove a pin to add another.</p>}
      <PinnedMeasurements
        pins={pins}
        onRemove={onRemovePin}
        onRename={onRenamePin}
        onClear={onClearPins}
      />
    </aside>
  );
}
