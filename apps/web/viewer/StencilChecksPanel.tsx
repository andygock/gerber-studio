'use client';
import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer, PointMm } from '@gerber-studio/shared';
import { useEffect, useRef, useState } from 'react';
import { replacementInWorker } from '../artwork/replacement-worker';
import {
  defaultStencilProfile,
  editStencilThickness,
  type StencilProfile,
  type StencilReport,
  validateStencilProfile,
} from '../artwork/stencil-checks';
import { readStencilProfiles, saveStencilProfile } from '../artwork/stencil-profiles';
import { formatStencilMeasurement } from '../artwork/stencil-report-format';
import { StencilCheckField, StencilLengthField } from './StencilCheckField';
import resultStyles from './StencilChecksPanel.module.css';
import { StencilReleasePanel } from './StencilReleasePanel';
import { useSessionSetting } from './session-setting';
import styles from './ToolsPanel.module.css';

// Reports belong to exact geometry and scalar limits. Stale findings remain visible and read-only.
export function StencilChecksPanel({
  layer,
  onFinding,
}: {
  layer: BoardLayer<GeometryDocument> | undefined;
  onFinding: (ids: readonly string[], point: PointMm) => void;
}) {
  const [profile, setProfile] = useSessionSetting<StencilProfile>(
      'checks.profile',
      defaultStencilProfile,
      (value) => {
        validateStencilProfile(value);
        return true;
      },
    ),
    [name, setName] = useSessionSetting(
      'checks.profileName',
      '',
      (value) => typeof value === 'string' && value.length <= 80,
    ),
    [profiles, setProfiles] = useState<Record<string, StencilProfile>>({});
  const [report, setReport] = useState<{
      owner: GeometryDocument;
      key: string;
      result: StencilReport;
      stale: boolean;
    } | null>(null),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState('');
  const controller = useRef<AbortController | null>(null),
    resultsSection = useRef<HTMLElement>(null),
    owner = layer?.geometry,
    key = JSON.stringify(profile);
  const displayed = report?.owner === owner ? report : null;
  const stale = !!displayed && (displayed.stale || displayed.key !== key);
  const result = displayed?.result;
  const blank = profile.blank;
  const blankIncomplete =
    blank && ![blank.min.x, blank.min.y, blank.max.x, blank.max.y].every(Number.isFinite);
  useEffect(() => setProfiles(readStencilProfiles()), []);
  // Keep prior rows in the dock so changing a limit does not shorten the scroll range.
  // biome-ignore lint/correctness/useExhaustiveDependencies: changing limits or immutable geometry must cancel captured work and expire results.
  useEffect(() => {
    controller.current?.abort();
    setReport((previous) =>
      previous && previous.owner === owner ? { ...previous, stale: true } : null,
    );
    setBusy(false);
    setStatus('');
    return () => controller.current?.abort();
  }, [key, owner]);
  const field = (
    label: string,
    value: number,
    change: (value: number) => void,
    defaultValue?: number,
  ) => (
    <StencilCheckField
      label={label}
      value={value}
      step={label.endsWith('(mm)') ? '0.01' : 'any'}
      onChange={change}
      defaultValue={defaultValue}
    />
  );
  return (
    <section
      className={`${styles.panel} ${styles.editor}`}
      aria-label="Stencil manufacturability checks"
    >
      <div className={styles.editorBody}>
        <p>Automatic limits use laser-cut foil thickness and a Type 4 paste opening floor.</p>
        <label>
          Saved profile
          <select
            aria-label="Saved stencil profile"
            value={Object.hasOwn(profiles, name) ? name : ''}
            onChange={(e) => {
              const selected = profiles[e.target.value];
              if (selected) {
                setProfile(selected);
                setName(e.target.value);
              }
            }}
          >
            <option value="">Choose profile</option>
            {Object.keys(profiles).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Profile name
          <input
            aria-label="Stencil profile name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button
          type="button"
          onClick={() => {
            try {
              setProfiles(saveStencilProfile(name, profile));
              setStatus('Profile saved locally.');
            } catch (e) {
              setStatus(e instanceof Error ? e.message : String(e));
            }
          }}
        >
          Save stencil profile
        </button>
        <StencilReleasePanel
          layer={layer}
          settings={{
            thicknessMm: profile.thicknessMm ?? defaultStencilProfile.thicknessMm,
            minimumAreaRatio: profile.minimumAreaRatio ?? defaultStencilProfile.minimumAreaRatio,
          }}
          onThickness={(millimetres) =>
            setProfile((current) => editStencilThickness(current, millimetres))
          }
          onAreaRatio={(minimumAreaRatio) =>
            setProfile((current) => ({ ...current, minimumAreaRatio }))
          }
          onFinding={onFinding}
        />
        <StencilLengthField
          label="Minimum web (mm)"
          limit="minimumWebMm"
          profile={profile}
          onChange={setProfile}
        />
        <StencilLengthField
          label="Minimum opening (mm)"
          limit="minimumOpeningMm"
          profile={profile}
          onChange={setProfile}
        />
        {field(
          'Minimum opening area (mm²)',
          profile.minimumAreaMm2,
          (minimumAreaMm2) => setProfile({ ...profile, minimumAreaMm2 }),
          defaultStencilProfile.minimumAreaMm2,
        )}
        {field(
          'Minimum corner angle (°)',
          profile.minimumCornerDegrees,
          (minimumCornerDegrees) => setProfile({ ...profile, minimumCornerDegrees }),
          defaultStencilProfile.minimumCornerDegrees,
        )}
        {field(
          'Minimum blank-edge clearance (mm)',
          profile.minimumEdgeMm,
          (minimumEdgeMm) => setProfile({ ...profile, minimumEdgeMm }),
          defaultStencilProfile.minimumEdgeMm,
        )}
        <p>
          Zero skips the area and corner limits and requires no extra margin inside a defined blank.
        </p>
        <label className={resultStyles.toggle}>
          <input
            type="checkbox"
            checked={!!profile.blank}
            onChange={(e) =>
              setProfile({
                ...profile,
                // A paste layer cannot establish the size or origin of the physical foil blank.
                blank: e.target.checked
                  ? { min: { x: Number.NaN, y: Number.NaN }, max: { x: Number.NaN, y: Number.NaN } }
                  : null,
              })
            }
          />
          Define rectangular blank
        </label>
        {blank && (
          <>
            <p>Enter the blank bounds in artwork coordinates.</p>
            {field('Blank minimum X (mm)', blank.min.x, (x) =>
              setProfile({
                ...profile,
                blank: { min: { ...blank.min, x }, max: blank.max },
              }),
            )}
            {field('Blank minimum Y (mm)', blank.min.y, (y) =>
              setProfile({
                ...profile,
                blank: { min: { ...blank.min, y }, max: blank.max },
              }),
            )}
            {field('Blank maximum X (mm)', blank.max.x, (x) =>
              setProfile({
                ...profile,
                blank: { min: blank.min, max: { ...blank.max, x } },
              }),
            )}
            {field('Blank maximum Y (mm)', blank.max.y, (y) =>
              setProfile({
                ...profile,
                blank: { min: blank.min, max: { ...blank.max, y } },
              }),
            )}
          </>
        )}
        {result && (
          <section aria-label="Stencil check results" tabIndex={-1} ref={resultsSection}>
            <fieldset className={resultStyles.reportBody} disabled={stale}>
              <p>{result.note}</p>
              {result.findings.length === 0 ? (
                <p>
                  {result.complete
                    ? 'No findings in the completed checks.'
                    : 'No findings before the checks stopped; result incomplete.'}
                </p>
              ) : (
                <table className={resultStyles.results} aria-label="Stencil findings">
                  <thead>
                    <tr>
                      <th>Finding</th>
                      <th>Value / limit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.findings.map((f) => (
                      <tr key={`${f.kind}-${f.ids.join(',')}-${f.point.x}-${f.point.y}`}>
                        <td>
                          <button type="button" onClick={() => onFinding(f.ids, f.point)}>
                            {f.severity === 'uncertain' ? 'Uncertain: ' : ''}
                            {f.message}
                          </button>
                        </td>
                        <td>
                          {formatStencilMeasurement(f.value)} / {formatStencilMeasurement(f.limit)}
                          {f.uncertainty > 0 && ` ±${formatStencilMeasurement(f.uncertainty)}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </fieldset>
          </section>
        )}
      </div>
      {/* Keep run and cancellation reachable while reviewing long settings or findings. */}
      <footer className={styles.editorFooter}>
        <div className={styles.actions}>
          <button
            type="button"
            disabled={!owner || busy || !!blankIncomplete}
            onClick={() => {
              if (!owner) return;
              controller.current?.abort();
              const task = new AbortController();
              controller.current = task;
              setBusy(true);
              setReport((previous) => previous && { ...previous, stale: true });
              setStatus('Checking stencil…');
              void replacementInWorker(
                { kind: 'stencilCheck', geometry: owner, profile },
                task.signal,
              )
                .then((result) => {
                  if (!task.signal.aborted && controller.current === task) {
                    setReport({ owner, key, result, stale: false });
                    setStatus(
                      result.complete
                        ? `Checked ${result.checkedItems} openings; ${result.findings.length} findings.`
                        : 'Checks incomplete; do not treat as a pass.',
                    );
                  }
                })
                .catch((e) => {
                  if (!task.signal.aborted) setStatus(e instanceof Error ? e.message : String(e));
                })
                .finally(() => {
                  if (controller.current === task) setBusy(false);
                });
            }}
          >
            Run stencil checks
          </button>
          <button
            type="button"
            disabled={!busy}
            className={busy ? undefined : resultStyles.hiddenAction}
            hidden={!busy && !!result}
            onClick={() => {
              controller.current?.abort();
              setBusy(false);
              setStatus('Cancelled.');
            }}
          >
            Cancel checks
          </button>
          {!busy && result && (
            <button type="button" onClick={() => resultsSection.current?.focus()}>
              View results
            </button>
          )}
        </div>
        <p role="status" className={resultStyles.checkStatus}>
          {blankIncomplete
            ? 'Enter all four blank bounds to run checks.'
            : stale
              ? `Previous check results. ${status || 'Run again.'}`
              : status}
        </p>
      </footer>
    </section>
  );
}
