import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import styles from './StencilWorkspace.module.css';

// Replay order is authoritative; editing/toggling never implies that operations can be reordered safely.
export function StencilOperationStack({
  layer,
  disabled,
  onEdit,
  onToggle,
}: {
  layer: BoardLayer<GeometryDocument>;
  disabled: boolean;
  onEdit: (id: string) => void;
  onToggle: (id: string) => void;
}) {
  const entries = (layer.artworkReplacements ?? []).flatMap((op) => {
    try {
      const payload = JSON.parse(op.recipe);
      const recipe = payload.stencil,
        batch = payload.stencilBatch;
      return recipe || batch
        ? [
            {
              op,
              label: recipe
                ? `${recipe.edit.kind} · ${recipe.targets.length} targets`
                : `Rules · ${batch.accepted.length} targets`,
            },
          ]
        : [];
    } catch {
      return [];
    }
  });
  if (!entries.length) return null;
  return (
    <section
      className={styles.operationStack}
      aria-label={`Stencil operations for ${layer.displayName}`}
    >
      {entries.map(({ op, label }) => (
        <div key={op.id} className={styles.operationRow}>
          <input
            type="checkbox"
            aria-label={`Enable operation ${op.name}`}
            checked={op.enabled}
            disabled={disabled}
            onChange={() => onToggle(op.id)}
          />
          <button
            type="button"
            disabled={disabled}
            title="Open operation; double-click also edits"
            onClick={() => onEdit(op.id)}
            onDoubleClick={() => onEdit(op.id)}
          >
            {op.name}
            <small>{label}</small>
          </button>
        </div>
      ))}
    </section>
  );
}
