import { useEffect, useState } from 'react';
import { type ApertureLibrary, currentRevision, searchLibrary } from '../library/model';
import { loadLibrary, subscribeLibrary } from '../library/repository';
import type { stencilPresetSlots } from './navigation';

type Slot = (typeof stencilPresetSlots)[number];
const slotsKey = 'stencil.shortcutSlots';
const favouritesKey = 'stencil.favourites';
const recentKey = 'stencil.recent';
const changedEvent = 'gerber-studio-stencil-preferences';

// Keep the existing local preference keys. Fallback values keep access working for this session
// if browser storage is unavailable. The event also updates other mounted controls in this tab.
const fallback = new Map<string, unknown>();
function read(key: string): unknown {
  if (fallback.has(key)) return fallback.get(key);
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    fallback.delete(key);
  } catch {
    fallback.set(key, value);
  }
  window.dispatchEvent(new Event(changedEvent));
}
function readIds(key: string): string[] {
  const values = read(key);
  return Array.isArray(values)
    ? values.filter((id): id is string => typeof id === 'string').slice(0, 50)
    : [];
}
function readPreferences() {
  const value = read(slotsKey);
  return {
    favourites: readIds(favouritesKey),
    recent: readIds(recentKey),
    slots: (value && typeof value === 'object' ? value : {}) as Partial<Record<Slot, string>>,
  };
}
export function toggleStencilFavourite(id: string) {
  const ids = readIds(favouritesKey);
  write(
    favouritesKey,
    ids.includes(id) ? ids.filter((entry) => entry !== id) : [id, ...ids].slice(0, 50),
  );
}
export function rememberStencilRecipe(id: string) {
  write(recentKey, [id, ...readIds(recentKey).filter((entry) => entry !== id)].slice(0, 20));
}
export function assignStencilPreset(slot: Slot, id: string) {
  write(slotsKey, { ...readPreferences().slots, [slot]: id });
}
export function useStencilRecipePreferences() {
  const [preferences, setPreferences] = useState<ReturnType<typeof readPreferences>>({
    favourites: [],
    recent: [],
    slots: {},
  });
  useEffect(() => {
    const update = () => setPreferences(readPreferences());
    update();
    window.addEventListener(changedEvent, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(changedEvent, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return preferences;
}

export function useStencilRecipeCatalogue(enabled: boolean) {
  const [catalogue, setCatalogue] = useState<{ library?: ApertureLibrary; error?: string }>({});
  useEffect(() => {
    if (!enabled) return;
    let serial = 0;
    const refresh = () => {
      const request = ++serial;
      void loadLibrary().then(
        (library) => {
          if (request === serial) setCatalogue({ library });
        },
        (error) => {
          if (request === serial) setCatalogue({ error: String(error) });
        },
      );
    };
    const stop = subscribeLibrary(refresh);
    refresh();
    return () => {
      serial++;
      stop();
    };
  }, [enabled]);
  return catalogue;
}

export function findStencilRecipes(library: ApertureLibrary | undefined, query: string) {
  return searchLibrary(library?.entries ?? [], query).flatMap((entry) => {
    const revision = currentRevision(entry);
    return revision.stencil ? [{ id: entry.id, revision, template: revision.stencil }] : [];
  });
}
export type SavedStencilPreset = ReturnType<typeof findStencilRecipes>[number];
