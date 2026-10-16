import type { GeometryDocument } from '@gerber-studio/geometry';
import { useEffect, useRef, useState } from 'react';
import {
  type StencilTemplate,
  templateExample,
  validateStencilTemplate,
} from '../artwork/stencil-templates';
import {
  type ApertureLibrary,
  currentRevision,
  type LibraryRevision,
  searchLibrary,
} from '../library/model';
import { loadLibrary, saveLibrary } from '../library/repository';
import { libraryInWorker } from '../library/worker';

// The existing IndexedDB CAS and backup codec own publication. Applying uses a copied immutable template.
export function StencilRecipeLibrary({
  template,
  example,
  onUse,
}: {
  template: StencilTemplate;
  example: GeometryDocument | undefined;
  onUse: (
    template: StencilTemplate,
    pin: { entryId: string; revisionId: string; name: string },
  ) => void;
}) {
  const [library, setLibrary] = useState<ApertureLibrary | null>(null),
    [selected, setSelected] = useState(''),
    [query, setQuery] = useState('');
  const [name, setName] = useState('Stencil recipe'),
    [notes, setNotes] = useState(''),
    [tags, setTags] = useState(''),
    [customer, setCustomer] = useState(''),
    [family, setFamily] = useState(''),
    [editing, setEditing] = useState<string | null>(null);
  const [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false),
    [remove, setRemove] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const entry = library?.entries.find((e) => e.id === selected),
    revision = entry ? currentRevision(entry) : null;
  const run = async (action: (signal: AbortSignal) => Promise<void>) => {
    const task = new AbortController();
    controller.current?.abort();
    controller.current = task;
    setBusy(true);
    setStatus('');
    try {
      await action(task.signal);
    } catch (error) {
      if (!task.signal.aborted) setStatus(String(error));
    } finally {
      if (controller.current === task) setBusy(false);
    }
  };
  const publish = async (next: ApertureLibrary, signal: AbortSignal) => {
    if (!library) throw new Error('Load the recipe library first.');
    const saved = await saveLibrary(library, next, signal);
    if (!signal.aborted) setLibrary(saved);
  };
  return (
    <details>
      <summary>Reusable stencil recipes</summary>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void run(async (signal) => {
            const saved = await loadLibrary();
            if (!signal.aborted) setLibrary(saved);
          })
        }
      >
        Load stencil recipe library
      </button>
      <label>
        Find recipes
        <input
          aria-label="Find stencil recipes"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <label>
        Saved recipe
        <select
          aria-label="Saved stencil recipe"
          value={selected}
          onChange={(e) => {
            setSelected(e.target.value);
            setRemove(false);
          }}
        >
          <option value="">Choose recipe</option>
          {library &&
            searchLibrary(library.entries, query)
              .filter((e) => !!currentRevision(e).stencil)
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {currentRevision(e).name} · {currentRevision(e).stencil?.customer} ·{' '}
                  {currentRevision(e).stencil?.family}
                </option>
              ))}
        </select>
      </label>
      {revision?.stencil && (
        <>
          <p>
            {revision.notes} · tags {revision.tags.join(', ')} · revision {revision.id}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              onUse(structuredClone(revision.stencil as StencilTemplate), {
                entryId: entry?.id ?? '',
                revisionId: revision.id,
                name: revision.name,
              })
            }
          >
            Use saved stencil recipe
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setEditing(entry?.id ?? null);
              setName(revision.name);
              setNotes(revision.notes);
              setTags(revision.tags.join(', '));
              setCustomer(revision.stencil?.customer ?? '');
              setFamily(revision.stencil?.family ?? '');
              setStatus(
                'Edit parameters using Use, review a preview, then save a new immutable revision. Metadata-only edits can save the existing recipe.',
              );
            }}
          >
            Edit recipe details
          </button>
          <button
            type="button"
            disabled={busy || !library}
            onClick={() =>
              void run(async (signal) => {
                if (!library) return;
                const copy = {
                  ...revision,
                  id: crypto.randomUUID(),
                  name: `${revision.name} copy`,
                  created: new Date().toISOString(),
                };
                const e = { id: crypto.randomUUID(), current: copy.id, revisions: [copy] };
                await publish({ ...library, entries: [...library.entries, e] }, signal);
                setSelected(e.id);
              })
            }
          >
            Duplicate stencil recipe
          </button>
          <button
            type="button"
            disabled={busy || !!library?.rules.some((r) => r.entryId === entry?.id)}
            onClick={() => setRemove(true)}
          >
            Delete stencil recipe
          </button>
          {remove && (
            <p>
              Remove this saved recipe? Applied project snapshots remain independent.{' '}
              <button
                type="button"
                onClick={() =>
                  void run(async (signal) => {
                    if (library && entry)
                      await publish(
                        { ...library, entries: library.entries.filter((e) => e.id !== entry.id) },
                        signal,
                      );
                    setSelected('');
                    setRemove(false);
                  })
                }
              >
                Confirm recipe deletion
              </button>
              <button type="button" onClick={() => setRemove(false)}>
                Keep recipe
              </button>
            </p>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async (signal) => {
                if (!library || !entry) return;
                const bytes = await libraryInWorker(
                  { kind: 'encode', library: { ...library, entries: [entry], rules: [] } },
                  signal,
                );
                if (signal.aborted) return;
                const url = URL.createObjectURL(
                    new Blob([Uint8Array.from(bytes)], { type: 'application/zip' }),
                  ),
                  link = document.createElement('a');
                link.href = url;
                link.download = 'stencil-recipe.gsaplib';
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 10000);
                setStatus(
                  'Selected recipe backup downloaded, including embedded custom material and profile. Restore using Library → Backup.',
                );
              })
            }
          >
            Back up selected stencil recipe
          </button>
        </>
      )}
      <label>
        Recipe name
        <input
          aria-label="Saved recipe name"
          maxLength={160}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Recipe notes
        <textarea
          aria-label="Saved recipe notes"
          maxLength={10000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </label>
      <label>
        Recipe tags
        <input
          aria-label="Saved recipe tags"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
        />
      </label>
      <label>
        Customer
        <input
          aria-label="Recipe customer"
          maxLength={160}
          value={customer}
          onChange={(e) => setCustomer(e.target.value)}
        />
      </label>
      <label>
        Package family
        <input
          aria-label="Recipe package family"
          maxLength={160}
          value={family}
          onChange={(e) => setFamily(e.target.value)}
        />
      </label>
      <button
        type="button"
        disabled={busy || !library || !name.trim() || (!example && !editing)}
        onClick={() =>
          void run(async (signal) => {
            if (!library) return;
            const old = library.entries.find((e) => e.id === editing),
              previous = old ? currentRevision(old) : null;
            const parameters = example
              ? { ...template, customer, family }
              : previous?.stencil
                ? { ...previous.stencil, customer, family }
                : null;
            const geometry = example ?? previous?.geometry;
            if (!parameters || !geometry) throw new Error('Preview parameters before saving.');
            validateStencilTemplate(parameters);
            const rev: LibraryRevision = {
              id: crypto.randomUUID(),
              name: name.trim(),
              notes,
              tags: tags
                .split(',')
                .map((t) => t.trim())
                .filter(Boolean),
              created: new Date().toISOString(),
              geometry: templateExample(geometry),
              anchor: { x: 0, y: 0 },
              stencil: structuredClone(parameters),
            };
            const next = {
              id: old?.id ?? crypto.randomUUID(),
              current: rev.id,
              revisions: [...(old?.revisions ?? []), rev],
            };
            await publish(
              {
                ...library,
                entries: old
                  ? library.entries.map((e) => (e.id === old.id ? next : e))
                  : [...library.entries, next],
              },
              signal,
            );
            setSelected(next.id);
            setEditing(null);
            setStatus('Recipe revision saved. Projects retain their previously applied snapshot.');
          })
        }
      >
        {editing ? 'Save stencil recipe revision' : 'Save current stencil recipe'}
      </button>
      {editing && (
        <button type="button" onClick={() => setEditing(null)}>
          Cancel recipe detail edit
        </button>
      )}
      {busy && (
        <button
          type="button"
          onClick={() => {
            controller.current?.abort();
            setBusy(false);
            setStatus('Cancelled.');
          }}
        >
          Cancel recipe operation
        </button>
      )}
      <p>
        Customer/package labels are user-defined. Presets do not approve a manufacturing process.
        New uses require target/orientation/copper review. Full backups and restore use Library →
        Backup.
      </p>
      {status && <p role="status">{status}</p>}
    </details>
  );
}
