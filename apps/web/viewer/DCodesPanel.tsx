import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { useState } from 'react';
import styles from './CommandLine.module.css';
import type { InspectPick } from './inspection';

// Read every AD definition, including unused/redefined tools; source spans distinguish revisions.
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
      (command) => command.kind === 'parameter' && command.parameter.code === 'AD',
    ) ?? [];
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
            if (entry.kind !== 'parameter' || entry.parameter.code !== 'AD') return null;
            const definition = entry.parameter;
            const picks = sources.filter(
              (pick) =>
                pick.metadata?.aperture === Number(definition.aperture) &&
                (!pick.metadata.definition?.span ||
                  pick.metadata.definition.span.startOffset === entry.span.startOffset),
            );
            return (
              <tr key={entry.span.startOffset} aria-selected={selected === index}>
                <td>
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(index);
                      onHighlight(picks);
                    }}
                  >
                    D{definition.aperture}
                  </button>
                </td>
                <td>{definition.template}</td>
                <td>{picks.length}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {command?.kind === 'parameter' && command.parameter.code === 'AD' && (
        <dl>
          <dt>Definition</dt>
          <dd>{command.raw}</dd>
          <dt>Parameters (source units)</dt>
          <dd>{command.parameter.modifiers.join(' × ') || 'None'}</dd>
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
