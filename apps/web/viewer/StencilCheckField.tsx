import {
  editStencilLength,
  isAutomaticStencilLength,
  type StencilLengthLimit,
  type StencilProfile,
  stencilLengthDefault,
} from '../artwork/stencil-checks';
import { Tooltip } from '../ui/Tooltip';
import styles from './StencilChecksPanel.module.css';
import { oneOf, useSessionSetting } from './session-setting';

export function StencilCheckField({
  label,
  value,
  onChange,
  step = 'any',
  defaultValue,
  reason,
  onReset,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step?: string;
  defaultValue?: number | undefined;
  reason?: string | undefined;
  onReset?: (() => void) | undefined;
}) {
  const tooltip =
    reason ??
    (defaultValue !== undefined && Number.isFinite(value) && value !== defaultValue
      ? `Manual override. The default for this check is ${defaultValue}.`
      : undefined);
  return (
    <div className={onReset ? styles.fieldWithReset : undefined}>
      <label className={tooltip ? styles.overrideField : undefined}>
        <span className={styles.fieldTitle}>
          <span>{label}</span>
          {(onReset || defaultValue !== undefined) && (
            <span
              aria-hidden="true"
              className={tooltip ? styles.overrideText : styles.hiddenAction}
            >
              Override
            </span>
          )}
        </span>
        <Tooltip asChild description={tooltip}>
          <input
            aria-label={label}
            type="number"
            step={step}
            value={Number.isFinite(value) ? value : ''}
            onChange={(e) => onChange(e.target.value === '' ? Number.NaN : Number(e.target.value))}
          />
        </Tooltip>
      </label>
      {onReset && (
        <button
          type="button"
          aria-label={`Restore automatic ${label.toLowerCase().replace(/ \(mm\)$/, '')}`}
          className={tooltip ? undefined : styles.hiddenAction}
          disabled={!tooltip}
          onClick={onReset}
        >
          Restore auto
        </button>
      )}
    </div>
  );
}

export function StencilLengthField({
  label,
  limit,
  profile,
  onChange,
}: {
  label: string;
  limit: StencilLengthLimit;
  profile: StencilProfile;
  onChange: (profile: StencilProfile) => void;
}) {
  const manual = !isAutomaticStencilLength(profile, limit);
  return (
    <StencilCheckField
      label={label}
      value={profile[limit]}
      step="0.01"
      onChange={(value) => onChange(editStencilLength(profile, limit, value))}
      reason={
        manual
          ? `Manual override. This value stays fixed when foil thickness changes. Automatic limit: ${stencilLengthDefault(limit, profile.thicknessMm)} mm.`
          : undefined
      }
      onReset={() => onChange(editStencilLength(profile, limit))}
    />
  );
}

const millimetresPerInch = 25.4;

// Unit selection only changes display and entry. Switching units never round-trips the saved value.
export function StencilFoilField({
  name = 'Foil thickness',
  tool,
  thicknessMm,
  onChange,
}: {
  name?: string;
  tool: 'checks' | 'stencil';
  thicknessMm: number;
  onChange: (millimetres: number) => void;
}) {
  const [unit, setUnit] = useSessionSetting<'mm' | 'in'>(
    `${tool}.foilUnit`,
    'mm',
    oneOf('mm', 'in'),
  );
  const inInches = unit === 'in';
  return (
    <div className={styles.foilFields}>
      <StencilCheckField
        label={`${name} (${unit})`}
        value={inInches ? Number((thicknessMm / millimetresPerInch).toPrecision(12)) : thicknessMm}
        step={inInches ? '0.001' : '0.01'}
        onChange={(value) =>
          onChange(inInches ? Number((value * millimetresPerInch).toPrecision(15)) : value)
        }
      />
      <label>
        Unit
        <select
          aria-label={`${name} unit`}
          value={unit}
          onChange={(e) => setUnit(e.target.value === 'in' ? 'in' : 'mm')}
        >
          <option value="mm">mm</option>
          <option value="in">in</option>
        </select>
      </label>
    </div>
  );
}
