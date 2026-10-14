'use client';
import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer, PointMm } from '@gerber-studio/shared';
import { useEffect, useRef, useState } from 'react';
import { replacementInWorker } from '../artwork/replacement-worker';
import {
  defaultStencilProfile,
  type StencilProfile,
  type StencilReport,
} from '../artwork/stencil-checks';
import { readStencilProfiles, saveStencilProfile } from '../artwork/stencil-profiles';
import resultStyles from './StencilChecksPanel.module.css';
import { StencilReleasePanel } from './StencilReleasePanel';
import styles from './ToolsPanel.module.css';

// Reports belong to exact geometry and scalar limits; hidden tabs retain settings but never stale findings.
export function StencilChecksPanel({
  layer,
  onFinding,
}: {
  layer: BoardLayer<GeometryDocument> | undefined;
  onFinding: (ids: readonly string[], point: PointMm) => void;
}) {
  const [profile, setProfile] = useState<StencilProfile>(defaultStencilProfile),
    [name, setName] = useState(''),
    [profiles, setProfiles] = useState<Record<string, StencilProfile>>({});
  const [report, setReport] = useState<{
      owner: GeometryDocument;
      key: string;
      result: StencilReport;
    } | null>(null),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState('');
  const controller = useRef<AbortController | null>(null),
    owner = layer?.geometry,
    key = JSON.stringify(profile);
  const valid = report && report.owner === owner && report.key === key ? report.result : null;
  const blank = profile.blank;
  useEffect(() => setProfiles(readStencilProfiles()), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: changing limits or immutable geometry must cancel captured work and clear results.
  useEffect(() => {
    controller.current?.abort();
    setReport(null);
    setBusy(false);
    setStatus('');
    return () => controller.current?.abort();
  }, [key, owner]);
  const field = (label: string, value: number, change: (value: number) => void) => (
    <label>
      {label}
      <input
        aria-label={label}
        type="number"
        step="any"
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => change(e.target.value === '' ? Number.NaN : Number(e.target.value))}
      />
    </label>
  );
  return (
    <section className={styles.panel} aria-label="Stencil manufacturability checks">
      <p>Limits are starting values; enter your manufacturer's process limits.</p>
      <label>
        Saved profile
        <select
          aria-label="Saved stencil profile"
          value={Object.hasOwn(profiles, name) ? name : ''}
          onChange={(e) => {
            const selected = profiles[e.target.value];
            if (selected) {
              setProfile({ ...defaultStencilProfile, ...selected });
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
          thicknessMm: profile.thicknessMm ?? 0.1,
          minimumAreaRatio: profile.minimumAreaRatio ?? 0.66,
        }}
        onSettings={(settings) => setProfile({ ...profile, ...settings })}
        onFinding={onFinding}
      />
      {field('Minimum web (mm)', profile.minimumWebMm, (minimumWebMm) =>
        setProfile({ ...profile, minimumWebMm }),
      )}
      {field('Minimum opening (mm)', profile.minimumOpeningMm, (minimumOpeningMm) =>
        setProfile({ ...profile, minimumOpeningMm }),
      )}
      {field('Minimum opening area (mm²)', profile.minimumAreaMm2, (minimumAreaMm2) =>
        setProfile({ ...profile, minimumAreaMm2 }),
      )}
      {field('Minimum corner angle (°)', profile.minimumCornerDegrees, (minimumCornerDegrees) =>
        setProfile({ ...profile, minimumCornerDegrees }),
      )}
      {field('Minimum blank-edge clearance (mm)', profile.minimumEdgeMm, (minimumEdgeMm) =>
        setProfile({ ...profile, minimumEdgeMm }),
      )}
      <label className={resultStyles.toggle}>
        <input
          type="checkbox"
          checked={!!profile.blank}
          onChange={(e) =>
            setProfile({
              ...profile,
              blank: e.target.checked ? { min: { x: 0, y: 0 }, max: { x: 100, y: 100 } } : null,
            })
          }
        />
        Define rectangular blank
      </label>
      {blank && (
        <>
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
      <button
        type="button"
        disabled={!owner || busy}
        onClick={() => {
          if (!owner) return;
          controller.current?.abort();
          const task = new AbortController();
          controller.current = task;
          setBusy(true);
          setReport(null);
          setStatus('Checking stencil…');
          void replacementInWorker({ kind: 'stencilCheck', geometry: owner, profile }, task.signal)
            .then((result) => {
              if (!task.signal.aborted && controller.current === task) {
                setReport({ owner, key, result });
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
      {busy && (
        <button
          type="button"
          onClick={() => {
            controller.current?.abort();
            setBusy(false);
            setStatus('Cancelled.');
          }}
        >
          Cancel checks
        </button>
      )}
      {valid && (
        <>
          <p>{valid.note}</p>
          {valid.findings.length === 0 ? (
            <p>
              {valid.complete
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
                {valid.findings.map((f) => (
                  <tr key={`${f.kind}-${f.ids.join(',')}-${f.point.x}-${f.point.y}`}>
                    <td>
                      <button type="button" onClick={() => onFinding(f.ids, f.point)}>
                        {f.severity === 'uncertain' ? 'Uncertain: ' : ''}
                        {f.message}
                      </button>
                    </td>
                    <td>
                      {f.value.toFixed(4)} / {f.limit.toFixed(4)}
                      {f.uncertainty > 0 && ` ±${f.uncertainty.toFixed(6)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
      <p role="status">{status}</p>
    </section>
  );
}
