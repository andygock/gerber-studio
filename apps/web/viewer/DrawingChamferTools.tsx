import type { DrawingDefinition } from '@gerber-studio/shared';
import { useState } from 'react';
import { primitiveVertices } from '../artwork/drawing';
import { chamferDrawing } from '../artwork/drawing-chamfer';
import { Tooltip } from '../ui/Tooltip';
import styles from './DrawingPanel.module.css';
import { finiteNumberText, useSessionSetting } from './session-setting';

const positive = (value: string) => finiteNumberText(value) && Number(value) > 0;

export function DrawingChamferTools({
  definition,
  disabled,
  save,
}: {
  definition: DrawingDefinition;
  disabled: boolean;
  save: (definition: DrawingDefinition) => Promise<boolean>;
}) {
  const [corner, setCorner] = useState(1),
    [first, setFirst] = useSessionSetting<string>('draw.chamfer.first', '1', positive),
    [distance, setDistance] = useSessionSetting<string>('draw.chamfer.distance', '1', positive),
    [degrees, setDegrees] = useSessionSetting<string>(
      'draw.chamfer.degrees',
      '45',
      (value) => positive(value) && Number(value) < 180,
    ),
    [angle, setAngle] = useSessionSetting(
      'draw.chamfer.angleMode',
      false,
      (value) => typeof value === 'boolean',
    ),
    [status, setStatus] = useState('');
  const p = definition.primitive;
  if (definition.boolean || p.kind === 'circle') return null;
  const points = primitiveVertices(p),
    closed = p.kind === 'rectangle' || p.kind === 'polygon' || p.closed;
  const corners = points.map((_, i) => i).filter((i) => closed || (i > 0 && i < points.length - 1));
  if (!corners.length) return null;
  const chosen = corners.includes(corner) ? corner : (corners[0] as number);
  const second = angle ? degrees : distance;
  return (
    <section className={styles.form} aria-label="Chamfer drawing">
      <label>
        Corner
        <select
          aria-label="Chamfer corner"
          value={chosen}
          onChange={(event) => setCorner(Number(event.target.value))}
        >
          {corners.map((i) => (
            <option key={`${points[i]?.x}:${points[i]?.y}`} value={i}>
              {i + 1}: {points[i]?.x.toFixed(3)}, {points[i]?.y.toFixed(3)}
            </option>
          ))}
        </select>
      </label>
      <label>
        First distance (mm)
        <input
          aria-label="Chamfer first distance"
          value={first}
          onChange={(event) => setFirst(event.target.value)}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={angle}
          onChange={(event) => setAngle(event.target.checked)}
        />
        Distance and angle
      </label>
      <label>
        {angle ? 'Angle at first cut (degrees)' : 'Second distance (mm)'}
        <input
          aria-label="Chamfer second value"
          value={second}
          onChange={(event) => (angle ? setDegrees : setDistance)(event.target.value)}
        />
      </label>
      <Tooltip asChild description="Closed primitives become editable vertex outlines">
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            try {
              const primitive = chamferDrawing(p, chosen, Number(first), Number(second), angle);
              void save({ ...definition, primitive })
                .then((ok) => setStatus(ok ? 'Chamfer applied.' : 'Chamfer not applied.'))
                .catch((error) => setStatus(String(error)));
            } catch (error) {
              setStatus(String(error));
            }
          }}
        >
          Chamfer
        </button>
      </Tooltip>
      {status && <p role="status">{status}</p>}
    </section>
  );
}
