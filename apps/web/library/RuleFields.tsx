import styles from './LibraryPanel.module.css';

// Inline forms work in browser hosts that suppress JavaScript prompt/confirm dialogues and retain drafts.
export function RuleFields({
  name,
  notes,
  busy,
  onChange,
  onSave,
  onCancel,
}: {
  name: string;
  notes: string;
  busy: boolean;
  onChange: (value: { name: string; notes: string }) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <form
      className={styles.fields}
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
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
          <button type="submit" disabled={!name.trim()}>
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
