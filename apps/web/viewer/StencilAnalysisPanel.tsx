import { useState } from 'react';
import type { StencilAnalysis } from '../artwork/stencil-analysis';
import type { StencilFinding } from '../artwork/stencil-checks';
import { formatStencilMeasurement } from '../artwork/stencil-report-format';
import { Tooltip } from '../ui/Tooltip';
import styles from './StencilAnalysisPanel.module.css';
import { StencilFindingRow } from './StencilFindingRow';
import reportStyles from './StencilReportPanel.module.css';

// Reports describe one immutable preview/profile snapshot; the parent invalidates them with that preview.
export function StencilAnalysisPanel({
  analysis,
  onTarget,
  onFindings,
}: {
  analysis: StencilAnalysis;
  onTarget?: (target: string) => void;
  onFindings?: ((findings: readonly StencilFinding[]) => void) | undefined;
}) {
  const [page, setPage] = useState(0);
  const p = Math.min(page, Math.max(0, Math.ceil(analysis.rows.length / 100) - 1));
  const findings = analysis.afterChecks.findings;
  return (
    <section>
      <h4>
        Analysis ·{' '}
        {analysis.complete ? 'complete bounded checks' : 'incomplete / unavailable checks'}
      </h4>
      <p>
        Snapshot {analysis.revision}; profile {analysis.profile.name} r{analysis.profile.revision} ·
        foil {formatStencilMeasurement(analysis.profile.limits.thicknessMm ?? 0.1)} mm.
      </p>
      <p>
        Layer findings {analysis.beforeChecks.findings.length} →{' '}
        {analysis.afterChecks.findings.length}. Minimum inter-opening gap{' '}
        {formatStencilMeasurement(analysis.gaps.minimumGapMm)} mm.
      </p>
      <div className={styles.scroll}>
        <table>
          <thead>
            <tr>
              <th>Target</th>
              <th>Area mm²</th>
              <th>Perimeter mm</th>
              <th>Volume mm³</th>
              <th>Aggregate A/(P×t)</th>
              <th>Min opening ratio</th>
              <th>Aspect</th>
              <th>Release status</th>
              <th>Coverage original / copper</th>
            </tr>
          </thead>
          <tbody>
            {analysis.rows.slice(p * 100, p * 100 + 100).map((row) => (
              <tr key={row.target}>
                <td>
                  <button type="button" onClick={() => onTarget?.(row.target)}>
                    Fit target {row.target}
                  </button>
                </td>
                <td>
                  {formatStencilMeasurement(row.before.areaMm2)} →{' '}
                  {formatStencilMeasurement(row.after.areaMm2)}
                </td>
                <td>
                  {formatStencilMeasurement(row.before.perimeterMm)} →{' '}
                  {formatStencilMeasurement(row.after.perimeterMm)}
                </td>
                <td>
                  {formatStencilMeasurement(row.before.volumeMm3)} →{' '}
                  {formatStencilMeasurement(row.after.volumeMm3)}
                </td>
                <td>
                  {formatStencilMeasurement(row.before.aggregateAreaRatio)} →{' '}
                  {formatStencilMeasurement(row.after.aggregateAreaRatio)}
                </td>
                <td>{formatStencilMeasurement(row.after.release?.minimumAreaRatio)}</td>
                <Tooltip asChild description={row.after.aspectDefinition}>
                  <td>{formatStencilMeasurement(row.after.aspectRatio)}</td>
                </Tooltip>
                <td>
                  {row.before.status} → {row.after.status}
                </td>
                <td>
                  {formatStencilMeasurement(row.originalCoveragePercent)}% /{' '}
                  {row.copperCoveragePercent === null
                    ? 'unavailable'
                    : `${formatStencilMeasurement(row.copperCoveragePercent)}%`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" disabled={!p} onClick={() => setPage(p - 1)}>
        Previous analysis rows
      </button>
      <span> Page {p + 1} </span>
      <button
        type="button"
        disabled={(p + 1) * 100 >= analysis.rows.length}
        onClick={() => setPage(p + 1)}
      >
        Next analysis rows
      </button>
      {analysis.skipped.map((note) => (
        <p key={note}>Skipped / unavailable: {note}</p>
      ))}
      <p>{analysis.beforeChecks.note}</p>
      <p>{analysis.afterChecks.note}</p>
      <section>
        <div className={reportStyles.findingsHeading}>
          <h4>After-change manufacturing findings ({findings.length})</h4>
          {onFindings && findings.length > 0 && (
            <button type="button" onClick={() => onFindings(findings)}>
              Locate all
            </button>
          )}
        </div>
        {findings.slice(0, 100).map((finding) => (
          <StencilFindingRow
            key={`${finding.kind}-${finding.ids.join(',')}-${finding.point.x}-${finding.point.y}`}
            finding={finding}
            onLocate={onFindings}
          />
        ))}
      </section>
      <p>
        Area ratio includes owned hole walls. Aspect is the supported local minimum diameter/side
        divided by thickness; arbitrary shapes remain unavailable. Nominal volume does not predict
        transferred paste.
      </p>
    </section>
  );
}
