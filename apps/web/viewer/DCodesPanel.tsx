import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { useMemo, useRef } from 'react';
import styles from './DCodesPanel.module.css';
import type { InspectPick } from './inspection';
import { SplitPanels } from './SplitPanels';

// Read every aperture definition, including unused/redefined tools and blocks; source spans distinguish revisions.
export function DCodesPanel({
  layer,
  sources,
  onHighlight,
  selectedOffset,
  ratio,
  onRatio,
}: {
  layer: BoardLayer<GeometryDocument> | undefined;
  sources: readonly InspectPick[];
  selectedOffset: number | null;
  onHighlight: (picks: readonly InspectPick[], offset: number | null) => void;
  ratio?: number | undefined;
  onRatio?: ((ratio: number) => void) | undefined;
}) {
  const rowButtons = useRef(new Map<number, HTMLButtonElement>());
  const definitions =
    layer?.parseResult?.commands.filter(
      (command) =>
        command.kind === 'parameter' &&
        (command.parameter.code === 'AD' ||
          (command.parameter.code === 'AB' && command.parameter.aperture !== undefined)),
    ) ?? [];
  // Index provenance once; a large tool wheel must not rescan every exposure for every table row.
  const sourceIndex = useMemo(() => {
    const index = new Map<string, InspectPick[]>();
    for (const pick of sources) {
      const key = `${pick.metadata?.aperture}:${pick.metadata?.definition?.span?.startOffset ?? ''}`;
      const list = index.get(key) ?? [];
      list.push(pick);
      index.set(key, list);
    }
    return index;
  }, [sources]);
  const command = definitions.find((entry) => entry.span.startOffset === selectedOffset);
  return (
    <section className={styles.panel} aria-label="D-code definitions">
      <header className={styles.header}>
        <span className={styles.name}>
          {layer?.displayName ?? 'Choose a layer'} · {definitions.length} tools
        </span>
        <button
          type="button"
          onClick={() => {
            onHighlight([], null);
          }}
        >
          Clear highlight
        </button>
      </header>
      <SplitPanels
        primaryLabel="D-code table"
        secondaryLabel="D-code properties"
        resetKey={selectedOffset}
        ratio={ratio}
        onRatio={onRatio}
        primary={
          <table className={styles.table} aria-label="D-codes">
            <thead>
              <tr>
                <th>D-code</th>
                <th>Template</th>
                <th>Uses</th>
              </tr>
            </thead>
            <tbody>
              {definitions.map((entry, index) => {
                if (
                  entry.kind !== 'parameter' ||
                  (entry.parameter.code !== 'AD' && entry.parameter.code !== 'AB')
                )
                  return null;
                const definition = entry.parameter;
                const picks = [
                  ...(sourceIndex.get(`${Number(definition.aperture)}:${entry.span.startOffset}`) ??
                    []),
                  ...(sourceIndex.get(`${Number(definition.aperture)}:`) ?? []),
                ];
                return (
                  // Native row buttons retain keyboard activation alongside full-row pointer activation.
                  <tr
                    key={entry.span.startOffset}
                    aria-selected={selectedOffset === entry.span.startOffset}
                    onClick={() => {
                      onHighlight(picks, entry.span.startOffset);
                    }}
                  >
                    <td>
                      <button
                        type="button"
                        ref={(element) => {
                          if (element) rowButtons.current.set(index, element);
                          else rowButtons.current.delete(index);
                        }}
                        onKeyDown={(event) => {
                          if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
                            event.preventDefault();
                            const next =
                              event.key === 'Home'
                                ? 0
                                : event.key === 'End'
                                  ? definitions.length - 1
                                  : Math.max(
                                      0,
                                      Math.min(
                                        definitions.length - 1,
                                        index + (event.key === 'ArrowUp' ? -1 : 1),
                                      ),
                                    );
                            rowButtons.current.get(next)?.click();
                            rowButtons.current.get(next)?.focus();
                          }
                        }}
                      >
                        D{definition.aperture}
                      </button>
                    </td>
                    <td>{definition.code === 'AD' ? definition.template : 'Block'}</td>
                    <td>{picks.length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        }
        secondary={
          <div className={styles.properties}>
            <h2>D-code properties</h2>
            {command?.kind === 'parameter' &&
              (command.parameter.code === 'AD' || command.parameter.code === 'AB') && (
                <dl>
                  <dt>D-code</dt>
                  <dd>D{command.parameter.aperture}</dd>
                  <dt>Template</dt>
                  <dd>{command.parameter.code === 'AD' ? command.parameter.template : 'Block'}</dd>
                  <dt>Definition</dt>
                  <dd>{command.raw}</dd>
                  <dt>Parameters (source units)</dt>
                  <dd>
                    {command.parameter.code === 'AD'
                      ? command.parameter.modifiers.join(' × ') || 'None'
                      : 'Aperture block'}
                  </dd>
                  <dt>Units at definition</dt>
                  <dd>
                    {layer?.parseResult?.commands
                      .slice(0, layer.parseResult.commands.indexOf(command))
                      .filter(
                        (entry) => entry.kind === 'parameter' && entry.parameter.code === 'MO',
                      )
                      .map((entry) =>
                        entry.kind === 'parameter' && entry.parameter.code === 'MO'
                          ? entry.parameter.units
                          : '',
                      )
                      .at(-1) ??
                      layer?.sourceUnits ??
                      'Configured / unspecified'}
                  </dd>
                  <dt>Source line</dt>
                  <dd>{command.span.startLine}</dd>
                </dl>
              )}
            {selectedOffset === null && <p>Select a tool to view properties.</p>}
            <p>
              {layer?.artworkEdited
                ? 'Original definitions; edited artwork has no tool attribution.'
                : 'Highlights original dark/clear operations, including covered material.'}
            </p>
          </div>
        }
      />
    </section>
  );
}
