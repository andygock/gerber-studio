import { exportSvg } from '@gerber-studio/exporter-svg';
import type { DrawingDefinition } from '@gerber-studio/shared';
import { useState } from 'react';
import { resolveDrawingDefinitions } from '../artwork/drawing';
import styles from './DrawingPanel.module.css';
import { oneOf, useSessionSetting } from './session-setting';

// Operands stay editable; dissolving a result restores their own material contribution.
export function DrawingBooleanTools({
  definitions,
  selected,
  disabled,
  save,
}: {
  definitions: readonly DrawingDefinition[];
  selected: DrawingDefinition;
  disabled: boolean;
  save: (definitions: readonly DrawingDefinition[]) => Promise<boolean>;
}) {
  const [other, setOther] = useState(selected.boolean?.operands[1] ?? '');
  type Operation = NonNullable<DrawingDefinition['boolean']>['operation'];
  const [choice, setChoice] = useSessionSetting<Operation>(
    selected.boolean ? undefined : 'draw.boolean.operation',
    selected.boolean?.operation ?? 'union',
    oneOf('union', 'subtract', 'intersect', 'xor'),
  );
  const [status, setStatus] = useState('');
  const [preview, setPreview] = useState<{
    definitions: readonly DrawingDefinition[];
    key: string;
    src: string;
  } | null>(null);
  const candidates = definitions.filter((d) => d.id !== selected.id);
  const operand = candidates.some((d) => d.id === other) ? other : candidates[0]?.id;
  const previewKey = `${selected.id}:${operand}:${choice}`;
  const result = (): DrawingDefinition => ({
    id: selected.boolean ? selected.id : crypto.randomUUID(),
    enabled: true,
    polarity: selected.polarity,
    primitive: selected.primitive,
    boolean: {
      operation: choice,
      operands: [selected.boolean?.operands[0] ?? selected.id, operand as string],
    },
  });
  const resultDefinitions = (value: DrawingDefinition) => [
    ...definitions.filter((d) => !selected.boolean || d.id !== selected.id),
    value,
  ];
  const publish = (values: readonly DrawingDefinition[]) =>
    void save(values)
      .then((ok) =>
        setStatus(ok ? 'Boolean applied; operands remain editable.' : 'Boolean not applied.'),
      )
      .catch((error) => setStatus(String(error)));
  return (
    <section className={styles.form} aria-label="Boolean drawing tools">
      {selected.boolean ? (
        <>
          <p>
            {selected.boolean.operation}: {selected.boolean.operands.join(' / ')}
          </p>
          <button
            type="button"
            disabled={disabled}
            onClick={() => publish(definitions.filter((d) => d.id !== selected.id))}
          >
            Dissolve Boolean
          </button>
        </>
      ) : null}
      {candidates.length > 0 && (
        <>
          <label>
            Boolean
            <select
              aria-label="Boolean operation"
              value={choice}
              onChange={(event) => setChoice(event.target.value as Operation)}
            >
              <option value="union">Union</option>
              <option value="subtract">Subtract A − B</option>
              <option value="intersect">Intersect</option>
              <option value="xor">XOR</option>
            </select>
          </label>
          <label>
            Operand B
            <select
              aria-label="Boolean operand B"
              value={operand}
              onChange={(event) => setOther(event.target.value)}
            >
              {candidates.map((d, i) => (
                <option key={d.id} value={d.id}>
                  {i + 1}. {d.boolean?.operation ?? d.primitive.kind} ({d.id})
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={disabled || !operand}
            onClick={() => {
              if (operand) publish(resultDefinitions(result()));
            }}
          >
            {selected.boolean ? 'Update Boolean' : 'Apply Boolean'}
          </button>
          <button
            type="button"
            disabled={disabled || !operand}
            onClick={() => {
              try {
                if (!operand) return;
                const value = result();
                const geometry = resolveDrawingDefinitions(resultDefinitions(value)).get(value.id);
                if (!geometry) return;
                setPreview({
                  definitions,
                  key: previewKey,
                  src: `data:image/svg+xml,${encodeURIComponent(exportSvg(geometry))}`,
                });
                setStatus(`Preview area ${geometry.areaMm2.toFixed(6)} mm²`);
              } catch (error) {
                setStatus(String(error));
              }
            }}
          >
            Preview Boolean
          </button>
          {preview?.definitions === definitions && preview.key === previewKey && (
            // biome-ignore lint/performance/noImgElement: generated in-memory SVG requires no network or image optimisation.
            <img className={styles.preview} src={preview.src} alt="Boolean result preview" />
          )}
        </>
      )}
      {status && <p role="status">{status}</p>}
    </section>
  );
}
