import { useId } from 'react';
import type { StencilFinding } from '../artwork/stencil-checks';
import { formatStencilMeasurement } from '../artwork/stencil-report-format';
import styles from './StencilReportPanel.module.css';

// Keep the diagnostic selectable and give its exact snapshot finding a separate keyboard action.
export function StencilFindingRow({
  finding,
  onLocate,
}: {
  finding: StencilFinding;
  onLocate?: ((findings: readonly StencilFinding[]) => void) | undefined;
}) {
  const description = useId();
  return (
    <p>
      <span id={description}>
        {finding.severity}: {finding.message}; resolved IDs {finding.ids.join(', ')};{' '}
        {formatStencilMeasurement(finding.value)} versus {formatStencilMeasurement(finding.limit)}.
        Uncertainty ±{formatStencilMeasurement(finding.uncertainty)}.
      </span>
      {onLocate && (
        <button
          type="button"
          className={styles.locate}
          aria-describedby={description}
          onClick={() => onLocate([finding])}
        >
          Locate
        </button>
      )}
    </p>
  );
}
