import { useRef, useState } from 'react';
import styles from './InspectorPanel.module.css';
import { type PinnedMeasurement, pinnedSummary, pinnedText } from './pinned-measurements';

// Labels and copy feedback are presentation state; the viewer owns pinned geometry snapshots and invalidation.
export function PinnedMeasurements({
  pins,
  onRemove,
  onRename,
  onClear,
}: {
  pins: readonly PinnedMeasurement[];
  onRemove: (id: number) => void;
  onRename: (id: number, label: string) => void;
  onClear: () => void;
}) {
  const [copyStatus, setCopyStatus] = useState('');
  const [manualCopy, setManualCopy] = useState<string | null>(null);
  const textArea = useRef<HTMLTextAreaElement>(null);
  return (
    <section aria-label="Pinned measurements">
      <h3>Pinned measurements ({pins.length})</h3>
      {!!pins.length && (
        <>
          <button
            type="button"
            onClick={async () => {
              const text = pinnedText(pins);
              try {
                if (!navigator.clipboard) throw new Error('Clipboard unavailable');
                await navigator.clipboard.writeText(text);
                setCopyStatus('Copied');
                setManualCopy(null);
              } catch {
                setManualCopy(text);
                setCopyStatus('Select and copy the text below.');
                // Focus/select the fallback only after React has mounted its textarea.
                requestAnimationFrame(() => {
                  textArea.current?.focus();
                  textArea.current?.select();
                });
              }
            }}
          >
            Copy measurements
          </button>{' '}
          <button
            type="button"
            onClick={() => {
              onClear();
              setManualCopy(null);
              setCopyStatus('');
            }}
          >
            Clear pins
          </button>
          <output aria-live="polite">{copyStatus}</output>
          {manualCopy !== null && (
            <textarea
              className={styles.copyText}
              ref={textArea}
              aria-label="Measurements to copy"
              readOnly
              value={manualCopy}
            />
          )}
          <ol className={styles.pinList}>
            {pins.map((pin) => (
              <li key={pin.id}>
                <input
                  className={styles.pinLabel}
                  aria-label={`Label for measurement ${pin.id}`}
                  value={pin.label}
                  maxLength={60}
                  onChange={(event) => onRename(pin.id, event.target.value)}
                />
                <p>{pinnedSummary(pin)}</p>
                <button
                  type="button"
                  aria-label={`Remove measurement ${pin.id}`}
                  onClick={() => {
                    onRemove(pin.id);
                    setManualCopy(null);
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
