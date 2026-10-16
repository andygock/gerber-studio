import { useState } from 'react';
import type { StencilAnalysis } from '../artwork/stencil-analysis';
import styles from './StencilAnalysisPanel.module.css';

// Reports describe one immutable preview/profile snapshot; the parent invalidates them with that preview.
export function StencilAnalysisPanel({
  analysis,
  onTarget,
}: {
  analysis: StencilAnalysis;
  onTarget?: (target: string) => void;
}) {
  const [page, setPage] = useState(0);
  const p = Math.min(page, Math.max(0, Math.ceil(analysis.rows.length / 100) - 1));
  return (
    <details open>
      <summary>
        Analysis ·{' '}
        {analysis.complete ? 'complete bounded checks' : 'incomplete / unavailable checks'}
      </summary>
      <p>
        Snapshot {analysis.revision}; profile {analysis.profile.name} r{analysis.profile.revision} ·
        foil {analysis.profile.limits.thicknessMm ?? 0.1} mm.
      </p>
      <p>
        Layer findings {analysis.beforeChecks.findings.length} →{' '}
        {analysis.afterChecks.findings.length}. Minimum inter-opening gap{' '}
        {analysis.gaps.minimumGapMm?.toFixed(4) ?? 'unavailable'} mm.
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
                  {row.before.areaMm2.toFixed(4)} → {row.after.areaMm2.toFixed(4)}
                </td>
                <td>
                  {row.before.perimeterMm.toFixed(4)} → {row.after.perimeterMm.toFixed(4)}
                </td>
                <td>
                  {row.before.volumeMm3.toFixed(4)} → {row.after.volumeMm3.toFixed(4)}
                </td>
                <td>
                  {row.before.aggregateAreaRatio?.toFixed(4) ?? 'unavailable'} →{' '}
                  {row.after.aggregateAreaRatio?.toFixed(4) ?? 'unavailable'}
                </td>
                <td>{row.after.release?.minimumAreaRatio?.toFixed(4) ?? 'unavailable'}</td>
                <td title={row.after.aspectDefinition}>
                  {row.after.aspectRatio?.toFixed(4) ?? 'unavailable'}
                </td>
                <td>
                  {row.before.status} → {row.after.status}
                </td>
                <td>
                  {row.originalCoveragePercent.toFixed(3)}% /{' '}
                  {row.copperCoveragePercent === null
                    ? 'unavailable'
                    : `${row.copperCoveragePercent.toFixed(3)}%`}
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
      <details>
        <summary>
          After-change manufacturing findings ({analysis.afterChecks.findings.length})
        </summary>
        {analysis.afterChecks.findings.slice(0, 100).map((finding) => (
          <p key={`${finding.kind}-${finding.ids.join(',')}-${finding.point.x}-${finding.point.y}`}>
            {finding.severity}: {finding.message}; {finding.value.toFixed(4)} versus {finding.limit}
            ; uncertainty ±{finding.uncertainty.toFixed(6)}.
          </p>
        ))}
      </details>
      <p>
        Area ratio includes owned hole walls. Aspect is the supported local minimum diameter/side
        divided by thickness; arbitrary shapes remain unavailable. Nominal volume does not predict
        transferred paste.
      </p>
    </details>
  );
}
