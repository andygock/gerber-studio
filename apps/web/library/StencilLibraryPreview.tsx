import { resolveExposures, selectionItems } from '@gerber-studio/geometry';
import { useEffect, useState } from 'react';
import { replacementInWorker } from '../artwork/replacement-worker';
import { isDirectionalShape } from '../artwork/stencil-directional';
import type { StencilTemplate } from '../artwork/stencil-templates';
import type { StencilOperand } from '../workers/replacement';
import styles from './LibraryPanel.module.css';
import { LibraryPreview } from './LibraryPreview';
import type { LibraryRevision } from './model';

// Older revisions saved only the result. Generate a labelled demonstration in the Worker
// rather than inferring a before shape from a potentially lossy replacement.
export function StencilLibraryPreview({
  revision,
  template,
}: {
  revision: LibraryRevision;
  template: StencilTemplate;
}) {
  const [sample, setSample] = useState<StencilOperand>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (revision.stencilBefore) return;
    const controller = new AbortController();
    const paired = template.edit.kind === 'shape' && isDirectionalShape(template.edit.shape);
    const input = resolveExposures(
      (paired ? [0, 12] : [0]).map((x) => ({
        polarity: 'dark',
        shape: { kind: 'rectangle', width: 6, height: 3, centre: { x, y: 0 } },
      })),
    );
    const ids = selectionItems(input).map(({ id }) => id);
    const [first, second] = ids;
    const pairing =
      first && second
        ? { pairs: [[first, second] as const], facing: template.facing ?? ('inward' as const) }
        : undefined;
    void replacementInWorker(
      {
        kind: 'stencilOperand',
        input,
        recipe: {
          version: 1,
          mode: 'resolved',
          targets: ids,
          flashesOnly: false,
          edit: template.edit,
          frame: template.frame,
          ...(pairing ? { pairing } : {}),
        },
      },
      controller.signal,
    ).then(
      (result) => {
        if (!controller.signal.aborted) setSample(result);
      },
      (cause) => {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : String(cause));
      },
    );
    return () => controller.abort();
  }, [revision, template]);
  const before = revision.stencilBefore ?? sample?.input;
  return (
    <>
      <p className={styles.dimensions} role="status">
        {revision.stencilBefore
          ? 'Saved aperture sample'
          : sample
            ? 'Demonstration on a 6 × 3 mm rectangle'
            : error
              ? `Saved result only. Sample unavailable. ${error}`
              : 'Preparing aperture sample…'}
      </p>
      <LibraryPreview
        before={before}
        geometry={sample?.output ?? revision.geometry}
        anchor={revision.anchor}
      />
    </>
  );
}
