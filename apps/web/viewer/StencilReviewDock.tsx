import { createContext, type ReactNode, useCallback, useContext, useState } from 'react';
import styles from './StencilReportPanel.module.css';

// The canvas and report share layout, while each report retains its own filters and immutable snapshot.
const ReviewContext = createContext<{
  host: HTMLDivElement | null;
  active: string | null;
  activate: (id: string | null) => void;
  release: (id: string) => void;
  bind: (host: HTMLDivElement | null) => void;
} | null>(null);
export const useStencilReviewDock = () => useContext(ReviewContext);
export function StencilReviewProvider({ children }: { children?: ReactNode }) {
  const [host, bind] = useState<HTMLDivElement | null>(null);
  const [active, activate] = useState<string | null>(null);
  const release = useCallback(
    (id: string) => activate((current) => (current === id ? null : current)),
    [],
  );
  return (
    <ReviewContext.Provider value={{ host, bind, active, activate, release }}>
      {children}
    </ReviewContext.Provider>
  );
}
export function StencilReviewHost() {
  const dock = useStencilReviewDock();
  const [height, setHeight] = useState(240);
  return (
    <section
      className={styles.dock}
      hidden={!dock?.active}
      style={{ height }}
      aria-label="Stencil review dock"
    >
      <label className={styles.resize}>
        Review height{' '}
        <input
          aria-label="Resize stencil review"
          type="range"
          min="160"
          max="360"
          step="10"
          value={height}
          onChange={(e) => setHeight(Number(e.target.value))}
        />
      </label>
      <div ref={dock?.bind} className={styles.host} />
    </section>
  );
}
