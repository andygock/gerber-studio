import { type GeometryDocument, resolveExposures } from '@gerber-studio/geometry';
import type { ArtworkReplacement, BoardLayer } from '@gerber-studio/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReplacementOverlay } from '../artwork/ReplacementPanel';
import { defaultAlignment, type ReplacementPreview } from '../artwork/replacement';
import { replacementInWorker } from '../artwork/replacement-worker';
import type { ArtworkEditing } from '../artwork/types';
import { type DcodeSettings, dcodeFingerprint, dcodeTargets } from './dcodes';
import styles from './LibraryPanel.module.css';
import { type LibraryRevision, type LibraryRule, libraryGeometry } from './model';
import { RuleFields } from './RuleFields';
import { loadLibrary, saveLibrary } from './repository';
import { SaveReplacementShape } from './SaveReplacementShape';

// D-code recipes replay from the shared original source baseline. Material edits end source-only replay;
// the panel refuses adjustment once such edits depend on the earlier override chain.
export function DcodeReplacementPanel({
  layer,
  revision,
  operation,
  editing,
  onOverlay,
  onClose,
  rule,
}: {
  layer: BoardLayer<GeometryDocument>;
  revision: LibraryRevision | null;
  operation: ArtworkReplacement<GeometryDocument> | null;
  editing: ArtworkEditing;
  onOverlay: (overlay: ReplacementOverlay | null) => void;
  onClose: () => void;
  rule?: LibraryRule | null;
}) {
  const recipe = useMemo(
    () =>
      operation
        ? (JSON.parse(operation.recipe) as {
            libraryPattern: GeometryDocument;
            libraryDcode: DcodeSettings;
          })
        : null,
    [operation],
  );
  const base = operation?.inputGeometry ?? layer.artworkReplacementBase ?? layer.geometry,
    pattern = recipe?.libraryPattern ?? revision?.geometry;
  const targets = useMemo(() => (base ? dcodeTargets(base) : []), [base]);
  const [key, setKey] = useState(recipe?.libraryDcode.key ?? targets[0]?.key ?? '');
  const target = targets.find((t) => t.key === key);
  const [indices, setIndices] = useState<readonly number[]>(
    recipe?.libraryDcode.indices ?? target?.indices ?? [],
  );
  const [flashesOnly, setFlashesOnly] = useState(recipe?.libraryDcode.flashesOnly ?? false),
    [page, setPage] = useState(0);
  const [preview, setPreview] = useState<ReplacementPreview | null>(null),
    [accepted, setAccepted] = useState(false),
    [resultView, setResultView] = useState(false);
  const [busy, setBusy] = useState(false),
    [status, setStatus] = useState('');
  const [applying, setApplying] = useState(false);
  const [ruleDraft, setRuleDraft] = useState<{ name: string; notes: string } | null>(null);
  const controller = useRef<AbortController | null>(null),
    generation = useRef(0);
  const owner = layer.geometry;
  const eligible =
    !!base?.sourceOperations?.length &&
    !base.negativeImage &&
    !layer.drawings?.length &&
    (!layer.artworkEdited ||
      (!!layer.artworkReplacements?.length &&
        layer.artworkReplacements.every((op) => {
          try {
            const saved = JSON.parse(op.recipe);
            return !!saved.libraryDcode || saved.stencil?.mode === 'flashes';
          } catch {
            return false;
          }
        })));
  const anchor = recipe?.libraryDcode.anchor ?? revision?.anchor;
  const invalidate = () => {
    generation.current++;
    controller.current?.abort();
    setPreview(null);
    setAccepted(false);
    setBusy(false);
    onOverlay(null);
  };
  useEffect(
    () => () => {
      generation.current++;
      controller.current?.abort();
    },
    [],
  );
  // A replacement or layer edit invalidates pending work before any captured callback may publish it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: owner identity changes cancel captured Worker publication even when no geometry field is read in this effect.
  useEffect(() => {
    generation.current++;
    controller.current?.abort();
    setPreview(null);
    setAccepted(false);
    setBusy(false);
  }, [owner, pattern]);
  useEffect(() => {
    let alive = true;
    if (rule?.dcode && !operation) {
      setKey('');
      setIndices([]);
      void Promise.all(
        targets.map(async (t) => ({
          target: t,
          fingerprint: await dcodeFingerprint(t, layer.source),
        })),
      )
        .then((found) => {
          if (!alive) return;
          const matching = found.filter((item) => item.fingerprint === rule.dcode?.fingerprint);
          const first = matching[0]?.target;
          if (first) {
            setKey(first.key);
            setIndices(first.indices);
            setStatus(
              `${matching.length} matching D-code definitions; review this layer and chosen definition before applying.`,
            );
          } else
            setStatus(
              'No identical saved definition in this layer. Choose a definition explicitly to rebind.',
            );
        })
        .catch((error) => {
          if (alive) setStatus(String(error));
        });
    }
    return () => {
      alive = false;
    };
  }, [rule, targets, layer.source, operation]);
  useEffect(() => {
    onOverlay(
      owner && preview
        ? { layerId: layer.id, owner, preview, view: resultView ? 'result' : 'changes' }
        : null,
    );
    return () => onOverlay(null);
  }, [owner, preview, layer.id, resultView, onOverlay]);
  const disabled = editing.disabled || busy || applying;
  const settings = (): DcodeSettings => {
    if (!anchor) throw new Error('Library anchor unavailable.');
    return { key, indices, anchor, flashesOnly };
  };
  const sourceRule = async (index: number | undefined) => {
    const original = base?.sourceOperations?.[index ?? -1];
    if (!target || !original) throw new Error('Source flash unavailable.');
    return {
      source: resolveExposures([{ shape: original.shape, polarity: 'dark' }]),
      dcode: { fingerprint: await dcodeFingerprint(target, layer.source) },
    };
  };
  const visiblePage = Math.min(
    page,
    Math.max(0, Math.ceil((target?.indices.length ?? 0) / 100) - 1),
  );
  return (
    <details className={styles.dcodeReplacement} open={!!operation || !!rule?.dcode}>
      <summary>Replace by D-code{operation ? ` · ${operation.name}` : ''}</summary>
      {status && <p role="status">{status}</p>}
      {!eligible ? (
        <p>
          D-code replay requires an unedited positive Gerber layer with flash provenance. Use
          geometry matching for edited artwork, or Adjust the existing D-code operation. Draws and
          aperture blocks are not substituted.
        </p>
      ) : (
        <>
          <p>
            {layer.displayName} · {revision?.name ?? operation?.name}. Inherit source mirror,
            rotation and scale about the saved library anchor.
          </p>
          <label>
            D-code definition
            <select
              disabled={disabled}
              value={key}
              onChange={(e) => {
                invalidate();
                setKey(e.target.value);
                setIndices(targets.find((t) => t.key === e.target.value)?.indices ?? []);
                setFlashesOnly(false);
                setPage(0);
              }}
            >
              <option value="">Choose a definition</option>
              {targets.map((t) => (
                <option key={t.key} value={t.key}>
                  D{t.aperture} · {t.definition.template} · line{' '}
                  {t.definition.span?.startLine ?? 'external'} · {t.indices.length} flashes /{' '}
                  {t.unsupported} other
                </option>
              ))}
            </select>
          </label>
          <p>{target?.definition.raw}</p>
          {!!target?.unsupported && (
            <label>
              <input
                type="checkbox"
                checked={flashesOnly}
                disabled={disabled}
                onChange={(e) => {
                  invalidate();
                  setFlashesOnly(e.target.checked);
                }}
              />
              Flashes only; retain draw/block uses unchanged
            </label>
          )}
          <output>{indices.length} flash occurrences selected</output>
          {revision && target && (
            <button
              type="button"
              disabled={disabled || !target.indices.length}
              onClick={() => {
                setRuleDraft({
                  name: `D${target.aperture} → ${revision.name}`,
                  notes: revision.notes,
                });
              }}
            >
              Save D-code rule
            </button>
          )}
          {ruleDraft && (
            <RuleFields
              name={ruleDraft.name}
              notes={ruleDraft.notes}
              busy={busy}
              onChange={setRuleDraft}
              onCancel={() => setRuleDraft(null)}
              onSave={() => {
                if (!base || !revision || !target) return;
                const abort = new AbortController(),
                  token = ++generation.current;
                controller.current?.abort();
                controller.current = abort;
                setBusy(true);
                void (async () => {
                  const library = await loadLibrary(),
                    entry = library.entries.find((e) =>
                      e.revisions.some((r) => r.id === revision.id),
                    );
                  if (!entry)
                    throw new Error(
                      'Save this replacement shape in the library before saving a rule.',
                    );
                  const original = await sourceRule(target.indices[0]);
                  const savedRule: LibraryRule = {
                    ...original,
                    id: crypto.randomUUID(),
                    name: ruleDraft.name.trim(),
                    notes: ruleDraft.notes,
                    entryId: entry.id,
                    revisionId: revision.id,
                    source: libraryGeometry(original.source),
                    toleranceMm: 0.005,
                  };
                  await saveLibrary(
                    library,
                    { ...library, rules: [...library.rules, savedRule] },
                    abort.signal,
                  );
                  setRuleDraft(null);
                  setStatus(
                    'D-code rule saved. Review the target layer/definition each time it is used.',
                  );
                })()
                  .catch((error) => {
                    if (token === generation.current) setStatus(String(error));
                  })
                  .finally(() => {
                    if (token === generation.current) setBusy(false);
                  });
              }}
            />
          )}
          <div className={styles.actions}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                invalidate();
                setIndices(target?.indices ?? []);
              }}
            >
              Select all flashes
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                invalidate();
                setIndices([]);
              }}
            >
              Clear flashes
            </button>
          </div>
          <button
            type="button"
            disabled={
              disabled || !indices.length || !pattern || (!!target?.unsupported && !flashesOnly)
            }
            onClick={() => {
              if (!base || !pattern) return;
              invalidate();
              const abort = new AbortController(),
                token = ++generation.current;
              controller.current = abort;
              setBusy(true);
              setStatus('');
              void replacementInWorker(
                {
                  kind: 'dcode',
                  base,
                  pattern,
                  settings: settings(),
                  operationContext: {
                    current: owner ?? base,
                    baseline: layer.artworkReplacementBase ?? base,
                    operations: layer.artworkReplacements ?? [],
                    adjustId: operation?.id ?? null,
                  },
                },
                abort.signal,
              )
                .then((result) => {
                  if (token === generation.current && !abort.signal.aborted) setPreview(result);
                })
                .catch((error) => {
                  if (token === generation.current) setStatus(String(error));
                })
                .finally(() => {
                  if (token === generation.current) setBusy(false);
                });
            }}
          >
            Preview D-code replacement
          </button>
          {preview && (
            <>
              <output>
                {preview.sets} flashes · resulting area {preview.geometry.areaMm2.toFixed(6)} mm²
              </output>
              <label>
                <input
                  type="checkbox"
                  checked={resultView}
                  onChange={(e) => setResultView(e.target.checked)}
                />
                Show result
              </label>
              {!!preview.warnings.length && (
                <>
                  <p>{preview.warnings.join('\n')}</p>
                  <label>
                    <input
                      type="checkbox"
                      checked={accepted}
                      onChange={(e) => setAccepted(e.target.checked)}
                    />
                    Accept D-code replacement warnings
                  </label>
                </>
              )}
              <button
                type="button"
                disabled={disabled || (!!preview.warnings.length && !accepted)}
                onClick={() => {
                  if (!owner || !base || !pattern || !editing.onReplacement) return;
                  const edit: ArtworkReplacement<GeometryDocument> = {
                    id: crypto.randomUUID(),
                    name: operation?.name ?? `D${target?.aperture} → ${revision?.name}`,
                    enabled: true,
                    inputGeometry: base,
                    removalMask: base,
                    inserted: preview.geometry,
                    recipe: JSON.stringify({
                      format: 'dxf',
                      text: '',
                      filename: revision?.name ?? operation?.name,
                      units: 'mm',
                      layers: [],
                      referenceIds: [],
                      instances: [],
                      alignment: defaultAlignment,
                      boundary: null,
                      minimumWebMm: 0,
                      libraryPattern: pattern,
                      libraryDcode: settings(),
                    }),
                  };
                  setApplying(true);
                  void editing
                    .onReplacement(layer.id, owner, edit, operation?.id)
                    .then((applied) => {
                      if (applied) {
                        onOverlay(null);
                        onClose();
                      } else setStatus('Layer changed; preview again before applying.');
                    })
                    .catch((error) => setStatus(String(error)))
                    .finally(() => setApplying(false));
                }}
              >
                {operation ? 'Apply D-code adjustment' : 'Apply D-code replacement'}
              </button>
              {/* Keep the aperture-local pattern and anchor so replay inherits each flash transform. */}
              {pattern && (
                <div className={styles.actions}>
                  <SaveReplacementShape
                    name={operation?.name ?? revision?.name ?? 'D-code replacement'}
                    target={pattern}
                    anchor={anchor}
                    source={() => sourceRule(indices[0])}
                    disabled={disabled}
                  />
                </div>
              )}
            </>
          )}
          {busy && (
            <button type="button" onClick={invalidate}>
              Cancel D-code preview
            </button>
          )}
          {/* Keep preview and apply ahead of the optional per-occurrence review. */}
          <div className={styles.layerList}>
            {target?.indices.slice(visiblePage * 100, visiblePage * 100 + 100).map((index) => {
              const origin = base?.sourceOperations?.[index]?.metadata.flash?.origin;
              return (
                <label key={index}>
                  <input
                    type="checkbox"
                    disabled={disabled}
                    checked={indices.includes(index)}
                    onChange={() => {
                      invalidate();
                      setIndices(
                        indices.includes(index)
                          ? indices.filter((i) => i !== index)
                          : [...indices, index],
                      );
                    }}
                  />
                  #{index + 1} · {origin?.x.toFixed(3)}, {origin?.y.toFixed(3)} mm
                </label>
              );
            })}
          </div>
          {(target?.indices.length ?? 0) > 100 && (
            <div className={styles.actions}>
              <button
                type="button"
                disabled={!visiblePage}
                onClick={() => setPage(visiblePage - 1)}
              >
                Previous flashes
              </button>
              <span>{visiblePage + 1}</span>
              <button
                type="button"
                disabled={(visiblePage + 1) * 100 >= (target?.indices.length ?? 0)}
                onClick={() => setPage(visiblePage + 1)}
              >
                Next flashes
              </button>
            </div>
          )}
        </>
      )}
    </details>
  );
}
