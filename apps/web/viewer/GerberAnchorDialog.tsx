import type { PointMm } from '@gerber-studio/shared';
import { useEffect, useId, useRef, useState } from 'react';
import styles from '../project/ProjectDialog.module.css';

export function GerberAnchorDialog({
  initial,
  centroid,
  onSave,
  onClose,
  restoreFocus,
}: {
  initial: PointMm;
  centroid: PointMm;
  onSave: (point: PointMm) => boolean;
  onClose: () => void;
  restoreFocus: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const title = useId();
  const [x, setX] = useState(initial.x.toFixed(6));
  const [y, setY] = useState(initial.y.toFixed(6));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    firstField.current?.focus();
    firstField.current?.select();
    return () => element?.close();
  }, []);
  const close = () => {
    dialog.current?.close();
    restoreFocus();
    onClose();
  };
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (onSave({ x: Number(x), y: Number(y) })) close();
          else setFailed(true);
        }}
      >
        <h2 id={title}>Set Gerber reference point</h2>
        <p>Board coordinates in mm, Y up. The pad outline stays in place.</p>
        <label>
          X (mm)
          <input
            ref={firstField}
            type="number"
            required
            step="any"
            min={-999999.999999}
            max={999999.999999}
            value={x}
            onChange={(event) => setX(event.target.value)}
          />
        </label>
        <label>
          Y (mm)
          <input
            type="number"
            required
            step="any"
            min={-999999.999999}
            max={999999.999999}
            value={y}
            onChange={(event) => setY(event.target.value)}
          />
        </label>
        {failed && (
          <p role="alert">Could not save the reference. Check the selected pad and try again.</p>
        )}
        <footer>
          <button
            type="button"
            onClick={() => {
              setX(centroid.x.toFixed(6));
              setY(centroid.y.toFixed(6));
            }}
          >
            Fill with centroid
          </button>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button type="submit">Save reference</button>
        </footer>
      </form>
    </dialog>
  );
}
