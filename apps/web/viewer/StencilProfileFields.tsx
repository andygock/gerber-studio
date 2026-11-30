import { useState } from 'react';
import type { StencilProfileSnapshot } from '../artwork/stencil-analysis';
import {
  defaultStencilProfile,
  editStencilThickness,
  type StencilProfile,
} from '../artwork/stencil-checks';
import { readStencilProfiles, saveStencilProfile } from '../artwork/stencil-profiles';
import { StencilCheckField, StencilFoilField, StencilLengthField } from './StencilCheckField';

// Loading a local profile is an explicit copy; its later storage revisions never change an applied recipe.
export function StencilProfileFields({
  snapshot,
  onChange,
}: {
  snapshot: StencilProfileSnapshot;
  onChange: (p: StencilProfileSnapshot) => void;
}) {
  const [saved, setSaved] = useState<Record<string, StencilProfile>>({}),
    [status, setStatus] = useState('');
  const change = (limits: StencilProfile) =>
    onChange({ ...snapshot, revision: snapshot.revision + 1, limits });
  const number = (
    label: string,
    key: 'minimumAreaRatio' | 'minimumAreaMm2' | 'minimumCornerDegrees' | 'minimumEdgeMm',
  ) => (
    <StencilCheckField
      label={label}
      value={snapshot.limits[key] ?? defaultStencilProfile[key]}
      defaultValue={defaultStencilProfile[key]}
      step={key === 'minimumEdgeMm' ? '0.01' : 'any'}
      onChange={(value) => change({ ...snapshot.limits, [key]: value })}
    />
  );
  return (
    <section>
      <h4>
        Analysis profile · {snapshot.name} r{snapshot.revision}
      </h4>
      <label>
        Recipe profile name
        <input
          aria-label="Recipe profile name"
          maxLength={80}
          value={snapshot.name}
          onChange={(e) =>
            onChange({ ...snapshot, name: e.target.value, revision: snapshot.revision + 1 })
          }
        />
      </label>
      <button type="button" onClick={() => setSaved(readStencilProfiles())}>
        Refresh local analysis profiles
      </button>
      <label>
        Local analysis profile
        <select
          aria-label="Local analysis profile"
          value=""
          onChange={(e) => {
            const selected = saved[e.target.value];
            if (selected)
              onChange({
                version: 1,
                name: e.target.value,
                revision: snapshot.revision + 1,
                limits: structuredClone(selected),
              });
          }}
        >
          <option value="">Choose saved profile</option>
          {Object.keys(saved).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      <button
        type="button"
        onClick={() => {
          try {
            setSaved(saveStencilProfile(snapshot.name, snapshot.limits));
            setStatus('Local profile saved; applied recipes keep their own snapshot.');
          } catch (error) {
            setStatus(String(error));
          }
        }}
      >
        Save local analysis profile
      </button>
      <StencilFoilField
        tool="stencil"
        name="Recipe foil thickness"
        thicknessMm={snapshot.limits.thicknessMm ?? defaultStencilProfile.thicknessMm}
        onChange={(millimetres) => change(editStencilThickness(snapshot.limits, millimetres))}
      />
      {number('Recipe minimum area ratio', 'minimumAreaRatio')}
      <StencilLengthField
        label="Recipe minimum web (mm)"
        limit="minimumWebMm"
        profile={snapshot.limits}
        onChange={change}
      />
      <StencilLengthField
        label="Recipe minimum opening (mm)"
        limit="minimumOpeningMm"
        profile={snapshot.limits}
        onChange={change}
      />
      {number('Recipe minimum opening area (mm²)', 'minimumAreaMm2')}
      {number('Recipe minimum corner angle (degrees)', 'minimumCornerDegrees')}
      {number('Recipe minimum blank-edge clearance (mm)', 'minimumEdgeMm')}
      <label>
        <input
          type="checkbox"
          checked={!!snapshot.limits.blank}
          onChange={(e) =>
            change({
              ...snapshot.limits,
              blank: e.target.checked ? { min: { x: 0, y: 0 }, max: { x: 100, y: 100 } } : null,
            })
          }
        />
        Recipe rectangular blank
      </label>
      {snapshot.limits.blank &&
        (['min', 'max'] as const).flatMap((side) =>
          (['x', 'y'] as const).map((axis) => (
            <label key={`${side}-${axis}`}>
              Recipe blank {side} {axis} (mm)
              <input
                aria-label={`Recipe blank ${side} ${axis} (mm)`}
                type="number"
                step="0.01"
                value={snapshot.limits.blank?.[side][axis] ?? ''}
                onChange={(e) => {
                  const blank = snapshot.limits.blank;
                  if (blank)
                    change({
                      ...snapshot.limits,
                      blank: {
                        ...blank,
                        [side]: { ...blank[side], [axis]: Number(e.target.value) },
                      },
                    });
                }}
              />
            </label>
          )),
        )}
      <p>
        Thresholds are editable process inputs. A zero threshold disables that check. Nominal volume
        assumes straight walls and uniform thickness.
      </p>
      <p role="status">{status}</p>
    </section>
  );
}
