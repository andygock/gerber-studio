import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { StencilFinding } from '../artwork/stencil-checks';
import type { PortableStencilReport, PortableStencilRow } from '../artwork/stencil-report';
import { formatStencilMeasurement } from '../artwork/stencil-report-format';
import { exportStencilReportInWorker } from '../export/worker';
import { Tooltip } from '../ui/Tooltip';
import { StencilFindingRow } from './StencilFindingRow';
import styles from './StencilReportPanel.module.css';
import { useStencilReviewDock } from './StencilReviewDock';

// Geometry ownership lives in the parent preview. Unmount/settings invalidation aborts in-flight downloads.
export function StencilReportPanel({
  report,
  onTarget,
  onFindings,
  openRequest = 0,
  onDismiss,
}: {
  onDismiss?: (() => void) | undefined;
  openRequest?: number;
  report: PortableStencilReport;
  onTarget: (target: string) => void;
  onFindings?: ((findings: readonly StencilFinding[]) => void) | undefined;
}) {
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(''),
    [sort, setSort] = useState('target'),
    [descending, setDescending] = useState(false),
    [page, setPage] = useState(0),
    [project, setProject] = useState(''),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState('');
  const dismiss = () => {
    setOpen(false);
    onDismiss?.();
  };
  const titleId = useId();
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);
  // A tool tab may be hidden while its dock stays open. Modals must escape that hidden ancestor.
  useEffect(() => {
    setPortalHost(document.body);
  }, []);
  const dock = useStencilReviewDock();
  const [fullscreen, setFullscreen] = useState(false);
  const docked = !!dock && !fullscreen;
  const locate =
    onFindings &&
    ((findings: readonly StencilFinding[]) => {
      // A full report obscures the canvas. Close it to reveal the marked locations.
      if (!docked) dismiss();
      onFindings(findings);
    });
  // One report owns the bottom dock. Closing or invalidating it releases only its own slot.
  const activate = dock?.activate;
  const release = dock?.release;
  useEffect(() => {
    if (!openRequest) return;
    setOpen(true);
    if (docked) activate?.(titleId);
  }, [openRequest, docked, activate, titleId]);

  useEffect(() => {
    if (open && docked) activate?.(titleId);
    return () => {
      if (open && docked) release?.(titleId);
    };
  }, [open, docked, titleId, activate, release]);
  const dialog = useRef<HTMLDialogElement>(null),
    controller = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!portalHost) return;
    if (open && !docked) dialog.current?.showModal();
    else if (dialog.current?.open) dialog.current.close();
  }, [open, docked, portalHost]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: changing the immutable report invalidates its download.
  useEffect(() => () => controller.current?.abort(), [report]);
  const value = (r: PortableStencilRow): string | number =>
    sort === 'area'
      ? (r.metrics?.after.areaMm2 ?? -Infinity)
      : sort === 'ratio'
        ? (r.metrics?.after.aggregateAreaRatio ?? -Infinity)
        : sort === 'assignment'
          ? r.assignment
          : sort === 'component'
            ? r.component
            : r.target;
  const rows = report.rows
    .filter((r) =>
      `${r.target} ${r.component} ${r.family} ${r.assignment} ${r.rule} ${r.note} ${r.metrics?.after.status ?? 'unavailable'}`
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase()),
    )
    .sort((a, b) => {
      const x = value(a),
        y = value(b),
        cmp =
          typeof x === 'number' && typeof y === 'number'
            ? x - y
            : String(x).localeCompare(String(y), undefined, { numeric: true });
      return (descending ? -1 : 1) * cmp;
    });
  const p = Math.min(page, Math.max(0, Math.ceil(rows.length / 25) - 1));
  const download = async (format: 'csv' | 'pdf') => {
    const task = new AbortController();
    controller.current?.abort();
    controller.current = task;
    setBusy(true);
    setStatus('');
    try {
      const bytes = await exportStencilReportInWorker(
        { report: structuredClone(report), project, format },
        task.signal,
      );
      if (task.signal.aborted) return;
      const url = URL.createObjectURL(
          new Blob([Uint8Array.from(bytes)], {
            type: format === 'pdf' ? 'application/pdf' : 'text/csv;charset=utf-8',
          }),
        ),
        link = document.createElement('a');
      link.href = url;
      link.download = `stencil-report.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setStatus(
        `${format.toUpperCase()} report downloaded: all ${report.rows.length} snapshot rows, including exclusions and scope.`,
      );
    } catch (error) {
      if (!task.signal.aborted) setStatus(String(error));
    } finally {
      if (controller.current === task) setBusy(false);
    }
  };
  const content = (
    <>
      {' '}
      <header>
        <strong id={titleId}>
          Stencil report ·{' '}
          {report.complete ? 'bounded checks complete' : 'incomplete / unavailable scope'}
        </strong>
        {dock && (
          <button type="button" onClick={() => setFullscreen(!fullscreen)}>
            {fullscreen ? 'Dock report' : 'Full report'}
          </button>
        )}
        <button type="button" onClick={dismiss}>
          Close stencil report
        </button>
      </header>
      <div className={styles.body}>
        <p>
          {report.context.source} · {report.context.layerName}; snapshot {report.revision};{' '}
          {report.created}. Units mm/mm²/mm³. Target operand metrics differ from whole-layer Boolean
          material.
        </p>
        <p>
          Layer area {formatStencilMeasurement(report.beforeAreaMm2)} →{' '}
          {formatStencilMeasurement(report.afterAreaMm2)} mm²; minimum gap{' '}
          {formatStencilMeasurement(report.gap.minimumGapMm)} mm; target-centre distance{' '}
          {formatStencilMeasurement(report.minimumTargetCentreDistanceMm)} mm (component pin pitch
          unavailable).
        </p>
        <div className={styles.controls}>
          <label>
            Filter targets/assignments
            <input
              aria-label="Filter stencil report"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
            />
          </label>
          <label>
            Sort
            <select
              aria-label="Sort stencil report"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="target">Target</option>
              <option value="component">Component</option>
              <option value="assignment">Assignment status</option>
              <option value="area">After area</option>
              <option value="ratio">After area ratio</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={descending}
              onChange={(e) => setDescending(e.target.checked)}
            />
            Descending
          </label>
        </div>
        <div className={styles.table}>
          <table>
            <thead>
              <tr>
                <th>Target / assignment</th>
                <th>Rule / parameters / profile</th>
                <th>Area mm² / perimeter mm</th>
                <th>Nominal volume mm³ / area ratio</th>
                <th>Aspect / release</th>
                <th>Coverage %</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(p * 25, p * 25 + 25).map((r) => (
                <tr key={r.target}>
                  <td>
                    <button
                      type="button"
                      onClick={() => {
                        onTarget(r.target);
                      }}
                    >
                      Select/fit {r.target}
                    </button>
                    <p>
                      {r.component || 'component unavailable'} / {r.family || 'package unavailable'}
                    </p>
                    {r.assignment}; {r.accepted ? 'accepted' : 'excluded'}
                    <p>
                      {r.note}; overrides {r.overrides.join(', ') || 'none'}
                    </p>
                  </td>
                  <td>
                    {r.rule}
                    <details>
                      <summary>Parameters and thresholds</summary>
                      <pre>{r.parameters || 'unavailable'}</pre>
                      <pre>{r.profile ? JSON.stringify(r.profile, null, 2) : 'unavailable'}</pre>
                    </details>
                  </td>
                  <td>
                    {formatStencilMeasurement(r.metrics?.before.areaMm2)} →{' '}
                    {formatStencilMeasurement(r.metrics?.after.areaMm2)}
                    <p>
                      {formatStencilMeasurement(r.metrics?.before.perimeterMm)} →{' '}
                      {formatStencilMeasurement(r.metrics?.after.perimeterMm)}
                    </p>
                  </td>
                  <td>
                    {formatStencilMeasurement(r.metrics?.before.volumeMm3)} →{' '}
                    {formatStencilMeasurement(r.metrics?.after.volumeMm3)}
                    <p>
                      {formatStencilMeasurement(r.metrics?.before.aggregateAreaRatio)} →{' '}
                      {formatStencilMeasurement(r.metrics?.after.aggregateAreaRatio)}
                    </p>
                    minimum opening{' '}
                    {formatStencilMeasurement(r.metrics?.after.release?.minimumAreaRatio)}
                  </td>
                  <Tooltip asChild description={r.metrics?.after.aspectDefinition}>
                    <td>
                      {formatStencilMeasurement(r.metrics?.after.aspectRatio)}
                      <p>
                        {r.metrics?.before.status ?? 'unavailable'} →{' '}
                        {r.metrics?.after.status ?? 'unavailable'}
                      </p>
                      {r.metrics?.after.note}
                    </td>
                  </Tooltip>
                  <td>
                    Original {formatStencilMeasurement(r.metrics?.originalCoveragePercent)}
                    <p>Copper {formatStencilMeasurement(r.metrics?.copperCoveragePercent)}</p>
                    {r.metrics?.copperLabel ?? 'reference unavailable'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" disabled={!p} onClick={() => setPage(p - 1)}>
          Previous report page
        </button>
        <span>
          {' '}
          {rows.length} filtered rows · page {p + 1}{' '}
        </span>
        <button type="button" disabled={(p + 1) * 25 >= rows.length} onClick={() => setPage(p + 1)}>
          Next report page
        </button>
        <section>
          <div className={styles.findingsHeading}>
            <h4>Manufacturing findings</h4>
            {locate && report.checks.some((check) => check.after.findings.length > 0) && (
              <button
                type="button"
                onClick={() => locate(report.checks.flatMap((check) => check.after.findings))}
              >
                Locate all
              </button>
            )}
          </div>
          {report.checks.map((c) => (
            <section key={JSON.stringify(c.profile)}>
              <details>
                <summary>
                  Raw profile thresholds · {c.profile.name} r{c.profile.revision}
                </summary>
                <pre>{JSON.stringify(c.profile.limits, null, 2)}</pre>
              </details>
              <p>
                Before {c.before.findings.length} findings, complete {String(c.before.complete)};{' '}
                after {c.after.findings.length}, complete {String(c.after.complete)}. {c.after.note}
              </p>
              {c.after.findings.map((f) => (
                <StencilFindingRow
                  key={`${f.kind}-${f.ids.join(',')}-${f.point.x}-${f.point.y}`}
                  finding={f}
                  onLocate={locate}
                />
              ))}
            </section>
          ))}
        </section>
        {report.skipped.map((n) => (
          <p key={n}>Skipped / limit: {n}</p>
        ))}
        <p>Step-region notes: {report.manufacturing?.stepRegions || 'none'}</p>
        <p>Wall-taper notes: {report.manufacturing?.wallTaper || 'none'}</p>
        <p>
          Uniform thickness only. Nominal volume does not predict transfer. No process
          certification.
        </p>
      </div>
      <footer>
        <label>
          Label
          <input
            aria-label="Stencil report project label"
            value={project}
            maxLength={500}
            disabled={busy}
            onChange={(e) => setProject(e.target.value)}
          />
        </label>
        <button
          type="button"
          disabled={busy}
          aria-label="Download stencil CSV report"
          onClick={() => void download('csv')}
        >
          CSV
        </button>
        <button
          type="button"
          disabled={busy}
          aria-label="Download stencil PDF report"
          onClick={() => void download('pdf')}
        >
          PDF
        </button>
        {busy && (
          <button
            type="button"
            onClick={() => {
              controller.current?.abort();
              setBusy(false);
            }}
          >
            Cancel report download
          </button>
        )}
        <span role="status">{status}</span>
        <span>Downloads contain all snapshot rows, irrespective of the table filter.</span>
      </footer>
    </>
  );
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          if (docked) activate?.(titleId);
        }}
      >
        Open detailed stencil report
      </button>
      {open &&
        docked &&
        dock?.host &&
        dock.active === titleId &&
        createPortal(
          <section className={`${styles.dialog} ${styles.docked}`} aria-labelledby={titleId}>
            {content}
          </section>,
          dock.host,
        )}
      {portalHost &&
        createPortal(
          <dialog
            ref={dialog}
            className={styles.dialog}
            onCancel={dismiss}
            onClose={() => {
              if (!docked) dismiss();
            }}
            aria-labelledby={titleId}
          >
            {!docked && content}
          </dialog>,
          portalHost,
        )}
    </>
  );
}
