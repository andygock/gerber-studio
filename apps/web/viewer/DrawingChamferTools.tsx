import type { DrawingDefinition } from '@gerber-studio/shared';
import { useState } from 'react';
import { primitiveVertices } from '../artwork/drawing';
import { chamferDrawing } from '../artwork/drawing-chamfer';
import styles from './DrawingPanel.module.css';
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
    [first, setFirst] = useState('1'),
    [second, setSecond] = useState('1'),
    [angle, setAngle] = useState(false),
    [status, setStatus] = useState('');
  const p = definition.primitive;
  if (definition.boolean || p.kind === 'circle') return null;
  const points = primitiveVertices(p),
    closed = p.kind === 'rectangle' || p.kind === 'polygon' || p.closed;
  const corners = points.map((_, i) => i).filter((i) => closed || (i > 0 && i < points.length - 1));
  if (!corners.length) return null;
  const chosen = corners.includes(corner) ? corner : (corners[0] as number);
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
          onChange={(event) => {
            setAngle(event.target.checked);
            setSecond(event.target.checked ? '45' : '1');
          }}
        />
        Distance and angle
      </label>
      <label>
        {angle ? 'Angle at first cut (degrees)' : 'Second distance (mm)'}
        <input
          aria-label="Chamfer second value"
          value={second}
          onChange={(event) => setSecond(event.target.value)}
        />
      </label>
      <button
        type="button"
        disabled={disabled}
        title="Closed primitives become editable vertex outlines"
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
      {status && <p role="status">{status}</p>}
    </section>
  );
}
