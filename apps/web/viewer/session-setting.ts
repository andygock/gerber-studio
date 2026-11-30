import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

const prefix = 'gerber-studio:tool-session:v1:';
type Validator<T> = (value: T) => boolean;

export const oneOf =
  <T extends string | number>(...choices: readonly T[]) =>
  (value: T) =>
    choices.includes(value);

export const finiteNumberText = (value: string) =>
  typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value));

// Storage is optional, even in browsers that expose sessionStorage but deny access to it.
export function readSessionSetting<T>(key: string, valid: Validator<T>): T | undefined {
  try {
    const raw = window.sessionStorage.getItem(prefix + key);
    if (raw !== null) {
      const value = JSON.parse(raw) as T;
      if (valid(value)) return value;
    }
  } catch {
    // Unavailable storage or a stale value leaves the caller's defaults in place.
  }
}

export function writeSessionSetting<T>(key: string, value: T, valid: Validator<T>): void {
  try {
    if (valid(value)) window.sessionStorage.setItem(prefix + key, JSON.stringify(value));
  } catch {
    // Invalid drafts and storage failures must not interrupt tool interaction.
  }
}

// Keys stay fixed for the lifetime of a mounted control. Restore after hydration and write on
// explicit changes so a reload can recover the last valid value even during an invalid edit.
export function useSessionSetting<T>(
  key: string | undefined,
  initial: T,
  valid: Validator<T>,
): [T, Dispatch<SetStateAction<T>>, Dispatch<SetStateAction<T>>] {
  const [setting] = useState(() => ({ key, valid }));
  const [value, setValue] = useState(initial);
  const current = useRef(initial);
  const loaded = useRef(false);
  // The local setter can load a board-owned draft without replacing the reusable setting.
  const setLocal = useCallback<Dispatch<SetStateAction<T>>>((update) => {
    current.current =
      typeof update === 'function' ? (update as (previous: T) => T)(current.current) : update;
    setValue(current.current);
  }, []);
  useEffect(() => {
    if (loaded.current || setting.key === undefined) return;
    loaded.current = true;
    const saved = readSessionSetting(setting.key, setting.valid);
    if (saved !== undefined) setLocal(saved);
  }, [setting, setLocal]);
  const remember = useCallback<Dispatch<SetStateAction<T>>>(
    (update) => {
      setLocal(update);
      if (setting.key !== undefined)
        writeSessionSetting(setting.key, current.current, setting.valid);
    },
    [setting, setLocal],
  );
  return [value, remember, setLocal];
}
