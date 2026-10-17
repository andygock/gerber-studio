import type { SelectionItem } from '@gerber-studio/geometry';
import { useId, useRef, useState } from 'react';
import type { SelectionModifiers } from '../selection/ordered';
import { ContextMenu } from './ContextMenu';
import { HighlightLegend } from './HighlightLegend';
import type { MenuAction } from './MenuBar';
import { PanelSection } from './PanelGroup';
import styles from './PatternPanel.module.css';
import type { PatternSelection } from './usePatternSelection';

export function PatternPanel({
  items,
  name,
  error,
  selection,
  onFocus,
  onItemHighlight,
  actions = [],
}: {
  items: readonly SelectionItem[];
  onItemHighlight?: (id: string | null) => void;
  actions?: readonly MenuAction[];
  name: string | null;
  error: string | null;
  selection: PatternSelection;
  onFocus: (index: number, modifiers?: SelectionModifiers) => void;
}) {
  const [page, setPage] = useState(0),
    [resultPage, setResultPage] = useState(0);
  const [menu, setMenu] = useState<{ index: number; x: number; y: number } | null>(null);
  const itemRows = useRef(new Map<number, HTMLTableRowElement>());
  const itemAnchor = useRef<{ owner: readonly SelectionItem[]; index: number } | null>(null);
  // Ranges are tied to the actual item list; old anchors cannot select unrelated replacement IDs.
  const selectItem = (index: number, modifiers: SelectionModifiers) => {
    const item = items[index];
    if (!item) return;
    const anchor = itemAnchor.current;
    if (modifiers.shiftKey && anchor?.owner === items) {
      selection.select(
        items
          .slice(Math.min(anchor.index, index), Math.max(anchor.index, index) + 1)
          .map((value) => value.id),
        modifiers.ctrlKey || modifiers.metaKey ? 'add' : 'replace',
      );
    } else {
      selection.select([item.id], modifiers.ctrlKey || modifiers.metaKey ? 'toggle' : 'replace');
      itemAnchor.current = { owner: items, index };
    }
  };
  const rows = useRef(new Map<number, HTMLTableRowElement>());
  const reasonId = useId();
  const busy = selection.status === 'Searching',
    matches = selection.result?.matches ?? [];
  const tolerance = Number(selection.tolerance);
  const unavailable = busy
    ? 'Wait for the search to finish, or cancel it.'
    : !selection.ids.length
      ? 'Select one or more items to find matching patterns.'
      : selection.ids.length > 64
        ? 'Use at most 64 items in the source pattern.'
        : !selection.tolerance.trim() ||
            !Number.isFinite(tolerance) ||
            tolerance < 0.000003 ||
            tolerance > 1
          ? 'Enter a tolerance between 0.000003 and 1 mm.'
          : '';
  // Clamp stored pages when geometry/results shrink and render at most 100 rows per table.
  const itemPage = Math.min(page, Math.max(0, Math.ceil(items.length / 100) - 1));
  const matchPage = Math.min(resultPage, Math.max(0, Math.ceil(matches.length / 100) - 1));
  return (
    <aside className={styles.panel} aria-label="Pattern selection and matching">
      <h2>Selection and matching</h2>
      <p>{name ?? 'Choose a visible layer'}</p>
      {error && <p role="alert">{error}</p>}
      <output aria-label="Selected items">{selection.ids.length} selected</output>
      <div className={styles.controls}>
        <button
          type="button"
          onClick={selection.clear}
          disabled={!selection.ids.length && !selection.result}
        >
          Clear selection
        </button>
        <label>
          Tolerance (mm)
          <input
            aria-label="Matching tolerance (mm)"
            type="number"
            min="0.000003"
            max="1"
            step="0.001"
            value={selection.tolerance}
            onChange={(e) => selection.setTolerance(e.target.value)}
          />
        </label>
        <button
          type="button"
          onClick={() => void selection.run()}
          disabled={!!unavailable}
          aria-describedby={unavailable ? reasonId : undefined}
        >
          Find matches
        </button>
        {busy && (
          <button type="button" onClick={selection.cancel}>
            Cancel search
          </button>
        )}
      </div>
      {unavailable && <p id={reasonId}>{unavailable}</p>}
      <output aria-label="Pattern search status">
        {busy ? `Searching ${Math.round(selection.progress * 100)}%` : selection.status}
      </output>
      {(selection.result ? selection.sourceIds : selection.ids).length > 0 && (
        <p>
          Source pattern: {(selection.result ? selection.sourceIds : selection.ids).length} items
        </p>
      )}
      {(selection.ids.length > 0 || matches.length > 0) && <HighlightLegend />}
      <PanelSection title={<>Items ({items.length})</>}>
        <div className={styles.paging}>
          <button
            type="button"
            aria-label="Previous item page"
            disabled={itemPage === 0}
            onClick={() => setPage(itemPage - 1)}
          >
            Previous
          </button>
          <span>{itemPage + 1}</span>
          <button
            type="button"
            aria-label="Next item page"
            disabled={(itemPage + 1) * 100 >= items.length}
            onClick={() => setPage(itemPage + 1)}
          >
            Next
          </button>
        </div>
        <table
          className={styles.items}
          // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: selectable rows form a keyboard-operable data grid.
          role="grid"
          aria-multiselectable="true"
          aria-label="Items"
        >
          <thead>
            <tr>
              <th scope="col" aria-label="Selection" />
              <th scope="col">#</th>
              <th scope="col">X</th>
              <th scope="col">Y</th>
            </tr>
          </thead>
          <tbody>
            {items.slice(itemPage * 100, (itemPage + 1) * 100).map((item, index) => (
              <tr
                key={item.id}
                data-selected={selection.ids.includes(item.id)}
                aria-selected={selection.ids.includes(item.id)}
                aria-label={`Item ${itemPage * 100 + index + 1}`}
                tabIndex={0}
                ref={(row) => {
                  const position = itemPage * 100 + index;
                  if (row) itemRows.current.set(position, row);
                  else itemRows.current.delete(position);
                }}
                onFocus={() => onItemHighlight?.(item.id)}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) onItemHighlight?.(null);
                }}
                onMouseEnter={() => onItemHighlight?.(item.id)}
                onMouseLeave={(event) => {
                  if (!event.currentTarget.contains(document.activeElement))
                    onItemHighlight?.(null);
                }}
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  selectItem(itemPage * 100 + index, event);
                }}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  const position = itemPage * 100 + index;
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    selectItem(position, event);
                  } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                    event.preventDefault();
                    const next = Math.max(
                      0,
                      Math.min(
                        items.length - 1,
                        event.key === 'Home'
                          ? 0
                          : event.key === 'End'
                            ? items.length - 1
                            : position + (event.key === 'ArrowDown' ? 1 : -1),
                      ),
                    );
                    setPage(Math.floor(next / 100));
                    // Focus after pagination has mounted the destination row.
                    requestAnimationFrame(() => itemRows.current.get(next)?.focus());
                  }
                }}
              >
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Select ${item.id}`}
                    checked={selection.ids.includes(item.id)}
                    onClick={(event) => event.stopPropagation()}
                    onChange={() => {
                      selection.select([item.id], 'toggle');
                      itemAnchor.current = { owner: items, index: itemPage * 100 + index };
                    }}
                  />
                </td>
                <td title={item.id}>{itemPage * 100 + index + 1}</td>
                <td>{item.centre.x.toFixed(3)}</td>
                <td>{item.centre.y.toFixed(3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </PanelSection>
      {matches.length > 0 && (
        <>
          <h3>Matches ({matches.length})</h3>
          <div className={styles.paging}>
            <button
              type="button"
              aria-label="Previous match page"
              disabled={matchPage === 0}
              onClick={() => setResultPage(matchPage - 1)}
            >
              Previous
            </button>
            <span>{matchPage + 1}</span>
            <button
              type="button"
              aria-label="Next match page"
              disabled={(matchPage + 1) * 100 >= matches.length}
              onClick={() => setResultPage(matchPage + 1)}
            >
              Next
            </button>
          </div>
          <table
            className={styles.results}
            // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: selectable rows form a keyboard-operable data grid.
            role="grid"
            aria-label="Matches"
            aria-multiselectable="true"
          >
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">X</th>
                <th scope="col">Y</th>
                <th scope="col">θ</th>
              </tr>
            </thead>
            <tbody>
              {matches.slice(matchPage * 100, (matchPage + 1) * 100).map((match, localIndex) => {
                // Keep result indices global across pages so selection, hover and canvas transforms refer to the same match.
                const index = matchPage * 100 + localIndex,
                  point = items.find((item) => item.id === match.correspondence[0])?.centre;
                return (
                  <tr
                    key={match.itemIds.join(',')}
                    data-selected={selection.matchIndices.includes(index)}
                    data-hovered={selection.hovered === index}
                    aria-selected={selection.matchIndices.includes(index)}
                    aria-label={`Match ${index + 1}`}
                    tabIndex={0}
                    ref={(row) => {
                      if (row) rows.current.set(index, row);
                      else rows.current.delete(index);
                    }}
                    onFocus={() => selection.hover(index)}
                    onBlur={() => selection.hover(null)}
                    onMouseEnter={() => selection.hover(index)}
                    onMouseLeave={() => selection.hover(null)}
                    onClick={(event) => {
                      event.currentTarget.focus({ preventScroll: true });
                      onFocus(index, event);
                    }}
                    onContextMenu={(event) => {
                      if (!actions.length) return;
                      event.preventDefault();
                      if (!selection.matchIndices.includes(index)) onFocus(index);
                      setMenu({ index, x: event.clientX, y: event.clientY });
                    }}
                    onKeyDown={(event) => {
                      if (
                        actions.length &&
                        (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))
                      ) {
                        event.preventDefault();
                        if (!selection.matchIndices.includes(index)) onFocus(index);
                        const bounds = event.currentTarget.getBoundingClientRect();
                        setMenu({ index, x: bounds.left, y: bounds.bottom });
                      } else if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onFocus(index, event);
                      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                        event.preventDefault();
                        const next = index + (event.key === 'ArrowUp' ? -1 : 1);
                        const row = rows.current.get(next);
                        if (row) {
                          row.focus();
                          if (event.shiftKey) onFocus(next, event);
                        }
                      }
                    }}
                  >
                    <td>{index + 1}</td>
                    <td>{point?.x.toFixed(3)}</td>
                    <td>{point?.y.toFixed(3)}</td>
                    <td>
                      {match.ambiguous
                        ? '—'
                        : `${(((match.transform.angle * 180) / Math.PI + 360) % 360).toFixed(2)}°`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
      {menu && matches[menu.index] && (
        <ContextMenu
          label="Artwork actions"
          position={menu}
          actions={actions}
          onClose={(restore) => {
            setMenu(null);
            if (restore) rows.current.get(menu.index)?.focus();
          }}
        />
      )}
    </aside>
  );
}
