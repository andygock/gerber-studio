import { useEffect, useState } from 'react';

/** Keep incomplete keyboard input (including a leading minus) until a valid coordinate exists. */
export function CoordinateField({
  axis,
  value,
  onChange,
}: {
  axis: 'X' | 'Y';
  value: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(value.toFixed(3)),
    [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setDraft(value.toFixed(3));
  }, [value, editing]);
  return (
    <label>
      {axis}{' '}
      <input
        aria-label={`Measure ${axis} (mm)`}
        type="number"
        step="0.001"
        value={draft}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onChange={(event) => {
          const text = event.target.value;
          setDraft(text);
          const number = Number(text);
          // Commit only finite bounded values; the draft stays editable until blur resynchronises it with accepted state.
          if (text !== '' && Number.isFinite(number) && Math.abs(number) <= 100000)
            onChange(number);
        }}
      />
    </label>
  );
}
