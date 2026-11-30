import type { SelectionItem } from '@gerber-studio/geometry';
import { useId, useRef, useState } from 'react';
import type { SelectionModifiers } from '../selection/ordered';
import { Tooltip } from '../ui/Tooltip';
import { ContextMenu } from './ContextMenu';
import { HighlightLegend } from './HighlightLegend';
import { type MenuAction, menuActionText } from './MenuBar';
import { PanelSection } from './PanelGroup';
import styles from './PatternPanel.module.css';
import { type PairFilters, pairAlternatives } from './pair-matching';
import type { PatternSelection } from './usePatternSelection';

export function PatternPanel({
  items,
  componentCount = 0,
  name,
  error,
  selection,
  clearSelectionAction,
  onFocus,
  onItemHighlight,
  actions = [],
}: {
  items: readonly SelectionItem[];
  componentCount?: number;
  onItemHighlight?: (id: string | null) => void;
  actions?: readonly MenuAction[];
  name: string | null;
  error: string | null;
  selection: PatternSelection;
  clearSelectionAction: MenuAction;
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
  const review = selection.pairReview;
  const matchRows = matches
    .map((match, index) => ({ match, index }))
    .filter(({ index }) => !review || review.eligibleKeys.has(index));
  const pairLabel = (key: number) => (key === -1 ? 'original pair' : `match ${key + 1}`);
  const setFilter = (change: Partial<PairFilters>) =>
    selection.setPairFilters({ ...selection.pairFilters, ...change });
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
  const matchPage = Math.min(resultPage, Math.max(0, Math.ceil(matchRows.length / 100) - 1));
  return (
    <aside className={styles.panel} aria-label="Pattern selection and matching">
      <h2>Selection and matching</h2>
      <p>{name ?? 'Choose a visible layer'}</p>
      {error && <p role="alert">{error}</p>}
      <div className={styles.controls}>
        <Tooltip asChild description={menuActionText(clearSelectionAction)}>
          <button
            type="button"
            onClick={clearSelectionAction.run}
            disabled={clearSelectionAction.disabled}
          >
            {clearSelectionAction.label}
          </button>
        </Tooltip>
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
                <Tooltip asChild description={item.id}>
                  <td>{itemPage * 100 + index + 1}</td>
                </Tooltip>
                <td>{item.centre.x.toFixed(3)}</td>
                <td>{item.centre.y.toFixed(3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </PanelSection>
      {review && (
        <section className={styles.pairReview} aria-label="Pair choices">
          <div className={styles.pairActions}>
            <label>
              <input
                type="checkbox"
                aria-label="Include original pair"
                checked={selection.sourceSelected}
                disabled={!review.eligibleKeys.has(-1)}
                onChange={selection.toggleSourcePair}
              />
              Original pair
            </label>
            <button
              type="button"
              aria-label="Clear pair choices"
              disabled={!review.keys.length}
              onClick={selection.clearPairChoices}
            >
              Clear choices
            </button>
          </div>
          <p>Dashed: all alternatives · solid: selected. New choices replace conflicting pairs.</p>
          <Tooltip
            asChild
            description="Deterministic proposal preserving selected pairs; review alternatives before editing"
          >
            <button
              type="button"
              onClick={selection.selectNonOverlapping}
              disabled={
                selection.result?.status !== 'complete' ||
                review.proposal.length === review.keys.length
              }
            >
              Select non-overlapping matches
            </button>
          </Tooltip>
          <PanelSection title="Match filters">
            <label>
              <input
                type="checkbox"
                checked={selection.pairFilters.region}
                onChange={(event) => {
                  const bounds = items.map((item) => item.bounds);
                  setFilter({
                    region: event.target.checked,
                    ...(event.target.checked && !selection.pairFilters.minX
                      ? {
                          minX: String(Math.min(...bounds.map((b) => b.min.x))),
                          minY: String(Math.min(...bounds.map((b) => b.min.y))),
                          maxX: String(Math.max(...bounds.map((b) => b.max.x))),
                          maxY: String(Math.max(...bounds.map((b) => b.max.y))),
                        }
                      : {}),
                  });
                }}
              />
              Limit to region (world mm)
            </label>
            {selection.pairFilters.region && (
              <div className={styles.filterBounds}>
                {(['minX', 'minY', 'maxX', 'maxY'] as const).map((key) => (
                  <label key={key}>
                    {
                      {
                        minX: 'Minimum X',
                        minY: 'Minimum Y',
                        maxX: 'Maximum X',
                        maxY: 'Maximum Y',
                      }[key]
                    }{' '}
                    (mm)
                    <input
                      type="number"
                      step="any"
                      value={selection.pairFilters[key]}
                      onChange={(event) => setFilter({ [key]: event.target.value })}
                    />
                  </label>
                ))}
              </div>
            )}
            <label>
              Pair angle relative to original
              <select
                value={selection.pairFilters.angle}
                onChange={(event) =>
                  setFilter({ angle: event.target.value as PairFilters['angle'] })
                }
              >
                <option value="any">Any angle</option>
                <option value="parallel">Parallel</option>
                <option value="perpendicular">Perpendicular</option>
                <option value="custom">Custom angle</option>
              </select>
            </label>
            {selection.pairFilters.angle === 'custom' && (
              <label>
                Relative angle (°)
                <input
                  type="number"
                  step="any"
                  value={selection.pairFilters.degrees}
                  onChange={(event) => setFilter({ degrees: event.target.value })}
                />
              </label>
            )}
            {selection.pairFilters.angle !== 'any' && (
              <label>
                Angular tolerance (°)
                <input
                  type="number"
                  min="0"
                  max="90"
                  step="any"
                  value={selection.pairFilters.angleTolerance}
                  onChange={(event) => setFilter({ angleTolerance: event.target.value })}
                />
              </label>
            )}
            <label>
              <input
                type="checkbox"
                checked={selection.pairFilters.sameComponent}
                disabled={!componentCount}
                onChange={(event) => setFilter({ sameComponent: event.target.checked })}
              />
              Same supplied component within each pair
            </label>
            {!componentCount && (
              <p>Component identifiers unavailable for these resolved openings.</p>
            )}
            <p>Region requires both complete pads inside. Pair angles ignore a 180° reversal.</p>
          </PanelSection>
          {review.error && <p role="alert">{review.error}</p>}
        </section>
      )}
      {matches.length > 0 && (
        <>
          <h3>Matches ({review ? `${matchRows.length} / ${matches.length}` : matches.length})</h3>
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
              disabled={(matchPage + 1) * 100 >= matchRows.length}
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
                {review && <th scope="col">Pair</th>}
                {review && <th scope="col">Overlap</th>}
              </tr>
            </thead>
            <tbody>
              {matchRows.slice(matchPage * 100, (matchPage + 1) * 100).map(({ match, index }) => {
                // Filtered/paged rows retain original result indices and evidence.
                const point = items.find((item) => item.id === match.correspondence[0])?.centre;
                const pair = review?.pairs.find((pair) => pair.key === index);
                const alternatives =
                  pair && review ? pairAlternatives(pair, review.membership) : [];
                const blocked = review?.blocked.get(index) ?? [];
                const conflictTitle = blocked.length
                  ? `Choosing this pair replaces ${blocked.map(pairLabel).join(', ')}.`
                  : alternatives.length
                    ? `Shares an aperture with ${alternatives.slice(0, 8).map(pairLabel).join(', ')}${alternatives.length > 8 ? ', …' : ''}.`
                    : 'No shared apertures.';
                return (
                  <Tooltip
                    asChild
                    key={match.itemIds.join(',')}
                    description={review ? conflictTitle : undefined}
                  >
                    <tr
                      data-selected={selection.matchIndices.includes(index)}
                      data-hovered={selection.hovered === index}
                      data-excluded={blocked.length > 0}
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
                        } else if (
                          (event.key === 'Enter' || event.key === ' ') &&
                          event.target === event.currentTarget
                        ) {
                          event.preventDefault();
                          onFocus(index, event);
                        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                          event.preventDefault();
                          const position = matchRows.findIndex((row) => row.index === index);
                          const next =
                            matchRows[position + (event.key === 'ArrowUp' ? -1 : 1)]?.index;
                          const row = next === undefined ? undefined : rows.current.get(next);
                          if (row) {
                            row.focus();
                            if (event.shiftKey && next !== undefined) onFocus(next, event);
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
                      {review && (
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Select match ${index + 1}`}
                            checked={selection.matchIndices.includes(index)}
                            aria-description={conflictTitle}
                            onClick={(event) => event.stopPropagation()}
                            onChange={() => onFocus(index, { ctrlKey: true })}
                          />
                        </td>
                      )}
                      {review && (
                        <td className={styles.conflict}>
                          {blocked.length
                            ? 'Excluded'
                            : alternatives.length
                              ? `${alternatives.length} alternatives`
                              : '—'}
                        </td>
                      )}
                    </tr>
                  </Tooltip>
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
