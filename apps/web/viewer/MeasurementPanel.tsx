import styles from './InspectorPanel.module.css';
import type { InspectionLayer } from './inspection';
import { distanceSummary, type SnapTarget } from './measurements';

export type MeasurementKind = 'point' | 'centre' | 'clearance';
export function MeasurementPanel({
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
}: {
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
}) {
  const first = targets[0],
    second = targets[1],
    result = first && second ? distanceSummary(first.point, second.point) : null;
  return (
    <aside className={styles.panel} aria-label="Measurement controls">
      <h2>Measure</h2>
      <label>
        Method{' '}
        <select
          aria-label="Measurement method"
          value={kind}
          onChange={(event) => onKind(event.target.value as MeasurementKind)}
        >
          <option value="point">Point distance</option>
          <option value="centre">Centre distance</option>
        </select>
      </label>
      <p>
        {kind === 'point'
          ? 'Choose two points.'
          : 'Choose two artwork items. Centres use material centroids.'}
      </p>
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
      <button type="button" disabled={!targets.length} onClick={onClear}>
        Clear measurement
      </button>
    </aside>
  );
}
