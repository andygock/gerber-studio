import { type ReactNode, useEffect, useState } from 'react';
import styles from './StencilWorkspace.module.css';

// Remember secondary disclosure preferences without coupling them to project geometry or saved recipes.
export function StencilSection({
  title,
  storageKey,
  children,
}: {
  title: string;
  storageKey: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(localStorage.getItem(`stencil.section.${storageKey}`) === 'open');
    } catch {
      /* Storage is optional in private browsing. */
    }
  }, [storageKey]);
  return (
    <section className={styles.section}>
      <button
        type="button"
        className={styles.sectionHeader}
        aria-expanded={open}
        onClick={() => {
          const next = !open;
          setOpen(next);
          try {
            localStorage.setItem(`stencil.section.${storageKey}`, next ? 'open' : 'closed');
          } catch {
            /* Disclosure remains usable without persistence. */
          }
        }}
      >
        {title}
        <span aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      <div hidden={!open}>{children}</div>
    </section>
  );
}
