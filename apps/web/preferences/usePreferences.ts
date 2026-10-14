'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  defaultPreferences,
  normalisePreferences,
  type Preferences,
  preferenceKey,
  readPreferences,
} from './settings';

// Hydrate after mount to keep server/client markup identical; blocked/quota-limited storage leaves a
// fully usable session and a visible status instead of crashing imports or losing an open project.
export function usePreferences() {
  const [preferences, setPreferences] = useState(defaultPreferences);
  const [persistent, setPersistent] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const changed = useRef(false);
  useEffect(() => {
    try {
      setPreferences(readPreferences(window.localStorage));
    } catch {
      setPersistent(false);
    }
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (!loaded || !changed.current) return;
    try {
      window.localStorage.setItem(preferenceKey, JSON.stringify({ version: 1, preferences }));
      setPersistent(true);
    } catch {
      setPersistent(false);
    }
  }, [preferences, loaded]);
  const update = useCallback(
    (patch: Partial<Preferences> | ((current: Preferences) => Partial<Preferences>)) =>
      setPreferences((current) => {
        changed.current = true;
        return normalisePreferences({
          ...current,
          ...(typeof patch === 'function' ? patch(current) : patch),
        });
      }),
    [],
  );
  return { preferences, update, persistent };
}
