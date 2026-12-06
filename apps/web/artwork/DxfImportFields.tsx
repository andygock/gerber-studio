import type { DxfImportSettings, DxfPattern } from './dxf';

// Shared controls keep positive-opening and historical nesting semantics explicit in every material flow.
export function DxfImportFields({
  pattern,
  value,
  onChange,
}: {
  pattern: DxfPattern;
  value: DxfImportSettings;
  onChange: (value: DxfImportSettings) => void;
}) {
  const types = [...new Set(pattern.entities.map((e) => e.type))];
  return (
    <>
      <label>
        Boundary interpretation
        <select
          aria-label="DXF boundary interpretation"
          value={value.mode}
          onChange={(e) =>
            onChange({ ...value, mode: e.target.value as DxfImportSettings['mode'] })
          }
        >
          <option value="nested">Nested boundaries (material and holes)</option>
          <option value="openings">Selected shapes are openings (union)</option>
        </select>
      </label>
      {types.includes('HATCH') && (
        <p>Solid hatches retain their own material, holes and islands in either mode.</p>
      )}
      <fieldset>
        <legend>Entity types</legend>
        {types.map((type) => (
          <label key={type}>
            <input
              type="checkbox"
              checked={value.types.includes(type)}
              onChange={() =>
                onChange({
                  ...value,
                  types: value.types.includes(type)
                    ? value.types.filter((t) => t !== type)
                    : [...value.types, type],
                })
              }
            />
            {type} ({pattern.entities.filter((e) => e.type === type).length})
          </label>
        ))}
      </fieldset>
    </>
  );
}
