import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { PaneBoundary } from './PaneBoundary';
import styles from './StencilReportPanel.module.css';

const minimumReviewHeight = 160;
const defaultReviewHeight = 240;
const minimumCanvasHeight = 120;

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
  const section = useRef<HTMLElement>(null);
  const visible = !!dock?.active;
  const [height, setHeight] = useState(defaultReviewHeight);
  const [maximum, setMaximum] = useState(defaultReviewHeight);
  useEffect(() => {
    const workspace = section.current?.parentElement;
    if (!visible || !workspace) return;
    // The report can grow with the workspace while leaving a usable strip of canvas above it.
    const observer = new ResizeObserver(() => {
      setMaximum(Math.max(minimumReviewHeight, workspace.clientHeight - minimumCanvasHeight));
    });
    observer.observe(workspace);
    return () => observer.disconnect();
  }, [visible]);
  const size = Math.min(height, maximum);
  return (
    <section
      ref={section}
      className={styles.dock}
      hidden={!visible}
      style={{ height: size }}
      aria-label="Stencil review dock"
    >
      <PaneBoundary
        label="Resize stencil review"
        edge="top"
        size={size}
        range={{ minimum: minimumReviewHeight, maximum, reset: defaultReviewHeight }}
        onSize={setHeight}
      />
      <div ref={dock?.bind} className={styles.host} />
    </section>
  );
}
