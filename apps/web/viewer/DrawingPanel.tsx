'use client';
import type { GeometryDocument } from '@gerber-studio/geometry';
import type {
  BoardLayer,
  DrawingDefinition,
  DrawingPrimitive,
  PointMm,
} from '@gerber-studio/shared';
import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { validateDrawing } from '../artwork/drawing';
import type { ArtworkEditing } from '../artwork/types';
import { DrawingBooleanTools } from './DrawingBooleanTools';
import { DrawingChamferTools } from './DrawingChamferTools';
import { DrawingJoinTools } from './DrawingJoinTools';
import { DrawingOffsetTools } from './DrawingOffsetTools';
import styles from './DrawingPanel.module.css';
import { PanelSection } from './PanelGroup';
import { PathEditingTools, type PathOperation } from './PathEditingTools';

// Definition selection is independent of resolved item IDs, which Boolean operations may merge or split.
export function DrawingPanel({
  layer,
  editing,
  selectedId,
  onSelected,
  onPathOperation,
}: {
  layer: BoardLayer<GeometryDocument> | undefined;
  editing: ArtworkEditing | undefined;
  selectedId?: string | null | undefined;
  onSelected?: ((id: string) => void) | undefined;
  onPathOperation?:
    | ((operation: PathOperation, selected: DrawingDefinition, boundary: DrawingDefinition) => void)
    | undefined;
}) {
  const [chosen, setChosen] = useState('');
  const [actionHost, setActionHost] = useState<HTMLElement | null>(null);
  const definitions = layer?.drawings ?? [];
  const definition =
    definitions.find((item) => item.id === (selectedId ?? chosen)) ?? definitions.at(-1);
  if (!layer?.geometry || !definition)
    return <p className={styles.empty}>Draw on a ready layer to edit shape dimensions.</p>;
  const p = definition.primitive;
  const openPath =
    !definition.boolean &&
    !definition.array &&
    (p.kind === 'line' || p.kind === 'polyline') &&
    !p.closed;
  const hasCorners =
    !definition.boolean &&
    (p.kind === 'rectangle' ||
      p.kind === 'polygon' ||
      (p.kind === 'polyline' && p.points.length > 2));
  return (
    <section
      className={`${styles.panel} ${styles.editor}`}
      aria-label="Editable drawing shapes"
      onFocusCapture={() => onSelected?.(definition.id)}
    >
      <div className={styles.editorBody}>
        <label>
          Shape{' '}
          <select
            aria-label="Editable drawing"
            value={definition.id}
            onChange={(event) => {
              setChosen(event.target.value);
              onSelected?.(event.target.value);
            }}
          >
            {definitions.map((item, index) => (
              <option key={item.id} value={item.id}>
                {index + 1}. {item.boolean?.operation ?? item.primitive.kind} ·{' '}
                {item.polarity === 'dark' ? 'add' : 'cut'}
                {item.enabled ? '' : ' (off)'}
              </option>
            ))}
          </select>
        </label>
        {editing?.onDrawings && !definition.boolean && (
          <PanelSection key={`offset-section:${definition.id}`} title="Offset">
            <DrawingOffsetTools
              key={`offset:${definition.id}`}
              definition={definition}
              disabled={editing.disabled}
              save={(value, copy) =>
                editing.onDrawings?.(
                  layer.id,
                  layer.geometry as GeometryDocument,
                  copy
                    ? [...definitions, value]
                    : definitions.map((d) => (d.id === value.id ? value : d)),
                ) ?? Promise.resolve(false)
              }
            />
          </PanelSection>
        )}
        {editing?.onDrawings && openPath && (
          <PanelSection key={`join-section:${definition.id}`} title="Join / Break">
            <DrawingJoinTools
              key={`join:${definition.id}`}
              definitions={definitions}
              selected={definition}
              disabled={editing.disabled}
              save={(values) =>
                editing.onDrawings?.(layer.id, layer.geometry as GeometryDocument, values) ??
                Promise.resolve(false)
              }
            />
          </PanelSection>
        )}
        {editing?.onDrawings && hasCorners && (
          <PanelSection key={`chamfer-section:${definition.id}`} title="Chamfer">
            <DrawingChamferTools
              key={`chamfer:${definition.id}`}
              definition={definition}
              disabled={editing.disabled}
              save={(value) =>
                editing.onDrawings?.(
                  layer.id,
                  layer.geometry as GeometryDocument,
                  definitions.map((d) => (d.id === value.id ? value : d)),
                ) ?? Promise.resolve(false)
              }
            />
          </PanelSection>
        )}
        {onPathOperation && openPath && (
          <PanelSection key={`path-section:${definition.id}`} title="Trim / Extend / Break">
            <PathEditingTools
              definitions={definitions}
              selected={definition}
              disabled={!!editing?.disabled}
              start={onPathOperation}
            />
          </PanelSection>
        )}
        {editing?.onDrawings && definitions.length > 1 && (
          <PanelSection
            key={`boolean-section:${definition.id}`}
            title="Booleans"
            defaultOpen={!!definition.boolean}
          >
            <DrawingBooleanTools
              key={definition.id}
              definitions={definitions}
              selected={definition}
              disabled={editing.disabled}
              save={(values) =>
                editing.onDrawings?.(layer.id, layer.geometry as GeometryDocument, values) ??
                Promise.resolve(false)
              }
            />
          </PanelSection>
        )}
        {!definition.boolean && (
          <DrawingEditor
            key={definition.id}
            definition={definition}
            actionHost={actionHost}
            owner={layer.geometry}
            disabled={!editing?.onDrawings || editing.disabled}
            onSave={async (value) => {
              if (!editing?.onDrawings || !layer.geometry) return false;
              return editing.onDrawings(
                layer.id,
                layer.geometry,
                definitions.map((item) => (item.id === value.id ? value : item)),
              );
            }}
            onDelete={async () =>
              editing?.onDrawings && layer.geometry
                ? editing.onDrawings(
                    layer.id,
                    layer.geometry,
                    definitions.filter((item) => item.id !== definition.id),
                  )
                : false
            }
          />
        )}
      </div>
      <footer className={styles.editorFooter} ref={setActionHost} hidden={!!definition.boolean} />
    </section>
  );
}

