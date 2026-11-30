import type { GeometryDocument } from '@gerber-studio/geometry';
import { useEffect, useId, useRef, useState } from 'react';
import { type StencilTemplate, templateExample } from '../artwork/stencil-templates';
import type { LibraryRevision } from '../library/model';
import { loadLibrary, saveLibrary } from '../library/repository';
import styles from './StencilPresetDialog.module.css';
import { toggleStencilFavourite } from './stencil-recipe-access';

export function SaveStencilPreset({
  name,
  template,
  example,
  before,
  disabled,
}: {
  name: string;
  template: StencilTemplate;
  example: GeometryDocument;
  before: GeometryDocument | undefined;
  disabled: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const task = useRef<AbortController | null>(null);
  const title = useId();
  const [draft, setDraft] = useState<{
    template: StencilTemplate;
    example: GeometryDocument;
    before: GeometryDocument | undefined;
  }>();
  const [presetName, setPresetName] = useState('');
  const [favourite, setFavourite] = useState(true);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!draft) return;
    const element = dialog.current;
    const opener = document.activeElement;
    element?.showModal();
    field.current?.select();
    return () => {
      task.current?.abort();
      element?.close();
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [draft]);

  const save = async () => {
    if (!draft || !presetName.trim() || task.current) return;
    const controller = new AbortController();
    task.current = controller;
    const { signal } = controller;
    setBusy(true);
    setError('');
    try {
      const library = await loadLibrary();
      const id = crypto.randomUUID();
      const revision: LibraryRevision = {
        id: crypto.randomUUID(),
        name: presetName.trim(),
        notes: '',
        tags: [],
        created: new Date().toISOString(),
        geometry: templateExample(draft.example),
        anchor: { x: 0, y: 0 },
        stencil: draft.template,
        ...(draft.before ? { stencilBefore: templateExample(draft.before) } : {}),
      };
      await saveLibrary(
        library,
        {
          ...library,
          entries: [...library.entries, { id, current: revision.id, revisions: [revision] }],
        },
        signal,
      );
      if (signal.aborted) return;
      if (favourite) toggleStencilFavourite(id);
      setStatus(`Preset saved: ${revision.name}`);
      setDraft(undefined);
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      task.current = null;
      if (!signal.aborted) setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          // The dialog captures the reviewed parameters and thumbnail together.
          setDraft({ template, example, before });
          setPresetName(name.trim().slice(0, 160));
          setFavourite(true);
          setStatus('');
          setError('');
        }}
      >
        Save as preset…
      </button>
      {status && <span role="status">{status}</span>}
      {draft && (
        <dialog
          ref={dialog}
          className={styles.dialog}
          aria-labelledby={title}
          onCancel={(event) => {
            event.preventDefault();
            if (!busy) setDraft(undefined);
          }}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <h2 id={title}>Save stencil preset</h2>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <label>
              Name
              <input
                ref={field}
                required
                maxLength={160}
                value={presetName}
                onChange={(event) => setPresetName(event.target.value)}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={favourite}
                onChange={(event) => setFavourite(event.target.checked)}
              />{' '}
              Add to favourites
            </label>
            {error && <p role="alert">{error}</p>}
            <button type="submit" disabled={busy || !presetName.trim()}>
              Save preset
            </button>
            <button type="button" disabled={busy} onClick={() => setDraft(undefined)}>
              Cancel
            </button>
          </form>
        </dialog>
      )}
    </>
  );
}
