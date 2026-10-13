import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { useMemo, useState } from 'react';
import type { InspectPick } from './inspection';
import styles from './ToolsPanel.module.css';

// Read every aperture definition, including unused/redefined tools and blocks; source spans distinguish revisions.
export function DCodesPanel({
  layer,
  sources,
  onHighlight,
}: {
  layer: BoardLayer<GeometryDocument> | undefined;
  sources: readonly InspectPick[];
  onHighlight: (picks: readonly InspectPick[]) => void;
}) {
  const [selected, setSelected] = useState<number | null>(null);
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
  const command = selected === null ? undefined : definitions[selected];
  return (
    <section className={styles.panel} aria-label="D-code definitions">
      <p>{layer?.displayName ?? 'Choose a layer'}</p>
      {layer?.artworkEdited && (
        <p>Original source definitions; edited artwork has no D-code attribution.</p>
      )}
      <table>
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
                aria-selected={selected === index}
                onClick={() => {
                  setSelected(index);
                  onHighlight(picks);
                }}
              >
                <td>
                  <button type="button">D{definition.aperture}</button>
                </td>
                <td>{definition.code === 'AD' ? definition.template : 'Block'}</td>
                <td>{picks.length}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {command?.kind === 'parameter' &&
        (command.parameter.code === 'AD' || command.parameter.code === 'AB') && (
          <dl>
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
                .filter((entry) => entry.kind === 'parameter' && entry.parameter.code === 'MO')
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
      <p>Highlights are original dark/clear operations, including covered material.</p>
      <button
        type="button"
        onClick={() => {
          setSelected(null);
          onHighlight([]);
        }}
      >
        Clear highlight
      </button>
    </section>
  );
}
