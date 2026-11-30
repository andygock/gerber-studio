'use client';
import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer, PointMm } from '@gerber-studio/shared';
import { useEffect, useRef, useState } from 'react';
import { replacementInWorker } from '../artwork/replacement-worker';
import { defaultStencilProfile } from '../artwork/stencil-checks';
import type { StencilReleaseReport, StencilReleaseSettings } from '../artwork/stencil-release';
import { formatStencilMeasurement } from '../artwork/stencil-report-format';
import { PanelSection } from './PanelGroup';
import { StencilCheckField, StencilFoilField } from './StencilCheckField';
import styles from './StencilChecksPanel.module.css';

// Release results are read-only, cancellable and owned by the exact geometry/thickness/limit snapshot.
export function StencilReleasePanel({
  layer,
  settings,
  onThickness,
  onAreaRatio,
  onFinding,
}: {
  layer: BoardLayer<GeometryDocument> | undefined;
  settings: StencilReleaseSettings;
  onThickness: (millimetres: number) => void;
  onAreaRatio: (ratio: number) => void;
  onFinding: (ids: readonly string[], point: PointMm) => void;
}) {
  const [report, setReport] = useState<{
      owner: GeometryDocument;
      key: string;
      result: StencilReleaseReport;
      stale: boolean;
    } | null>(null),
    [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false),
    [failuresOnly, setFailuresOnly] = useState(false);
  const controller = useRef<AbortController | null>(null),
    owner = layer?.geometry,
    key = JSON.stringify(settings);
  const displayed = report?.owner === owner ? report : null;
  const stale = !!displayed && (displayed.stale || displayed.key !== key);
  // Keep prior rows in the dock so an edit cannot shorten the scroll range or shift controls below.
  // biome-ignore lint/correctness/useExhaustiveDependencies: owner/settings changes cancel captured pending work and expire the result.
  useEffect(() => {
    controller.current?.abort();
    setReport((previous) =>
      previous && previous.owner === owner ? { ...previous, stale: true } : null,
    );
    setBusy(false);
    setStatus('');
    return () => controller.current?.abort();
  }, [owner, key]);
  const shown =
    displayed?.result.rows.filter((row) => !failuresOnly || row.status !== 'within limit') ?? [];
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(shown.length / 100));
  const currentPage = Math.min(page, pageCount - 1);
  return (
    <PanelSection title="Release analysis" defaultOpen sessionKey="checks.release.open">
      <StencilFoilField tool="checks" thicknessMm={settings.thicknessMm} onChange={onThickness} />
      <StencilCheckField
        label="Minimum area ratio"
        value={settings.minimumAreaRatio}
        defaultValue={defaultStencilProfile.minimumAreaRatio}
        onChange={onAreaRatio}
      />
      <p>Area ratio = opening area ÷ (total perimeter × thickness). Limits are user-defined.</p>
      <button
        type="button"
        disabled={!owner || busy}
        onClick={() => {
          if (!owner) return;
          controller.current?.abort();
          const task = new AbortController();
          controller.current = task;
          setBusy(true);
          setReport((previous) => previous && { ...previous, stale: true });
          setStatus('Analysing release…');
          void replacementInWorker(
            { kind: 'stencilRelease', geometry: owner, settings },
            task.signal,
          )
            .then((result) => {
              if (!task.signal.aborted && controller.current === task) {
                setReport({ owner, key, result, stale: false });
                setStatus(`${result.rows.length} openings analysed.`);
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
        Analyse release
      </button>
      <button
        type="button"
        disabled={!busy}
        className={busy ? undefined : styles.hiddenAction}
        onClick={() => {
          controller.current?.abort();
          setBusy(false);
          setStatus('Cancelled.');
        }}
      >
        Cancel release analysis
      </button>
      <p role="status" className={styles.checkStatus}>
        {stale ? `Previous release results. ${status || 'Run again.'}` : status}
      </p>
      {displayed && (
        <fieldset className={styles.reportBody} disabled={stale}>
          <p>
            Nominal volume {formatStencilMeasurement(displayed.result.totalVolumeMm3)} mm³; minimum
            nominal area ratio {formatStencilMeasurement(displayed.result.minimumAreaRatio)}.
          </p>
          <p>{displayed.result.note}</p>
          <label className={styles.toggle}>
            <input
              type="checkbox"
              checked={failuresOnly}
              onChange={(e) => setFailuresOnly(e.target.checked)}
            />
            Show below-limit and unverified openings only
          </label>
          <table className={styles.results} aria-label="Stencil release results">
            <thead>
              <tr>
                <th>Opening</th>
                <th>Area ratio</th>
                <th>Area / perimeter / volume</th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(currentPage * 100, (currentPage + 1) * 100).map((row) => (
                <tr key={row.id}>
                  <td>
                    <button type="button" onClick={() => onFinding([row.id], row.centre)}>
                      {row.id}: {row.status}
                    </button>
                  </td>
                  <td>
                    {formatStencilMeasurement(row.areaRatio)}
                    {row.ratioRange && (
                      <small>
                        {' '}
                        ({formatStencilMeasurement(row.ratioRange[0])}–
                        {formatStencilMeasurement(row.ratioRange[1])})
                      </small>
                    )}
                  </td>
                  <td>
                    {formatStencilMeasurement(row.areaMm2)} mm² /{' '}
                    {formatStencilMeasurement(row.perimeterMm)} mm /{' '}
                    {formatStencilMeasurement(row.volumeMm3)} mm³
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {pageCount > 1 && (
            <p>
              <button
                type="button"
                disabled={currentPage === 0}
                onClick={() => setPage(currentPage - 1)}
              >
                Previous openings
              </button>{' '}
              Page {currentPage + 1} / {pageCount}{' '}
              <button
                type="button"
                disabled={currentPage === pageCount - 1}
                onClick={() => setPage(currentPage + 1)}
              >
                Next openings
              </button>
            </p>
          )}
        </fieldset>
      )}
    </PanelSection>
  );
}
