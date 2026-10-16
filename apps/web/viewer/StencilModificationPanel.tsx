'use client';
import { type GeometryDocument, selectionItems } from '@gerber-studio/geometry';
import type { ArtworkReplacement, BoardLayer } from '@gerber-studio/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReplacementOverlay } from '../artwork/ReplacementPanel';
import { replacementInWorker } from '../artwork/replacement-worker';
import type { StencilEdit } from '../artwork/stencil';
import {
  flashEligibility,
  type StencilModification,
  type StencilModificationPreview,
  stencilRecipe,
} from '../artwork/stencil-modifications';
import type { ArtworkEditing } from '../artwork/types';
import { dcodeTargets } from '../library/dcodes';
import styles from './ToolsPanel.module.css';
import type { PatternSelection } from './usePatternSelection';

// Reviewed indices/IDs belong to an immutable input snapshot; live selection never silently rebinds them.
export function StencilModificationPanel({
  layer,
  ids,
  editing,
  onOverlay,
  selection,
}: {
  layer: BoardLayer<GeometryDocument> | undefined;
  ids: readonly string[];
  editing: ArtworkEditing | undefined;
  onOverlay: (overlay: ReplacementOverlay | null) => void;
  selection?: PatternSelection | undefined;
}) {
  const [mode, setMode] = useState<'resolved' | 'flashes'>('resolved');
  const [definition, setDefinition] = useState('');
  const [targets, setTargets] = useState<readonly string[]>([]),
    [included, setIncluded] = useState<readonly string[]>([]);
  const [page, setPage] = useState(0),
    [name, setName] = useState('Stencil modification');
  const [edit, setEdit] = useState<StencilEdit>({ kind: 'offset', distanceMm: -0.05 });
  const [flashesOnly, setFlashesOnly] = useState(false);
  const [adjust, setAdjust] = useState<ArtworkReplacement<GeometryDocument> | null>(null);
  const [preview, setPreview] = useState<StencilModificationPreview | null>(null);
  const [busy, setBusy] = useState(false),
    [applying, setApplying] = useState(false),
    [ack, setAck] = useState(false),
    [status, setStatus] = useState('');
  const controller = useRef<AbortController | null>(null);
  const owner = layer?.geometry;
  const input =
    adjust?.inputGeometry ??
    (mode === 'flashes' ? (layer?.artworkReplacementBase ?? owner) : owner);
  const definitions = useMemo(() => (input ? dcodeTargets(input) : []), [input]);
  const items = useMemo(() => (input ? selectionItems(input) : []), [input]);
  const selectedDefinition = definitions.find((t) => t.key === definition) ?? definitions[0];
  const blocked = mode === 'flashes' && layer && !adjust ? flashEligibility(layer) : null;
  const operations = layer?.artworkReplacements ?? [];
  const stencilOperations = operations.filter((op) => !!stencilRecipe(op));
  const recipe: StencilModification = { version: 1, mode, targets: included, flashesOnly, edit };
  const key = JSON.stringify([recipe, name, adjust?.id]);
  // Settings, owner and unmount cancel captured callbacks as well as terminating Worker computation.
  // biome-ignore lint/correctness/useExhaustiveDependencies: immutable owner and settings own preview publication.
  useEffect(() => {
    controller.current?.abort();
    setBusy(false);
    setPreview(null);
    setAck(false);
    onOverlay(null);
    return () => {
      controller.current?.abort();
      onOverlay(null);
    };
  }, [key, owner, onOverlay]);
  const selectionKey = JSON.stringify(ids);
  // biome-ignore lint/correctness/useExhaustiveDependencies: live selection invalidates new drafts; saved adjustments retain their input snapshot.
  useEffect(() => {
    if (!adjust) {
      setTargets([]);
      setIncluded([]);
    }
  }, [selectionKey, owner, mode, definition]);
  const review = (values: readonly string[]) => {
    const unique = [...new Set(values)];
    if (!unique.length || unique.length > 1000) {
      setStatus('Review 1–1000 targets.');
      return;
    }
    setTargets(unique);
    setIncluded(unique);
    setPage(0);
    setStatus('Targets reviewed. Exclude unwanted occurrences.');
  };
  const disabled =
    !owner ||
    !input ||
    !!blocked ||
    !editing?.onReplacement ||
    editing.disabled ||
    busy ||
    applying;
  const field = (label: string, value: number, set: (n: number) => void) => (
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
  const visiblePage = Math.min(page, Math.max(0, Math.ceil(targets.length / 100) - 1));
  return (
    <section className={styles.panel} aria-label="Stencil aperture modifications">
      <h3>Modify apertures</h3>
      <label>
        Operation name
        <input
          aria-label="Stencil modification name"
          value={name}
          maxLength={200}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Targets
        <select
          aria-label="Stencil target mode"
          value={mode}
          disabled={!!adjust}
          onChange={(e) => setMode(e.target.value as typeof mode)}
        >
          <option value="resolved">Resolved openings</option>
          <option value="flashes">Source flashes</option>
        </select>
      </label>
      {blocked && <p role="alert">{blocked}</p>}
      {mode === 'flashes' ? (
        <>
          <label>
            Definition
            <select
              aria-label="Stencil aperture definition"
              value={selectedDefinition?.key ?? ''}
              disabled={!!adjust}
              onChange={(e) => setDefinition(e.target.value)}
            >
              {definitions.map((t) => (
                <option key={t.key} value={t.key}>
                  D{t.aperture} · {t.definition.template} · {t.indices.length} flashes · {t.key}
                </option>
              ))}
            </select>
          </label>
          <p>
            {selectedDefinition?.unsupported ?? 0} draw/block uses excluded. Occurrences use source
            indices and world-mm origins.
          </p>
          <label>
            <input
              type="checkbox"
              checked={flashesOnly}
              onChange={(e) => setFlashesOnly(e.target.checked)}
            />
            Explicitly modify flashes only
          </label>
          <button
            type="button"
            disabled={disabled || !!adjust}
            onClick={() => review(selectedDefinition?.indices.map(String) ?? [])}
          >
            Review matching definition flashes
          </button>
        </>
      ) : (
        <>
          <p>
            Complete connected openings with holes. Geometry matching is separate from definition
            matching.
          </p>
          <button type="button" disabled={disabled || !!adjust} onClick={() => review(ids)}>
            Review selected openings
          </button>
          <button
            type="button"
            disabled={disabled || !!adjust || selection?.result?.status !== 'complete'}
            onClick={() => review(selection?.result?.matches.flatMap((m) => m.itemIds) ?? [])}
          >
            Review geometry matches
          </button>
          {selection?.result?.status === 'incomplete' && (
            <p>Matching is incomplete; finish a complete search first.</p>
          )}
        </>
      )}
      {!!targets.length && (
        <>
          <p>
            {included.length} / {targets.length} included targets.
          </p>
          <button type="button" onClick={() => setIncluded(targets)}>
            Include all targets
          </button>
          <button type="button" onClick={() => setIncluded([])}>
            Exclude all targets
          </button>
          <table>
            <thead>
              <tr>
                <th>Use</th>
                <th>Target</th>
                <th>Origin / centre (mm)</th>
              </tr>
            </thead>
            <tbody>
              {targets.slice(visiblePage * 100, visiblePage * 100 + 100).map((id) => {
                const item = items.find((i) => i.id === id);
                const origin =
                  mode === 'flashes'
                    ? input?.sourceOperations?.[Number(id)]?.metadata.flash?.origin
                    : item
                      ? {
                          x: (item.bounds.min.x + item.bounds.max.x) / 2,
                          y: (item.bounds.min.y + item.bounds.max.y) / 2,
                        }
                      : null;
                return (
                  <tr key={id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Include stencil target ${id}`}
                        checked={included.includes(id)}
                        onChange={(e) =>
                          setIncluded(
                            e.target.checked ? [...included, id] : included.filter((t) => t !== id),
                          )
                        }
                      />
                    </td>
                    <td>
                      {mode === 'flashes'
                        ? `Flash ${id} · ${input?.sourceOperations?.[Number(id)]?.polarity}`
                        : id}
                    </td>
                    <td>
                      {origin ? `${origin.x.toFixed(3)}, ${origin.y.toFixed(3)}` : 'Unavailable'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <button type="button" disabled={!visiblePage} onClick={() => setPage(visiblePage - 1)}>
            Previous targets
          </button>
          <span> Page {visiblePage + 1} </span>
          <button
            type="button"
            disabled={(visiblePage + 1) * 100 >= targets.length}
            onClick={() => setPage(visiblePage + 1)}
          >
            Next targets
          </button>
        </>
      )}
      <label>
        Modification
        <select
          aria-label="Aperture modification"
          value={edit.kind}
          onChange={(e) =>
            setEdit(
              e.target.value === 'offset'
                ? { kind: 'offset', distanceMm: -0.05 }
                : e.target.value === 'area'
                  ? { kind: 'area', reductionPercent: 10 }
                  : { kind: 'dimensions', widthPercent: 90, heightPercent: 90 },
            )
          }
        >
          <option value="offset">Edge offset</option>
          <option value="dimensions">Retained dimensions</option>
          <option value="area">Area reduction</option>
        </select>
      </label>
      {edit.kind === 'offset' ? (
        field('Modification offset (world mm)', edit.distanceMm, (n) =>
          setEdit({ ...edit, distanceMm: n }),
        )
      ) : edit.kind === 'area' ? (
        field('Modification area reduction (%)', edit.reductionPercent, (n) =>
          setEdit({ ...edit, reductionPercent: n }),
        )
      ) : edit.kind === 'dimensions' ? (
        <>
          {field('Modification retained width (%)', edit.widthPercent, (n) =>
            setEdit({ ...edit, widthPercent: n }),
          )}
          {field('Modification retained height (%)', edit.heightPercent, (n) =>
            setEdit({ ...edit, heightPercent: n }),
          )}
          <p>World axes; each target retains its bounds centre.</p>
        </>
      ) : null}
      <button
        type="button"
        disabled={disabled || !included.length || !name.trim()}
        onClick={() => {
          if (!layer || !owner || !input) return;
          const task = new AbortController();
          controller.current?.abort();
          controller.current = task;
          setBusy(true);
          setPreview(null);
          setAck(false);
          onOverlay(null);
          setStatus('Calculating aperture preview…');
          void replacementInWorker(
            {
              kind: 'stencilModification',
              current: owner,
              input,
              baseline: layer.artworkReplacementBase ?? owner,
              operations,
              recipe,
              adjustId: adjust?.id ?? null,
            },
            task.signal,
          )
            .then((result) => {
              if (task.signal.aborted || controller.current !== task) return;
              setPreview(result);
              setStatus('Preview ready.');
              onOverlay({ layerId: layer.id, owner, preview: result, view: 'changes' });
            })
            .catch((error) => {
              if (!task.signal.aborted) setStatus(String(error));
            })
            .finally(() => {
              if (controller.current === task) setBusy(false);
            });
        }}
      >
        Preview aperture modification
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
          Cancel aperture preview
        </button>
      )}
      {preview && (
        <>
          <p>
            Target area {preview.removalMask.areaMm2.toFixed(4)} →{' '}
            {preview.inserted.areaMm2.toFixed(4)} mm²; {preview.inserted.components} openings,{' '}
            {preview.inserted.holes} holes.
          </p>
          {preview.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
          {!!preview.warnings.length && (
            <label>
              <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
              Accept aperture warnings
            </label>
          )}
          <button
            type="button"
            disabled={disabled || (!!preview.warnings.length && !ack)}
            onClick={() => {
              if (!layer || !owner || !editing?.onReplacement) return;
              setApplying(true);
              void editing
                .onReplacement(
                  layer.id,
                  owner,
                  {
                    ...preview.operation,
                    id: adjust?.id ?? crypto.randomUUID(),
                    name: name.trim(),
                  },
                  adjust?.id,
                )
                .then((ok) => {
                  setStatus(
                    ok ? 'Aperture modification applied.' : 'Preview is stale or editing is busy.',
                  );
                  if (ok) {
                    setPreview(null);
                    setAdjust(null);
                    setTargets([]);
                    setIncluded([]);
                    onOverlay(null);
                  }
                })
                .catch((error) => setStatus(String(error)))
                .finally(() => setApplying(false));
            }}
          >
            {adjust ? 'Apply aperture adjustment' : 'Apply aperture modification'}
          </button>
          <button
            type="button"
            onClick={() =>
              owner && layer && onOverlay({ layerId: layer.id, owner, preview, view: 'result' })
            }
          >
            Show aperture result
          </button>
          <button
            type="button"
            onClick={() => {
              setPreview(null);
              onOverlay(null);
            }}
          >
            Discard aperture preview
          </button>
        </>
      )}
      {adjust && (
        <button
          type="button"
          onClick={() => {
            setAdjust(null);
            setTargets([]);
            setIncluded([]);
          }}
        >
          Cancel aperture adjustment
        </button>
      )}
      {!!stencilOperations.length && (
        <details open>
          <summary>Stencil operations</summary>
          {stencilOperations.map((op) => (
            <div key={op.id}>
              <label>
                <input
                  type="checkbox"
                  aria-label={`Enable stencil ${op.name}`}
                  disabled={disabled}
                  checked={op.enabled}
                  onChange={() => editing?.onReplacementToggle?.(layer?.id ?? '', op.id)}
                />
                {op.name}
              </label>
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  const saved = stencilRecipe(op);
                  if (!saved) return;
                  setAdjust(op);
                  setMode(saved.mode);
                  setTargets(saved.targets);
                  setIncluded(saved.targets);
                  setFlashesOnly(saved.flashesOnly);
                  setName(op.name);
                  setEdit(saved.edit);
                  setPage(0);
                }}
              >
                Adjust {op.name}
              </button>
            </div>
          ))}
        </details>
      )}
      <p role="status">{status}</p>
    </section>
  );
}
