'use client';
import { StencilModificationPanel } from './StencilModificationPanel';
import styles from './ToolsPanel.module.css';

// Layer identity scopes session drafts. Geometry changes still invalidate previews inside the inspector.
export function StencilPanel(props: Parameters<typeof StencilModificationPanel>[0]) {
  return (
    <section className={styles.stencilHost} aria-label="Stencil preparation">
      <StencilModificationPanel key={props.layer?.id ?? 'empty'} {...props} />
    </section>
  );
}
