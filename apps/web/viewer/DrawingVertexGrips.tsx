import type { DrawingDefinition, PointMm } from '@gerber-studio/shared';
import { useRef, useState } from 'react';
import { Tooltip } from '../ui/Tooltip';
import styles from './DrawingVertexGrips.module.css';
// Grips edit world-mm vertices, while their targets remain fixed CSS-pixel size across zoom levels.
export function DrawingVertexGrips({
  definition,
  disabled,
  screen,
  world,
  save,
}: {
  definition: DrawingDefinition;
  disabled: boolean;
  screen: (point: PointMm) => PointMm;
  world: (event: { clientX: number; clientY: number }) => PointMm;
  save: (definition: DrawingDefinition) => Promise<boolean>;
}) {
  const [selected, setSelected] = useState<number | null>(null),
    [draft, setDraft] = useState<PointMm | null>(null),
    [status, setStatus] = useState('');
  const p = definition.primitive;
  // Capture the immutable owner callback at drag start; later layer publications cannot retarget the drag.
  const drag = useRef<{ definition: DrawingDefinition; save: typeof save } | null>(null);
  if (definition.boolean || definition.array || (p.kind !== 'line' && p.kind !== 'polyline'))
    return null;
  const publish = (points: readonly PointMm[]) => {
    if (points.length < (p.closed ? 3 : 2)) {
      setStatus('Too few vertices.');
      return;
    }
    void save({
      ...definition,
      primitive: { ...p, kind: points.length === 2 && !p.closed ? 'line' : 'polyline', points },
    })
      .then((ok) => setStatus(ok ? 'Vertices applied.' : 'Vertex edit not applied.'))
      .catch((error) => setStatus(String(error)));
  };
  return (
    <>
      {p.points.map((point, i) => {
        const position = screen(selected === i && draft ? draft : point);
        return (
          <Tooltip
            asChild
            // biome-ignore lint/suspicious/noArrayIndexKey: ordered vertices have no IDs; coordinate changes deliberately replace a grip.
            key={`${i}:${point.x}:${point.y}`}
            description={`Vertex ${i + 1}: drag, Delete removes`}
          >
            <button
              className={styles.grip}
              style={{ left: position.x - 4, top: position.y - 4 }}
              type="button"
              aria-label={`Vertex ${i + 1}`}
              disabled={disabled}
              onPointerDown={(event) => {
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                setSelected(i);
                setDraft(point);
                drag.current = { definition, save };
              }}
              onPointerMove={(event) => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) setDraft(world(event));
              }}
              onPointerUp={(event) => {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                event.currentTarget.releasePointerCapture(event.pointerId);
                const target = world(event);
                setDraft(null);
                const captured = drag.current;
                drag.current = null;
                if (!captured || captured.definition !== definition) {
                  setStatus('Drag cancelled: drawing changed.');
                  return;
                }
                void captured
                  .save({
                    ...definition,
                    primitive: {
                      ...p,
                      points: p.points.map((value, index) => (index === i ? target : value)),
                    },
                  })
                  .then((ok) => setStatus(ok ? 'Vertex applied.' : 'Vertex not applied.'))
                  .catch((error) => setStatus(String(error)));
              }}
              onPointerCancel={() => setDraft(null)}
              onFocus={() => {
                setSelected(i);
                setDraft(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Delete') {
                  event.preventDefault();
                  publish(p.points.filter((_, index) => index !== i));
                }
                if (event.key === 'Escape') setDraft(null);
              }}
            />
          </Tooltip>
        );
      })}
      {p.points.slice(0, p.closed ? p.points.length : -1).map((a, i) => {
        const b = p.points[(i + 1) % p.points.length];
        if (!b) return null;
        const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          position = screen(midpoint);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: midpoint actions are stateless and follow edge order.
          <Tooltip asChild key={`insert:${i}`} description="Insert midpoint vertex">
            <button
              type="button"
              className={styles.insert}
              style={{ left: position.x - 4, top: position.y - 4 }}
              aria-label={`Insert vertex after ${i + 1}`}
              disabled={disabled}
              onClick={() =>
                publish([...p.points.slice(0, i + 1), midpoint, ...p.points.slice(i + 1)])
              }
            >
              +
            </button>
          </Tooltip>
        );
      })}
      {selected !== null && p.points[selected] && (
        <form
          className={styles.coordinates}
          aria-label="Vertex coordinates"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget),
              x = Number(data.get('x')),
              y = Number(data.get('y'));
            if (
              ![x, y].every(Number.isFinite) ||
              !String(data.get('x')).trim() ||
              !String(data.get('y')).trim()
            ) {
              setStatus('Enter finite coordinates.');
              return;
            }
            publish(p.points.map((point, i) => (i === selected ? { x, y } : point)));
          }}
        >
          <label>
            X (mm)
            <input
              key={`x:${selected}:${p.points[selected]?.x}`}
              name="x"
              aria-label="Vertex X"
              defaultValue={p.points[selected]?.x}
            />
          </label>
          <label>
            Y (mm)
            <input
              key={`y:${selected}:${p.points[selected]?.y}`}
              name="y"
              aria-label="Vertex Y"
              defaultValue={p.points[selected]?.y}
            />
          </label>
          <button type="submit" disabled={disabled}>
            Apply vertex
          </button>
        </form>
      )}
      {status && (
        <p className={styles.status} role="status">
          {status}
        </p>
      )}
    </>
  );
}
