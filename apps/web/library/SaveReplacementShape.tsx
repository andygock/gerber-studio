import type { GeometryDocument } from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { geometryCentre } from '../artwork/replacement';
import { defaultPreferences } from '../preferences/settings';
import { Tooltip } from '../ui/Tooltip';
import styles from './LibraryPanel.module.css';
import { type LibraryRevision, type LibraryRule, libraryGeometry } from './model';
import { isRuleTolerance } from './RuleFields';
import { loadLibrary, saveLibrary } from './repository';

type Source = GeometryDocument | (() => Promise<Pick<LibraryRule, 'source' | 'dcode'>>);

// Capture a completed preview independently of the artwork transaction. Paired saves pin the
// new revision and publish both records in one library transaction.
export function SaveReplacementShape({
  name,
  target,
  source,
  anchor,
  matchingTolerance,
  disabled = false,
}: {
  name: string;
  target: GeometryDocument;
  source: Source;
  anchor?: PointMm | undefined;
  matchingTolerance?: string | undefined;
  disabled?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    nameField = useRef<HTMLInputElement>(null),
    task = useRef<AbortController | null>(null),
    title = useId();
  const [draft, setDraft] = useState<{ paired: boolean; name: string; tolerance: string } | null>(
      null,
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [status, setStatus] = useState('');
  const open = draft !== null;
  const geometryRule = !!draft?.paired && typeof source !== 'function';
  const sourceUnavailable =
    typeof source !== 'function' && (!source.boundsMm || source.components > 64);

  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    const opener = document.activeElement;
    element?.showModal();
    nameField.current?.focus();
    nameField.current?.select();
    return () => {
      task.current?.abort();
      element?.close();
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [open]);

  const start = (paired: boolean) => {
    setError('');
    setStatus('');
    setDraft({
      paired,
      name: (name.trim() || 'Replacement shape').slice(0, 160),
      tolerance: isRuleTolerance(Number(matchingTolerance))
        ? String(matchingTolerance)
        : String(defaultPreferences.matchingTolerance),
    });
  };
  const save = async () => {
    if (!draft?.name.trim() || task.current || disabled) return;
    const controller = new AbortController();
    task.current = controller;
    const { signal } = controller;
    setBusy(true);
    setError('');
    try {
      const library = await loadLibrary();
      const original = draft.paired
        ? typeof source === 'function'
          ? await source()
          : { source }
        : null;
      const entryId = crypto.randomUUID();
      const revision: LibraryRevision = {
        id: crypto.randomUUID(),
        name: draft.name.trim(),
        notes: '',
        tags: [],
        created: new Date().toISOString(),
        geometry: libraryGeometry(target),
        // The source datum preserves intentional offsets when replaying a paired geometry rule.
        anchor: anchor ?? geometryCentre(geometryRule && original ? original.source : target),
      };
      const rule: LibraryRule | null = original && {
        ...original,
        source: libraryGeometry(original.source),
        id: crypto.randomUUID(),
        entryId,
        revisionId: revision.id,
        name: revision.name,
        notes: '',
        toleranceMm: geometryRule ? Number(draft.tolerance) : 0.005,
      };
      await saveLibrary(
        library,
        {
          ...library,
          entries: [
            ...library.entries,
            { id: entryId, current: revision.id, revisions: [revision] },
          ],
          rules: rule ? [...library.rules, rule] : library.rules,
        },
        signal,
      );
      if (signal.aborted) return;
      setStatus(
        rule ? 'Shape and source matching rule saved to Library.' : 'Shape saved to Library.',
      );
      setDraft(null);
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      task.current = null;
      if (!signal.aborted) setBusy(false);
    }
  };
  return (
    <>
      <button type="button" disabled={disabled || !target.boundsMm} onClick={() => start(false)}>
        Save target shape
      </button>
      <Tooltip
        asChild
        description={
          sourceUnavailable ? 'Source matching requires 1–64 complete shapes.' : undefined
        }
      >
        <button
          type="button"
          disabled={disabled || !target.boundsMm || sourceUnavailable}
          onClick={() => start(true)}
        >
          Save target with source shapes
        </button>
      </Tooltip>
      {status && <span role="status">{status}</span>}
      {draft && (
        <dialog
          ref={dialog}
          className={styles.captureDialog}
          aria-labelledby={title}
          onCancel={(event) => {
            event.preventDefault();
            if (!busy) setDraft(null);
          }}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <h2 id={title}>
            {draft.paired ? 'Save target with source shapes' : 'Save target shape'}
          </h2>
          <form
            className={styles.fields}
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (!geometryRule || isRuleTolerance(Number(draft.tolerance))) void save();
            }}
          >
            <fieldset disabled={busy} className={styles.captureFields}>
              <label>
                Shape name
                <input
                  ref={nameField}
                  required
                  maxLength={160}
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                />
              </label>
              {geometryRule && (
                <label>
                  Rule tolerance (mm)
                  <input
                    type="number"
                    required
                    min="0.000003"
                    max="1"
                    step="any"
                    value={draft.tolerance}
                    onChange={(event) => setDraft({ ...draft, tolerance: event.target.value })}
                  />
                </label>
              )}
              <div className={styles.actions}>
                <button type="submit" disabled={disabled || !draft.name.trim()}>
                  Save to Library
                </button>
                <button type="button" onClick={() => setDraft(null)}>
                  Cancel
                </button>
              </div>
            </fieldset>
            {busy && <span role="status">Saving to Library…</span>}
            {error && <p role="alert">{error}</p>}
          </form>
        </dialog>
      )}
    </>
  );
}
