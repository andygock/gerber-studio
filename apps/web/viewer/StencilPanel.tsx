'use client';
import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { useEffect, useRef, useState } from 'react';
import type { ReplacementOverlay } from '../artwork/ReplacementPanel';
import type { ReplacementPreview } from '../artwork/replacement';
import { replacementInWorker } from '../artwork/replacement-worker';
import type { StencilEdit } from '../artwork/stencil';
import type { ArtworkEditing } from '../artwork/types';
import styles from './ToolsPanel.module.css';

// Inputs and selection identity own each preview. Changing either cancels work and invalidates Apply.
export function StencilPanel({
  layer,
  ids,
  editing,
  onOverlay,
}: {
  layer: BoardLayer<GeometryDocument> | undefined;
  ids: readonly string[];
  editing: ArtworkEditing | undefined;
  onOverlay: (overlay: ReplacementOverlay | null) => void;
}) {
  const [mode, setMode] = useState<StencilEdit['kind']>('offset');
  const [offset, setOffset] = useState(-0.05),
    [width, setWidth] = useState(90),
    [height, setHeight] = useState(90),
    [reduction, setReduction] = useState(10);
  const [preview, setPreview] = useState<{
    key: string;
    owner: GeometryDocument;
    result: ReplacementPreview;
  } | null>(null);
  const [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false),
    [ack, setAck] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const key = JSON.stringify([layer?.id, ids, mode, offset, width, height, reduction]);
  const owner = layer?.geometry;
  const valid = preview?.key === key && preview.owner === owner ? preview : null;
  // Cancellation must also guard captured late callbacks, not just terminate the Worker transport.
  // biome-ignore lint/correctness/useExhaustiveDependencies: settings and immutable owner invalidate pending work even though the cleanup does not read them.
  useEffect(() => {
    controller.current?.abort();
    setBusy(false);
    setPreview(null);
    setAck(false);
    setStatus('');
    onOverlay(null);
    return () => {
      controller.current?.abort();
      onOverlay(null);
    };
  }, [key, owner, onOverlay]);
  const field = (label: string, value: number, set: (value: number) => void) => (
    <label>
      {label}
      <input
        aria-label={label}
        type="number"
        step="any"
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => set(e.target.value === '' ? Number.NaN : Number(e.target.value))}
      />
    </label>
  );
  const disabled = !owner || !ids.length || !editing?.onStencil || editing.disabled;
  return (
    <section className={styles.panel} aria-label="Stencil preparation">
      <p>{ids.length} selected openings. Material represents stencil openings.</p>
      <label>
        Operation
        <select
          aria-label="Stencil operation"
          value={mode}
          onChange={(e) => setMode(e.target.value as StencilEdit['kind'])}
        >
          <option value="offset">Edge offset</option>
          <option value="dimensions">Retained dimensions</option>
          <option value="area">Area reduction</option>
        </select>
      </label>
      {mode === 'offset' ? (
        <>
          {field('Edge offset (mm)', offset, setOffset)}
          <p>Negative shrinks; positive enlarges. Straight corners use mitres.</p>
        </>
      ) : mode === 'dimensions' ? (
        <>
          {field('Retained width (%)', width, setWidth)}
          {field('Retained height (%)', height, setHeight)}
          <p>World X/Y axes; each opening keeps its bounds centre.</p>
        </>
      ) : (
        field('Area reduction (%)', reduction, setReduction)
      )}
      <button
        type="button"
        disabled={disabled || busy}
        onClick={() => {
          if (!owner || !layer) return;
          controller.current?.abort();
          const task = new AbortController();
          controller.current = task;
          setBusy(true);
          setPreview(null);
          setAck(false);
          onOverlay(null);
          setStatus('Calculating preview…');
          const edit: StencilEdit =
            mode === 'offset'
              ? { kind: mode, distanceMm: offset }
              : mode === 'dimensions'
                ? { kind: mode, widthPercent: width, heightPercent: height }
                : { kind: mode, reductionPercent: reduction };
          void replacementInWorker({ kind: 'stencil', geometry: owner, ids, edit }, task.signal)
            .then((result) => {
              if (task.signal.aborted || controller.current !== task) return;
              setPreview({ key, owner, result });
              setStatus('Preview ready.');
              onOverlay({ layerId: layer.id, owner, preview: result, view: 'changes' });
            })
            .catch((error) => {
              if (!task.signal.aborted)
                setStatus(error instanceof Error ? error.message : String(error));
            })
            .finally(() => {
              if (controller.current === task) setBusy(false);
            });
        }}
      >
        Preview stencil edit
      </button>
      {busy && (
        <button
          type="button"
          onClick={() => {
            controller.current?.abort();
            setBusy(false);
            setStatus('Cancelled.');
          }}
        >
          Cancel preview
        </button>
      )}
      {valid && (
        <>
          <p>
            Selected area {valid.result.removalMask.areaMm2.toFixed(4)} →{' '}
            {valid.result.inserted.areaMm2.toFixed(4)} mm²; {valid.result.inserted.components}{' '}
            openings, {valid.result.inserted.holes} holes.
          </p>
          <p>
            Result bounds{' '}
            {valid.result.inserted.boundsMm
              ? `${(valid.result.inserted.boundsMm.max.x - valid.result.inserted.boundsMm.min.x).toFixed(4)} × ${(valid.result.inserted.boundsMm.max.y - valid.result.inserted.boundsMm.min.y).toFixed(4)} mm`
              : 'empty'}
            .
          </p>
          {valid.result.warnings.length > 0 && (
            <>
              <ul>
                {valid.result.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
              <label>
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                Accept preview warnings
              </label>
            </>
          )}
          <button
            type="button"
            disabled={disabled || busy || (!!valid.result.warnings.length && !ack)}
            onClick={() => {
              if (!layer || !editing?.onStencil) return;
              void editing
                .onStencil(layer.id, valid.owner, valid.result.geometry, 'Resize stencil openings')
                .then((ok) => {
                  setStatus(ok ? 'Stencil edit applied.' : 'Preview is stale or editing is busy.');
                  if (ok) {
                    setPreview(null);
                    onOverlay(null);
                  }
                });
            }}
          >
            Apply stencil edit
          </button>
          <button
            type="button"
            onClick={() =>
              onOverlay({
                layerId: layer?.id ?? '',
                owner: valid.owner,
                preview: valid.result,
                view: 'result',
              })
            }
          >
            Show result
          </button>
          <button
            type="button"
            onClick={() => {
              setPreview(null);
              onOverlay(null);
            }}
          >
            Discard preview
          </button>
        </>
      )}
      <p role="status">{status}</p>
    </section>
  );
}
