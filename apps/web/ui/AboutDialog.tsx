'use client';

import { useEffect, useId, useRef } from 'react';
import styles from './AboutDialog.module.css';

export const gerberStudioSourceUrl = 'https://github.com/andygock/gerber-studio';

const updatedOnFormat = new Intl.DateTimeFormat('en-AU', { dateStyle: 'long', timeZone: 'UTC' });

export function AboutDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const title = useId();
  const updatedOn = process.env.NEXT_PUBLIC_STUDIO_UPDATED_ON;

  useEffect(() => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function close() {
    dialog.current?.close();
    if (opener.current?.isConnected) opener.current.focus();
    onClose();
  }

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <h2 id={title}>About Gerber Studio</h2>
      <p>
        Gerber Studio is a desktop browser workspace for inspecting and editing PCB artwork and
        preparing solder paste stencils. It processes artwork and project files locally in your
        browser.
      </p>
      <h3>Alpha release</h3>
      {updatedOn && (
        <p>
          Updated on <time dateTime={updatedOn}>{updatedOnFormat.format(new Date(updatedOn))}</time>
        </p>
      )}
      <p>
        This early release may contain bugs or produce incorrect results. Keep backups of your
        original files and independently verify exports before sending them for manufacture.
      </p>
      <p>
        Use this software at your own risk. It is provided “as is” without warranty under the MIT
        licence.
      </p>
      <a href={gerberStudioSourceUrl} target="_blank" rel="noopener noreferrer">
        View source on GitHub
      </a>
      <footer>
        <button type="button" onClick={close}>
          Close
        </button>
      </footer>
    </dialog>
  );
}
