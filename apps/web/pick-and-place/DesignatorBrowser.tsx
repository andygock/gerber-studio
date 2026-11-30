import { useMemo, useRef, useState } from 'react';
import type { MenuAction } from '../viewer/MenuBar';
import { fixedMenuShortcuts } from '../viewer/navigation';
import { useSessionSetting } from '../viewer/session-setting';
import { CentroidIconButton } from './CentroidControl';
import styles from './DesignatorBrowser.module.css';
import {
  type Centroid,
  type CentroidSideFilter,
  centroidLimits,
  type DesignatorLocatorKey,
  matchesCentroidSide,
  validPadRadius,
} from './model';

const filterTerms = (value: string) =>
  value
    .toUpperCase()
    .split(/[\s,;]+/)
    .filter(Boolean);

export interface PadSelectionControls {
  radius: string;
  showRadius: boolean;
  canSelect: boolean;
  warning?: string | undefined;
  onRadiusChange: (value: string) => void;
  onShowRadiusChange: (visible: boolean) => void;
  onSelect: () => string;
}

export function DesignatorBrowser({
  points,
  side,
  disabled,
  mapMode,
  selected,
  padSelection,
  clearSelectionAction,
  onLocate,
  onPreview,
}: {
  points: readonly Centroid[];
  side: CentroidSideFilter;
  disabled: boolean;
  mapMode: boolean;
  selected: ReadonlySet<DesignatorLocatorKey>;
  padSelection: PadSelectionControls;
  clearSelectionAction: MenuAction;
  onLocate: (selected: ReadonlySet<DesignatorLocatorKey>, fit: boolean) => void;
  onPreview: (key: DesignatorLocatorKey | null) => void;
}) {
  const filterInput = useRef<HTMLTextAreaElement>(null);
  const [search, setSearch] = useState('');
  const [padResult, setPadResult] = useState<{
    selection: typeof selected;
    radius: string;
    message: string;
  }>();
  const { radius, showRadius, canSelect, warning, onRadiusChange, onShowRadiusChange, onSelect } =
    padSelection;
  const validRadius = validPadRadius(Number(radius));
  // A result describes the selection and radius used for that query.
  const padNotice =
    padResult?.selection === selected && padResult.radius === radius ? padResult.message : '';
  const [multiple, setMultiple] = useSessionSetting(
    'centroids.browser.multiple',
    false,
    (value) => typeof value === 'boolean',
  );
  const [autoZoom, setAutoZoom] = useSessionSetting(
    'centroids.browser.autoZoom',
    false,
    (value) => typeof value === 'boolean',
  );
  const { names, designators } = useMemo(() => {
    const names = new Map<string, { label: string; indices: number[] }>();
    for (const [index, point] of points.entries()) {
      if (!matchesCentroidSide(point, side)) continue;
      const name = point.designator.toUpperCase();
      const group = names.get(name);
      if (group) group.indices.push(index);
      else names.set(name, { label: point.designator, indices: [index] });
    }
    return {
      names,
      designators: [...names].sort(([, a], [, b]) =>
        a.label.localeCompare(b.label, undefined, { numeric: true }),
      ),
    };
  }, [points, side]);
  const terms = filterTerms(search);
  const batch = terms.length > 1;
  const queries = new Set(terms);
  const rows = designators.filter(([key]) =>
    batch ? queries.has(key) : key.includes(terms[0] ?? ''),
  );
  const canSelectMatches =
    terms.length > 0 && (rows.length > 1 || (rows[0]?.[1].indices.length ?? 0) > 1);
  const missing = batch ? [...queries].filter((key) => !names.has(key)) : [];
  const changeSearch = (value: string) => {
    onPreview(null);
    setSearch(value);
    const requested = filterTerms(value);
    if (!requested.length || (multiple && requested.length === 1)) return;
    const next = new Set<DesignatorLocatorKey>();
    for (const name of requested) {
      // A batch changes the location only after every term resolves on the current file and side.
      // Single mode uses the first occurrence of each exact reference, just as for a lone name.
      const index = names.get(name)?.indices[0];
      if (index === undefined) return;
      next.add(multiple ? name : index);
    }
    if (next.size !== selected.size || [...next].some((key) => !selected.has(key)))
      onLocate(next, autoZoom);
  };
  const changeMode = (next: boolean) => {
    onPreview(null);
    setMultiple(next);
    const keys = new Set<DesignatorLocatorKey>();
    // Expand existing located references into groups, or keep one location in single mode.
    for (const [name, { indices }] of designators) {
      if (next) {
        if (indices.some((item) => selected.has(item))) keys.add(name);
      } else {
        const index = indices[0];
        if (index !== undefined && selected.has(name)) {
          keys.add(index);
          break;
        }
      }
    }
    if (keys.size) onLocate(keys, autoZoom);
  };
  return (
    <fieldset className={styles.browser}>
      <legend>Designator browser</legend>
      <div className={styles.filter}>
        <textarea
          ref={filterInput}
          rows={2}
          disabled={disabled}
          aria-label="Filter designators"
          placeholder="Filter designators"
          value={search}
          onChange={(event) => changeSearch(event.target.value)}
        />
        {canSelectMatches && (
          <CentroidIconButton
            icon="selectAll"
            label="Select all"
            disabled={disabled}
            onClick={() => {
              // Group keys locate all repeated placements in multiple mode. Single mode needs
              // each matching index so every occurrence is selected.
              const keys = new Set<DesignatorLocatorKey>(
                multiple ? rows.map(([key]) => key) : rows.flatMap(([, { indices }]) => indices),
              );
              onPreview(null);
              onLocate(keys, autoZoom);
            }}
          />
        )}
        <CentroidIconButton
          icon="clear"
          label="Clear designator filter"
          disabled={disabled || !search}
          onClick={() => {
            // Clearing the filter leaves selected locations intact and returns focus for the next query.
            setSearch('');
            onPreview(null);
            filterInput.current?.focus();
          }}
        />
      </div>
      <fieldset className={styles.list} aria-label="Centroid designators" disabled={disabled}>
        <div className={styles.tags}>
          {multiple
            ? rows.map(([key, { label }]) => (
                <label
                  key={key}
                  className={styles.tag}
                  onPointerEnter={(event) => {
                    if (!disabled && event.pointerType !== 'touch') onPreview(key);
                  }}
                  onPointerLeave={() => onPreview(null)}
                >
                  <input
                    type="checkbox"
                    checked={selected.has(key)}
                    onChange={(event) => {
                      const next = new Set(selected);
                      if (event.target.checked) next.add(key);
                      else next.delete(key);
                      onLocate(next, autoZoom);
                    }}
                  />
                  <span>{label}</span>
                </label>
              ))
            : rows.flatMap(([, { label, indices }]) =>
                indices.map((index, occurrence) => (
                  <button
                    key={index}
                    type="button"
                    className={styles.tag}
                    aria-pressed={selected.has(index)}
                    onPointerEnter={(event) => {
                      if (!disabled && event.pointerType !== 'touch') onPreview(index);
                    }}
                    onPointerLeave={() => onPreview(null)}
                    onClick={() => onLocate(new Set([index]), autoZoom)}
                  >
                    {indices.length > 1
                      ? `${label} (${occurrence + 1} of ${indices.length})`
                      : label}
                  </button>
                )),
              )}
          {!rows.length && <p className={styles.empty}>No matching designators.</p>}
        </div>
        {warning && (
          <p className={styles.empty} role="alert">
            {warning}
          </p>
        )}
      </fieldset>
      {!!missing.length && (
        <p className={styles.empty} role="status">
          Designators not found: {missing.join(', ')}
        </p>
      )}
      <div className={styles.options}>
        <CentroidIconButton
          icon="multiple"
          label="Select multiple designators"
          disabled={disabled}
          aria-pressed={multiple}
          onClick={() => changeMode(!multiple)}
        />
        <CentroidIconButton
          icon="autoZoom"
          label="Auto-zoom to selection"
          disabled={disabled}
          aria-pressed={autoZoom}
          onClick={() => {
            setAutoZoom(!autoZoom);
            if (!autoZoom && selected.size) onLocate(selected, true);
          }}
        />
        <CentroidIconButton
          icon="flash"
          label="Flash selected"
          disabled={disabled || !selected.size}
          onClick={() => onLocate(selected, autoZoom && !mapMode)}
        />
        <CentroidIconButton
          icon="clearSelection"
          label="Clear designator selection"
          disabled={disabled || !selected.size}
          onClick={() => onLocate(new Set(), false)}
        />
        {/* Artwork can still be selected when the placement file is hidden. */}
        <CentroidIconButton
          icon="clearObjects"
          label="Clear object selection"
          description={`Clear object selection (${fixedMenuShortcuts[clearSelectionAction.label]})`}
          disabled={clearSelectionAction.disabled === true}
          onClick={() => {
            clearSelectionAction.run();
            setPadResult(undefined);
          }}
        />
      </div>
      <div className={styles.padOptions}>
        <label className={styles.padOption}>
          <input
            type="checkbox"
            disabled={disabled}
            checked={showRadius}
            onChange={(event) => onShowRadiusChange(event.target.checked)}
          />
          Show radius
        </label>
        <label className={styles.padOption}>
          Radius (mm)
          <input
            className={styles.radius}
            type="number"
            disabled={disabled}
            step="0.1"
            max={centroidLimits.coordinateMm}
            aria-invalid={!validRadius}
            value={radius}
            onChange={(event) => {
              setPadResult(undefined);
              onRadiusChange(event.target.value);
            }}
          />
        </label>
        <CentroidIconButton
          icon="pads"
          label="Select overlapping pads"
          disabled={disabled || !canSelect || !selected.size || !validRadius}
          onClick={() => setPadResult({ selection: selected, radius, message: onSelect() })}
        />
      </div>
      {padNotice && (
        <p className={styles.empty} role="status">
          {padNotice}
        </p>
      )}
    </fieldset>
  );
}
