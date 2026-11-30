import { useId, useState } from 'react';

export function StencilNumberInput({
  label,
  caption,
  value,
  onChange,
  step = 'any',
  disabled,
}: {
  label?: string;
  caption?: string;
  value: number | null | undefined;
  onChange: (value: number) => void;
  step?: string;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const inputId = useId();
  const displayed = value == null || !Number.isFinite(value) ? '' : Number(value.toFixed(3));
  const input = (
    <input
      id={caption ? inputId : undefined}
      aria-label={label}
      disabled={disabled}
      type="number"
      step={step}
      value={draft ?? displayed}
      onChange={(event) => {
        const input = event.currentTarget;
        // Keep the user's in-progress text without feeding the rounded display into the recipe.
        if (input === input.ownerDocument.activeElement) setDraft(input.value);
        onChange(input.value === '' ? Number.NaN : input.valueAsNumber);
      }}
      onBlur={() => setDraft(null)}
    />
  );
  return caption ? (
    <label htmlFor={inputId}>
      {caption}
      {input}
    </label>
  ) : (
    input
  );
}
