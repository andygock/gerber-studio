'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { gridDisplaySpacing, gridUnitPreset } from '../viewer/grid';
import {
  bindingConflicts,
  effectiveBindings,
  type NavigationProfileId,
  navigationActions,
  navigationProfileIds,
  navigationProfiles,
  type StencilShortcutAction,
  stencilShortcutLabels,
  validNavigationBinding,
} from '../viewer/navigation';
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
  const displaySpacing = gridDisplaySpacing(preferences.grid.spacingMm, preferences.grid.units);
  const [spacingDraft, setSpacingDraft] = useState(String(displaySpacing));
  const [editingSpacing, setEditingSpacing] = useState(false);
  // Keep partial decimal input (0, an empty field, trailing zeros) editable; publish only valid physical
  // spacing. Blur/unit changes return to the last accepted value without quantising the actual grid.
  useEffect(() => {
    if (!editingSpacing) setSpacingDraft(String(displaySpacing));
  }, [displaySpacing, editingSpacing]);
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
          <legend>Navigation</legend>
          <label>
            Control profile
            <select
              aria-label="Control profile"
              value={preferences.navigation.profile}
              onChange={(event) =>
                onChange({
                  navigation: {
                    ...preferences.navigation,
                    profile: event.target.value as NavigationProfileId,
                    bindings: {},
                  },
                })
              }
            >
              {navigationProfileIds.map((id) => (
                <option key={id} value={id}>
                  {navigationProfiles[id].label}
                </option>
              ))}
            </select>
          </label>
          <p>{navigationProfiles[preferences.navigation.profile].note}</p>
          <label>
            <input
              type="checkbox"
              checked={preferences.navigation.reverseZoom}
              onChange={(event) =>
                onChange({
                  navigation: { ...preferences.navigation, reverseZoom: event.target.checked },
                })
              }
            />
            Reverse wheel zoom
          </label>
          <label>
            Zoom speed
            <input
              aria-label="Zoom speed"
              type="number"
              min="0.1"
              max="5"
              step="0.1"
              value={preferences.navigation.zoomSpeed}
              onChange={(event) => {
                if (event.target.value && event.target.validity.valid)
                  onChange({
                    navigation: {
                      ...preferences.navigation,
                      zoomSpeed: Number(event.target.value),
                    },
                  });
              }}
            />
          </label>
          <details>
            <summary>Keyboard mappings</summary>
            <p>
              Use F, Ctrl+Shift+Z or V F (sequence). Empty disables a key. Changes apply on blur.
              Browsers may reserve function keys. Stencil shortcuts work with canvas focus. Assign
              recipes to slots in Find stencil preset.
            </p>
            {navigationActions.map((action) => (
              <label
                key={`${preferences.navigation.profile}-${action}-${effectiveBindings(preferences.navigation)[action] ?? ''}`}
              >
                {stencilShortcutLabels[action as StencilShortcutAction] ?? action}
                <input
                  aria-label={`Navigation ${action} shortcut`}
                  defaultValue={effectiveBindings(preferences.navigation)[action] ?? ''}
                  maxLength={48}
                  onBlur={(event) => {
                    const value = event.target.value.trim();
                    const next = {
                      ...preferences.navigation,
                      bindings: { ...preferences.navigation.bindings, [action]: value },
                    };
                    if (
                      (value === '' || validNavigationBinding(value)) &&
                      !bindingConflicts(next).length
                    ) {
                      event.target.setCustomValidity('');
                      onChange({ navigation: next });
                    } else {
                      event.target.setCustomValidity('Use a valid, unique key or sequence.');
                      event.target.reportValidity();
                    }
                  }}
                />
              </label>
            ))}
            <button
              type="button"
              onClick={() => onChange({ navigation: { ...preferences.navigation, bindings: {} } })}
            >
              Reset profile shortcuts
            </button>
          </details>
        </fieldset>
        <fieldset>
          <legend>Interaction</legend>
          <label>
            <input
              type="checkbox"
              checked={preferences.showOrigin}
              onChange={(event) => onChange({ showOrigin: event.target.checked })}
            />
            Show world origin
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
        <fieldset>
          <legend>Grid</legend>
          <label>
            <input
              type="checkbox"
              checked={preferences.grid.enabled}
              onChange={(event) =>
                onChange({ grid: { ...preferences.grid, enabled: event.target.checked } })
              }
            />
            Show grid
          </label>
          <label>
            Units / preset
            <select
              aria-label="Grid units"
              value={preferences.grid.units}
              onChange={(event) =>
                onChange({
                  grid: gridUnitPreset(
                    preferences.grid,
                    event.target.value as Preferences['grid']['units'],
                  ),
                })
              }
            >
              <option value="mm">Millimetres</option>
              <option value="in">Inches (decimal)</option>
            </select>
          </label>
          <label>
            Spacing ({preferences.grid.units})
            <input
              aria-label={`Grid spacing (${preferences.grid.units})`}
              type="number"
              min={0.000001 / (preferences.grid.units === 'in' ? 25.4 : 1)}
              max={1000000 / (preferences.grid.units === 'in' ? 25.4 : 1)}
              step="any"
              value={spacingDraft}
              onFocus={() => setEditingSpacing(true)}
              onBlur={() => setEditingSpacing(false)}
              onChange={(event) => {
                setSpacingDraft(event.target.value);
                if (event.target.value && event.target.validity.valid)
                  onChange({
                    grid: {
                      ...preferences.grid,
                      spacingMm:
                        Number(event.target.value) * (preferences.grid.units === 'in' ? 25.4 : 1),
                    },
                  });
              }}
            />
          </label>
          <label>
            Major line every
            <input
              aria-label="Grid major interval"
              type="number"
              min="2"
              max="100"
              step="1"
              value={preferences.grid.majorEvery}
              onChange={(event) => {
                if (event.target.value && event.target.validity.valid)
                  onChange({
                    grid: { ...preferences.grid, majorEvery: Number(event.target.value) },
                  });
              }}
            />
          </label>
          <label>
            Style
            <select
              aria-label="Grid style"
              value={preferences.grid.style}
              onChange={(event) =>
                onChange({
                  grid: {
                    ...preferences.grid,
                    style: event.target.value as Preferences['grid']['style'],
                  },
                })
              }
            >
              <option value="lines">Lines</option>
              <option value="dots">Dots</option>
            </select>
          </label>
          <label>
            Colour
            <input
              aria-label="Grid colour"
              type="color"
              value={preferences.grid.colour}
              onChange={(event) =>
                onChange({ grid: { ...preferences.grid, colour: event.target.value } })
              }
            />
          </label>
          <p>
            Unit presets use 1 mm or 0.1 in spacing; inch major lines mark every 1 in. Display
            spacing increases when zoomed out. The grid does not snap or modify geometry.
          </p>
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