// The form captures the geometry owner as well as dimensions; a stale form never publishes to a new layer.
function DrawingEditor({
  actionHost,
  definition,
  owner,
  disabled,
  onSave,
  onDelete,
}: {
  actionHost: HTMLElement | null;
  definition: DrawingDefinition;
  owner: GeometryDocument;
  disabled: boolean;
  onSave: (value: DrawingDefinition) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}) {
  const formId = useId();
  const [draft, setDraft] = useState(definition),
    [snapshot, setSnapshot] = useState(owner),
    [status, setStatus] = useState('');
  const [vertices, setVertices] = useState('');
  useEffect(() => {
    setDraft(definition);
    setSnapshot(owner);
    setStatus('');
    setVertices(
      definition.primitive.kind === 'line' || definition.primitive.kind === 'polyline'
        ? definition.primitive.points.map((point) => `${point.x},${point.y}`).join('\n')
        : '',
    );
  }, [definition, owner]);
  const p = draft.primitive;
  const patch = (values: Record<string, unknown>) =>
    setDraft({ ...draft, primitive: { ...p, ...values } as DrawingPrimitive });
  const number = (label: string, value: number, change: (value: number) => void) => (
    <label key={label}>
      {label}
      <input
        aria-label={`Shape ${label}`}
        type="number"
        step="any"
        value={Number.isFinite(value) ? value : ''}
        onChange={(event) =>
          change(event.target.value === '' ? Number.NaN : Number(event.target.value))
        }
      />
    </label>
  );
  const point = (label: string, value: PointMm, change: (value: PointMm) => void) => (
    <div className={styles.pair}>
      {number(`${label} X`, value.x, (x) => change({ ...value, x }))}
      {number(`${label} Y`, value.y, (y) => change({ ...value, y }))}
    </div>
  );
  const stale = snapshot !== owner;
  return (
    <form
      className={styles.form}
      id={formId}
      onSubmit={(event) => {
        event.preventDefault();
        void (async () => {
          try {
            if (disabled || stale) throw new Error('Drawing editor is busy or stale.');
            let value = draft;
            if (p.kind === 'line' || p.kind === 'polyline') {
              const points = vertices
                .trim()
                .split(/\n|;/)
                .map((row) => {
                  const tokens = row.split(','),
                    values = tokens.map(Number);
                  if (
                    values.length !== 2 ||
                    tokens.some((token) => !token.trim()) ||
                    !values.every(Number.isFinite)
                  )
                    throw new Error('Enter one x,y vertex per line.');
                  return { x: values[0] as number, y: values[1] as number };
                });
              value = { ...draft, primitive: { ...p, points } };
            }
            validateDrawing(value);
            setStatus(
              (await onSave(value))
                ? 'Dimensions applied.'
                : 'Drawing not applied; see application status.',
            );
          } catch (error) {
            setStatus(error instanceof Error ? error.message : String(error));
          }
        })();
      }}
    >
      <label>
        Operation{' '}
        <select
          aria-label="Shape operation"
          value={draft.polarity}
          onChange={(event) =>
            setDraft({ ...draft, polarity: event.target.value as 'dark' | 'clear' })
          }
        >
          <option value="dark">Add material</option>
          <option value="clear">Cut hole</option>
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
        />{' '}
        Enabled
      </label>
      {(p.kind === 'line' || p.kind === 'polyline') && (
        <>
          {number('Width (mm)', p.width, (width) => patch({ width }))}
          <label>
            Vertices (world mm)
            <textarea
              aria-label="Shape vertices"
              rows={5}
              value={vertices}
              onChange={(event) => setVertices(event.target.value)}
            />
          </label>
          {p.kind === 'polyline' && (
            <label>
              <input
                type="checkbox"
                checked={p.closed}
                onChange={(event) => patch({ closed: event.target.checked })}
              />{' '}
              Closed fill
            </label>
          )}
        </>
      )}
      {p.kind === 'rectangle' && (
        <>
          {point('Origin', p.origin, (origin) => patch({ origin }))}
          {number('Width (mm)', p.width, (width) => patch({ width }))}
          {number('Height (mm)', p.height, (height) => patch({ height }))}
          {number('Angle (degrees)', p.angle, (angle) => patch({ angle }))}
        </>
      )}
      {(p.kind === 'circle' || p.kind === 'polygon') && (
        <>
          {point('Centre', p.centre, (centre) => patch({ centre }))}
          {number('Radius (mm)', p.radius, (radius) => patch({ radius }))}
        </>
      )}
      {p.kind === 'polygon' && (
        <>
          {number('Sides', p.sides, (sides) => patch({ sides }))}
          {number('Angle (degrees)', p.angle, (angle) => patch({ angle }))}
        </>
      )}
      {/* Portal actions stay outside the scrolling form; the form attribute preserves native validation. */}
      {actionHost &&
        createPortal(
          <>
            <div className={styles.actions}>
              <button type="submit" form={formId} disabled={disabled || stale}>
                Apply dimensions
              </button>
              <button
                type="button"
                disabled={disabled || stale}
                onClick={() => {
                  void onDelete().then((ok) =>
                    setStatus(ok ? 'Shape removed.' : 'Shape not removed.'),
                  );
                }}
              >
                Delete shape
              </button>
            </div>
            <p role="status">{status || 'Coordinates and dimensions in world mm.'}</p>
          </>,
          actionHost,
        )}
    </form>
  );
}
