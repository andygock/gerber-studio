'use client';
import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer, PointMm } from '@gerber-studio/shared';
import { useEffect, useRef, useState } from 'react';
import { replacementInWorker } from '../artwork/replacement-worker';
import type { StencilReleaseReport, StencilReleaseSettings } from '../artwork/stencil-release';
import { PanelSection } from './PanelGroup';
import styles from './StencilChecksPanel.module.css';

// Release results are read-only, cancellable and owned by the exact geometry/thickness/limit snapshot.
export function StencilReleasePanel({
  layer,
  settings,
  onSettings,
  onFinding,
}: {
  layer: BoardLayer<GeometryDocument> | undefined;
  settings: StencilReleaseSettings;
  onSettings: (settings: StencilReleaseSettings) => void;
  onFinding: (ids: readonly string[], point: PointMm) => void;
}) {
  const [report, setReport] = useState<{
      owner: GeometryDocument;
      key: string;
      result: StencilReleaseReport;
    } | null>(null),
    [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false),
    [failuresOnly, setFailuresOnly] = useState(false);
  const controller = useRef<AbortController | null>(null),
    owner = layer?.geometry,
    key = JSON.stringify(settings);
  const valid = report && report.owner === owner && report.key === key ? report.result : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: owner/settings changes invalidate captured pending work and visible analysis.
  useEffect(() => {
    controller.current?.abort();
    setReport(null);
    setBusy(false);
    setStatus('');
    return () => controller.current?.abort();
  }, [owner, key]);
  const shown = valid?.rows.filter((row) => !failuresOnly || row.status !== 'within limit') ?? [];
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(shown.length / 100));
  const currentPage = Math.min(page, pageCount - 1);
  return (
    <PanelSection title="Release analysis" defaultOpen>
      <label>
        Foil thickness (mm)
        <input
          aria-label="Foil thickness (mm)"
          type="number"
          step="any"
          value={Number.isFinite(settings.thicknessMm) ? settings.thicknessMm : ''}
          onChange={(e) =>
            onSettings({
              ...settings,
              thicknessMm: e.target.value === '' ? Number.NaN : Number(e.target.value),
            })
          }
        />
      </label>
      <label>
        Minimum area ratio
        <input
          aria-label="Minimum area ratio"
          type="number"
          step="any"
          value={Number.isFinite(settings.minimumAreaRatio) ? settings.minimumAreaRatio : ''}
          onChange={(e) =>
            onSettings({
              ...settings,
              minimumAreaRatio: e.target.value === '' ? Number.NaN : Number(e.target.value),
            })
          }
        />
      </label>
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
          setReport(null);
          setStatus('Analysing release…');
          void replacementInWorker(
            { kind: 'stencilRelease', geometry: owner, settings },
            task.signal,
          )
            .then((result) => {
              if (!task.signal.aborted && controller.current === task) {
                setReport({ owner, key, result });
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
      {busy && (
        <button
          type="button"
          onClick={() => {
            controller.current?.abort();
            setBusy(false);
            setStatus('Cancelled.');
          }}
        >
          Cancel release analysis
        </button>
      )}
      {valid && (
        <>
          <p>
            Nominal volume {valid.totalVolumeMm3.toFixed(6)} mm³; minimum nominal area ratio{' '}
            {valid.minimumAreaRatio?.toFixed(4)}.
          </p>
          <p>{valid.note}</p>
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
                    {row.areaRatio.toFixed(4)}
                    {row.ratioRange && (
                      <small>
                        {' '}
                        ({row.ratioRange[0].toFixed(6)}–{row.ratioRange[1].toFixed(6)})
                      </small>
                    )}
                  </td>
                  <td>
                    {row.areaMm2.toFixed(4)} mm² / {row.perimeterMm.toFixed(4)} mm /{' '}
                    {row.volumeMm3.toFixed(6)} mm³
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
        </>
      )}
      <p role="status">{status}</p>
    </PanelSection>
  );
}
