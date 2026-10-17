import { type ReactNode, useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import styles from './StencilReportPanel.module.css';
import { useStencilReviewDock } from './StencilReviewDock';

// Assignment review uses the same single-owner dock as findings; project state remains in its parent.
export function StencilDockPanel({ title, children }: { title: string; children: ReactNode }) {
  const dock = useStencilReviewDock();
  const id = useId();
  const [open, setOpen] = useState(false);
  const activate = dock?.activate,
    release = dock?.release;
  useEffect(() => {
    if (open) activate?.(id);
    return () => {
      if (open) release?.(id);
    };
  }, [open, id, activate, release]);
  const content = (
    <section className={`${styles.dialog} ${styles.docked}`} aria-label={title}>
      <header>
        <strong>{title}</strong>
        <button type="button" onClick={() => setOpen(false)}>
          Return assignments to inspector
        </button>
      </header>
      <div className={styles.body}>{children}</div>
    </section>
  );
  return (
    <>
      {dock && (
        <button type="button" onClick={() => setOpen(true)}>
          Dock batch assignments
        </button>
      )}
      {open && dock?.host && dock.active === id ? (
        createPortal(content, dock.host)
      ) : !open ? (
        children
      ) : (
        <button type="button" onClick={() => activate?.(id)}>
          Show batch assignments
        </button>
      )}
    </>
  );
}
