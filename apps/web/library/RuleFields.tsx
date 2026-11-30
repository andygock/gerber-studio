import styles from './LibraryPanel.module.css';

// Geometry searches use the same admissible range as the Matching tool, in millimetres.
export function isRuleTolerance(value: number) {
  return Number.isFinite(value) && value >= 0.000003 && value <= 1;
}

// Inline forms work in browser hosts that suppress JavaScript prompt/confirm dialogues and retain drafts.
export function RuleFields({
  name,
  notes,
  tolerance,
  busy,
  onChange,
  onSave,
  onCancel,
}: {
  name: string;
  notes: string;
  tolerance?: { value: string; onChange: (value: string) => void } | undefined;
  busy: boolean;
  onChange: (value: { name: string; notes: string }) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const canSave = !!name.trim() && (!tolerance || isRuleTolerance(Number(tolerance.value)));
  return (
    <form
      className={styles.fields}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave && !busy) onSave();
      }}
    >
      <fieldset disabled={busy}>
        <legend>Library rule</legend>
        <label>
          Rule name
          <input
            required
            maxLength={160}
            value={name}
            onChange={(e) => onChange({ name: e.target.value, notes })}
          />
        </label>
        {tolerance && (
          <label>
            Rule tolerance (mm)
            <input
              type="number"
              required
              min="0.000003"
              max="1"
              step="any"
              value={tolerance.value}
              onChange={(event) => tolerance.onChange(event.target.value)}
            />
          </label>
        )}
        <label>
          Rule notes
          <textarea
            rows={2}
            maxLength={10000}
            value={notes}
            onChange={(e) => onChange({ name, notes: e.target.value })}
          />
        </label>
        <div className={styles.actions}>
          <button type="submit" disabled={!canSave}>
            Save rule
          </button>
          <button type="button" onClick={onCancel}>
            Cancel rule
          </button>
        </div>
      </fieldset>
    </form>
  );
}
