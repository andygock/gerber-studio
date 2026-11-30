import { useEffect, useId, useRef, useState } from 'react';
import type { ApertureLibrary } from '../library/model';
import {
  effectiveBindings,
  type NavigationSettings,
  stencilPresetSlots,
  stencilShortcutLabels,
} from './navigation';
import styles from './StencilPresetDialog.module.css';
import {
  assignStencilPreset,
  findStencilRecipes,
  type SavedStencilPreset,
  toggleStencilFavourite,
} from './stencil-recipe-access';

export function StencilPresetPicker({
  library,
  error,
  favourites,
  recent,
  slots,
  navigation,
  onUse,
  onClose,
}: {
  library: ApertureLibrary | undefined;
  error: string | undefined;
  favourites: readonly string[];
  recent: readonly string[];
  slots: Partial<Record<(typeof stencilPresetSlots)[number], string>>;
  navigation: NavigationSettings;
  onUse: (preset: SavedStencilPreset) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const title = useId();
  const [query, setQuery] = useState('');
  const recipes = findStencilRecipes(library, '');
  const matches = findStencilRecipes(library, query).sort((a, b) => {
    const rank = (id: string) => (recent.includes(id) ? recent.indexOf(id) : recent.length);
    return (
      Number(favourites.includes(b.id)) - Number(favourites.includes(a.id)) ||
      rank(a.id) - rank(b.id) ||
      a.revision.name.localeCompare(b.revision.name)
    );
  });
  const bindings = effectiveBindings(navigation);

  useEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement;
    element?.showModal();
    search.current?.focus();
    return () => {
      element?.close();
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <h2 id={title}>{stencilShortcutLabels.findStencilPreset}</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (matches[0]) onUse(matches[0]);
        }}
      >
        <label>
          Search recipes
          <input ref={search} value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <button type="submit" disabled={!matches.length}>
          Preview first result
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {!error && !matches.length && (
        <p role="status">
          {library
            ? query
              ? 'No matching recipes.'
              : 'No saved stencil presets.'
            : 'Loading stencil presets…'}
        </p>
      )}
      {matches.length > 0 && (
        <ul className={styles.results} aria-label="Stencil presets">
          {matches.map((preset) => (
            <li key={preset.id}>
              <button type="button" onClick={() => onUse(preset)}>
                {preset.revision.name}
                {stencilPresetSlots
                  .filter((slot) => slots[slot] === preset.id && bindings[slot])
                  .map((slot) => (
                    <kbd key={slot}>{bindings[slot]}</kbd>
                  ))}
              </button>
              <button
                type="button"
                aria-label={`Favourite ${preset.revision.name}`}
                aria-pressed={favourites.includes(preset.id)}
                onClick={() => toggleStencilFavourite(preset.id)}
              >
                {favourites.includes(preset.id) ? '★' : '☆'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {recipes.length > 0 && (
        <fieldset>
          <legend>Direct canvas shortcuts</legend>
          {stencilPresetSlots.map((slot) => (
            <label key={slot}>
              {stencilShortcutLabels[slot]} ({bindings[slot] || 'set a key in Preferences'})
              <select
                value={recipes.some((preset) => preset.id === slots[slot]) ? slots[slot] : ''}
                onChange={(event) => assignStencilPreset(slot, event.target.value)}
              >
                <option value="">Unassigned</option>
                {recipes.map(({ id, revision }) => (
                  <option key={id} value={id}>
                    {revision.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </fieldset>
      )}
      <button type="button" onClick={onClose}>
        Close
      </button>
    </dialog>
  );
}
