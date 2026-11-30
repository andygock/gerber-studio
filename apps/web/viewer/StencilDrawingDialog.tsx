import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Tooltip } from '../ui/Tooltip';
import styles from './StencilDrawingDialog.module.css';

const centred = { x: 0, y: 0 };

// Keep the whole dialog reachable after pointer/keyboard movement or a viewport resize.
export function StencilDrawingDialog({
  title,
  onClose,
  children,
  footer,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [position, setPosition] = useState(centred);
  const titleId = useId();
  const keepInViewport = useCallback(({ x, y }: typeof centred) => {
    const element = dialog.current;
    if (!element) return centred;
    const edgeX = Math.max(0, (document.documentElement.clientWidth - element.offsetWidth) / 2 - 4);
    const edgeY = Math.max(
      0,
      (document.documentElement.clientHeight - element.offsetHeight) / 2 - 4,
    );
    return {
      x: Math.max(-edgeX, Math.min(edgeX, x)),
      y: Math.max(-edgeY, Math.min(edgeY, y)),
    };
  }, []);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const opener = document.activeElement;
    element.showModal();
    closeButton.current?.focus();
    return () => {
      element.close();
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);
  useEffect(() => {
    const resize = () => setPosition(keepInViewport);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [keepInViewport]);
  return createPortal(
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={titleId}
      style={{ '--move-x': `${position.x}px`, '--move-y': `${position.y}px` } as CSSProperties}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <header
        className={styles.header}
        onPointerDown={(event) => {
          if (event.button !== 0 || closeButton.current?.contains(event.target as Node)) return;
          drag.current = {
            id: event.pointerId,
            x: event.clientX - position.x,
            y: event.clientY - position.y,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (start?.id === event.pointerId)
            setPosition(keepInViewport({ x: event.clientX - start.x, y: event.clientY - start.y }));
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      >
        <h2 id={titleId}>{title}</h2>
        <Tooltip
          asChild
          description="Drag the title bar or use arrow keys here. Select to centre the window."
        >
          <button
            type="button"
            aria-label="Centre editor. Use arrow keys to move it."
            onClick={() => setPosition(centred)}
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 32 : 8;
              const offsets = {
                ArrowLeft: [-step, 0],
                ArrowRight: [step, 0],
                ArrowUp: [0, -step],
                ArrowDown: [0, step],
              } as const;
              const offset = offsets[event.key as keyof typeof offsets];
              if (!offset) return;
              event.preventDefault();
              setPosition(({ x, y }) => keepInViewport({ x: x + offset[0], y: y + offset[1] }));
            }}
          >
            Centre
          </button>
        </Tooltip>
        <button ref={closeButton} type="button" onClick={onClose}>
          Close editor
        </button>
      </header>
      <div className={styles.body}>{children}</div>
      <footer className={styles.footer}>{footer}</footer>
    </dialog>,
    document.body,
  );
}
