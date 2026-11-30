'use client';

import { useId, useRef } from 'react';
import toolsStyles from '../viewer/ToolsPanel.module.css';
import styles from './CentroidPanel.module.css';
import { centroidFileExtensions, centroidHeaderAliases } from './import';
import { centroidSideHeaders } from './model';

export function CentroidImportPanel({ onImport }: { onImport: (() => void) | undefined }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const help = useRef<HTMLButtonElement>(null);
  const title = useId();
  const closeHelp = () => {
    dialog.current?.close();
    help.current?.focus();
  };

  return (
    <section className={toolsStyles.panel} aria-label="Pick and place import">
      <p className={styles.emptyMessage}>
        <strong>No pick and place file loaded.</strong>
      </p>
      <p className={styles.emptyMessage}>
        Drop a placement file onto the canvas or use <strong>Import pick and place…</strong> in the
        File menu.
      </p>
      <div className={toolsStyles.actions}>
        <button type="button" onClick={onImport} disabled={!onImport}>
          Import pick and place…
        </button>
        <button
          type="button"
          ref={help}
          className={styles.helpLink}
          aria-haspopup="dialog"
          onClick={() => dialog.current?.showModal()}
        >
          Supported formats and headers
        </button>
      </div>
      {/* A native modal keeps keyboard navigation within help while it is open. */}
      <dialog
        ref={dialog}
        className={styles.helpDialog}
        aria-labelledby={title}
        onCancel={(event) => {
          event.preventDefault();
          closeHelp();
        }}
      >
        <header className={styles.helpHeader}>
          <h2 id={title}>Pick and place file formats and headers</h2>
          <button type="button" onClick={closeHelp}>
            Close
          </button>
        </header>
        <div className={styles.helpBody}>
          <p>{centroidFileExtensions.replaceAll(',', ', ')}</p>
          <p>
            XLSX imports the first worksheet. Text files accept comma, tab, semicolon or whitespace
            separators and double-quoted fields.
          </p>
          <p>
            X and Y accept millimetres, inches, mils or microns. Label the units in the headings,
            for example X (mil) and Y (mil). Unlabelled coordinates start as millimetres. Rotation
            uses degrees. Headers can appear in any column order and within the first 100 non-empty
            rows. The importer ignores case, spacing and punctuation in header names.
          </p>
          <dl className={styles.helpHeaders}>
            <dt>Designator (required)</dt>
            <dd>{centroidHeaderAliases.reference.join(', ')}</dd>
            <dt>X (required)</dt>
            <dd>{centroidHeaderAliases.x.join(', ')}</dd>
            <dt>Y (required)</dt>
            <dd>{centroidHeaderAliases.y.join(', ')}</dd>
            <dt>Rotation (optional)</dt>
            <dd>{centroidHeaderAliases.angle.join(', ')}</dd>
            <dt>Board side (optional)</dt>
            <dd>{centroidSideHeaders.join(', ')}</dd>
          </dl>
          <p>
            Headerless tables can use designator, X, Y, optional rotation and side. The KiCad order
            (Ref, Value, Package, PosX, PosY, Rot, Side) also works.
          </p>
          <h3>Example CSV</h3>
          <pre>{'Designator,X,Y,Rotation,Side\nR1,12.5,8.2,90,Top'}</pre>
        </div>
      </dialog>
    </section>
  );
}
