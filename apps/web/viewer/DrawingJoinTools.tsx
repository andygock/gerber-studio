import type { DrawingDefinition } from '@gerber-studio/shared';
import { useState } from 'react';
import { breakPathDistance, joinPaths } from '../artwork/path-editing';
import styles from './DrawingPanel.module.css';
import { finiteNumberText, useSessionSetting } from './session-setting';
// Joining consumes the second definition; Boolean references must be dissolved before identity removal.
export function DrawingJoinTools({
  selected,
  definitions,
  disabled,
  save,
}: {
  selected: DrawingDefinition;
  definitions: readonly DrawingDefinition[];
  disabled: boolean;
  save: (definitions: readonly DrawingDefinition[]) => Promise<boolean>;
}) {
  const [other, setOther] = useState(''),
    [distance, setDistance] = useSessionSetting<string>(
      'draw.break.distance',
      '1',
      (value) => finiteNumberText(value) && Number(value) > 0,
    ),
    [status, setStatus] = useState('');
  const p = selected.primitive;
  if (
    selected.boolean ||
    selected.array ||
    (p.kind !== 'line' && p.kind !== 'polyline') ||
    p.closed
  )
    return null;
  const candidates = definitions.filter(
    (d) =>
      d.id !== selected.id &&
      !d.boolean &&
      !d.array &&
      (d.primitive.kind === 'line' || d.primitive.kind === 'polyline') &&
      !d.primitive.closed,
  );
  const target = candidates.find((d) => d.id === other) ?? candidates[0];
  const publish = (values: readonly DrawingDefinition[]) =>
    void save(values)
      .then((ok) => setStatus(ok ? 'Path edit applied.' : 'Path edit not applied.'))
      .catch((error) => setStatus(String(error)));
  return (
    <section className={styles.form} aria-label="Join and break">
      {target && (
        <>
          <label>
            Join path
            <select
              aria-label="Join path"
              value={target.id}
              onChange={(event) => setOther(event.target.value)}
            >
              {candidates.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.id}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              try {
                if (selected.polarity !== target.polarity)
                  throw new Error('Joined paths need the same material operation.');
                if (definitions.some((d) => d.boolean?.operands.includes(target.id)))
                  throw new Error('Dissolve dependent Boolean before joining this path.');
                const primitive = joinPaths(selected.primitive, target.primitive);
                publish(
                  definitions
                    .filter((d) => d.id !== target.id)
                    .map((d) => (d.id === selected.id ? { ...selected, primitive } : d)),
                );
              } catch (error) {
                setStatus(String(error));
              }
            }}
          >
            Join
          </button>
        </>
      )}
      <label>
        Break distance (mm)
        <input
          aria-label="Break distance"
          value={distance}
          onChange={(event) => setDistance(event.target.value)}
        />
      </label>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          try {
            if (definitions.some((d) => d.boolean?.operands.includes(selected.id)))
              throw new Error('Dissolve dependent Boolean before breaking this path.');
            const parts = breakPathDistance(p, Number(distance));
            publish(
              definitions.flatMap((d) =>
                d.id === selected.id
                  ? parts.map((primitive, i) => ({
                      ...selected,
                      id: i ? crypto.randomUUID() : selected.id,
                      primitive,
                    }))
                  : [d],
              ),
            );
          } catch (error) {
            setStatus(String(error));
          }
        }}
      >
        Break at distance
      </button>
      {status && <p role="status">{status}</p>}
    </section>
  );
}
