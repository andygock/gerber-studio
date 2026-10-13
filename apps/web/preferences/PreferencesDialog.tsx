'use client';
import { useEffect, useId, useRef } from 'react';
import styles from './PreferencesDialog.module.css';
import type { Preferences } from './settings';
import { defaultPreferences } from './settings';

// Preferences apply immediately. Export defaults reuse the existing detailed export settings dialog.
export function PreferencesDialog({
  preferences,
  onChange,
  persistent,
  onClose,
  onExports,
}: {
  preferences: Preferences;
  onChange: (patch: Partial<Preferences>) => void;
  persistent: boolean;
  onClose: () => void;
  onExports: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    opener = useRef<HTMLElement | null>(null),
    title = useId();
  useEffect(() => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const close = () => {
    dialog.current?.close();
    if (opener.current?.isConnected) opener.current.focus();
    onClose();
  };
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header>
        <h2 id={title}>Preferences</h2>
        <button type="button" aria-label="Close preferences" onClick={close}>
          ×
        </button>
      </header>
      <div className={styles.body}>
        <fieldset>
          <legend>Interaction</legend>
          <label>
            Drawing style
            <select
              aria-label="Preview drawing style"
              value={preferences.viewMode}
              onChange={(event) =>
                onChange({ viewMode: event.target.value as Preferences['viewMode'] })
              }
            >
              <option value="filled">Filled artwork</option>
              <option value="outlines">Outlines</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={preferences.crosshair}
              onChange={(event) => onChange({ crosshair: event.target.checked })}
            />
            Crosshair
          </label>
          <label>
            <input
              type="checkbox"
              checked={preferences.snapping}
              onChange={(event) => onChange({ snapping: event.target.checked })}
            />
            Snap measurements to geometry
          </label>
          <label>
            Matching tolerance (mm)
            <input
              aria-label="Default matching tolerance (mm)"
              type="number"
              min="0.000003"
              max="1"
              step="any"
              value={preferences.matchingTolerance}
              onChange={(event) => {
                if (event.target.value && event.target.validity.valid)
                  onChange({ matchingTolerance: Number(event.target.value) });
              }}
            />
          </label>
        </fieldset>
        <fieldset>
          <legend>Panels</legend>
          {(['leftWidth', 'rightWidth'] as const).map((key) => (
            <label key={key}>
              {key === 'leftWidth' ? 'Left' : 'Right'} width (px)
              <input
                type="number"
                min="240"
                max="480"
                value={preferences[key]}
                onChange={(event) => {
                  if (event.target.value && event.target.validity.valid)
                    onChange({ [key]: Number(event.target.value) });
                }}
              />
            </label>
          ))}
        </fieldset>
        <button
          type="button"
          onClick={() => {
            close();
            onExports();
          }}
        >
          Export defaults…
        </button>
        <p role="status">
          {persistent
            ? 'Saved in this browser. Applies across projects.'
            : 'Browser storage unavailable. Preferences apply to this session only.'}
        </p>
      </div>
      <footer>
        <button type="button" onClick={() => onChange(defaultPreferences)}>
          Reset preferences
        </button>
        <button type="button" onClick={close}>
          Close
        </button>
      </footer>
    </dialog>
  );
}
