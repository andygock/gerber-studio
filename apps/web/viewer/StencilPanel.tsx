'use client';
import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { useEffect, useRef, useState } from 'react';
import type { ReplacementOverlay } from '../artwork/ReplacementPanel';
import type { ReplacementPreview } from '../artwork/replacement';
import { replacementInWorker } from '../artwork/replacement-worker';
import type { StencilEdit } from '../artwork/stencil';
import type { ArtworkEditing } from '../artwork/types';
import { StencilModificationPanel } from './StencilModificationPanel';
import styles from './ToolsPanel.module.css';
import type { PatternSelection } from './usePatternSelection';

// Inputs and selection identity own each preview. Changing either cancels work and invalidates Apply.
export function StencilPanel({
  layer,
  ids,
  editing,
  onOverlay,
  selection,
  layers,
  onFit,
  templateRequest,
  active,
  targetRequest,
  operationRequest,
  candidates,
  onCandidate,
  onCandidateHover,
}: {
  targetRequest?: Parameters<typeof StencilModificationPanel>[0]['targetRequest'];
  operationRequest?: Parameters<typeof StencilModificationPanel>[0]['operationRequest'];
  candidates?: Parameters<typeof StencilModificationPanel>[0]['candidates'];
  onCandidate?: Parameters<typeof StencilModificationPanel>[0]['onCandidate'];
  onCandidateHover?: Parameters<typeof StencilModificationPanel>[0]['onCandidateHover'];
  active?: boolean;
  layer: BoardLayer<GeometryDocument> | undefined;
  ids: readonly string[];
  editing: ArtworkEditing | undefined;
  onOverlay: (overlay: ReplacementOverlay | null) => void;
  selection?: PatternSelection;
  layers?: readonly BoardLayer<GeometryDocument>[];
  onFit?: ((geometry: GeometryDocument) => void) | undefined;
  templateRequest?: Parameters<typeof StencilModificationPanel>[0]['templateRequest'];
}) {
  const [mode, setMode] = useState<StencilEdit['kind']>('offset');
  const [rows, setRows] = useState(2),
    [columns, setColumns] = useState(2),
    [web, setWeb] = useState(0.3),
    [inset, setInset] = useState(0.1),
    [coverage, setCoverage] = useState('');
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
  const key = JSON.stringify([
    layer?.id,
    ids,
    mode,
    offset,
    width,
    height,
    reduction,
    rows,
    columns,
    web,
    inset,
    coverage,
  ]);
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
    <section className={styles.stencilHost} aria-label="Stencil preparation">
      <StencilModificationPanel
        key={layer?.id ?? 'empty'}
        layer={layer}
        ids={ids}
        editing={editing}
        onOverlay={onOverlay}
        selection={selection}
        layers={layers}
        onFit={onFit}
        active={active}
        targetRequest={targetRequest}
        operationRequest={operationRequest}
        candidates={candidates}
        onCandidate={onCandidate}
        onCandidateHover={onCandidateHover}
        templateRequest={templateRequest}
        legacy={
          <>
            <details>
              <summary>Legacy resolved resize and window panes</summary>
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
                  <option value="panes">Window panes</option>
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
              ) : mode === 'panes' ? (
                <>
                  {field('Window rows', rows, setRows)}
                  {field('Window columns', columns, setColumns)}
                  {field('Bridge width (mm)', web, setWeb)}
                  {field('Edge inset (mm)', inset, setInset)}
                  <label>
                    Target coverage (%) — optional
                    <input
                      aria-label="Target coverage (%)"
                      type="number"
                      step="any"
                      value={coverage}
                      onChange={(e) => setCoverage(e.target.value)}
                    />
                  </label>
                  <p>World-axis grid clipped to inset material, including holes.</p>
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
                        : mode === 'panes'
                          ? {
                              kind: mode,
                              rows,
                              columns,
                              webMm: web,
                              insetMm: inset,
                              coveragePercent: coverage === '' ? null : Number(coverage),
                            }
                          : { kind: mode, reductionPercent: reduction };
                  void replacementInWorker(
                    { kind: 'stencil', geometry: owner, ids, edit },
                    task.signal,
                  )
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
                    {valid.result.inserted.areaMm2.toFixed(4)} mm²;{' '}
                    {valid.result.inserted.components} openings, {valid.result.inserted.holes}{' '}
                    holes.
                  </p>
                  {mode === 'panes' && (
                    <p>
                      Actual paste coverage{' '}
                      {(
                        (100 * valid.result.inserted.areaMm2) /
                        valid.result.removalMask.areaMm2
                      ).toFixed(3)}
                      % of selected opening area.
                    </p>
                  )}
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
                        <input
                          type="checkbox"
                          checked={ack}
                          onChange={(e) => setAck(e.target.checked)}
                        />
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
                        .onStencil(
                          layer.id,
                          valid.owner,
                          valid.result.geometry,
                          mode === 'panes'
                            ? 'Generate stencil window panes'
                            : 'Resize stencil openings',
                        )
                        .then((ok) => {
                          setStatus(
                            ok ? 'Stencil edit applied.' : 'Preview is stale or editing is busy.',
                          );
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
            </details>
          </>
        }
      />
    </section>
  );
}
