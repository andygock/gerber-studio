import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardDocument } from '@gerber-studio/shared';
import { useEffect, useRef, useState } from 'react';
import { replacementInWorker } from '../artwork/replacement-worker';
import styles from './ToolsPanel.module.css';

export interface ComparisonOverlay {
  readonly a: GeometryDocument;
  readonly b: GeometryDocument;
  readonly onlyA: GeometryDocument;
  readonly onlyB: GeometryDocument;
}
// Explicit world-mm comparison never auto-registers layers, which could hide manufacturing offsets.
export function ComparisonPanel({
  board,
  onOverlay,
}: {
  board: BoardDocument<GeometryDocument>;
  onOverlay: (result: ComparisonOverlay | null) => void;
}) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Choose two layers. Red: only A. Cyan: only B.');
  const controller = useRef<AbortController | null>(null);
  const layers = board.layers.filter((layer) => layer.state === 'ready' && layer.geometry);
  const first = layers.find((layer) => layer.id === a)?.geometry;
  const second = layers.find((layer) => layer.id === b)?.geometry;
  // Operand identity invalidates pending results and painted overlays after imports, edits or history replay.
  // biome-ignore lint/correctness/useExhaustiveDependencies: immutable operand identities are the invalidation contract.
  useEffect(() => {
    controller.current?.abort();
    controller.current = null;
    setBusy(false);
    onOverlay(null);
    setStatus('Choose two layers. Red: only A. Cyan: only B.');
    return () => {
      controller.current?.abort();
    };
  }, [first, second, onOverlay]);
  const compare = async () => {
    if (!first || !second || a === b || busy) return;
    const owner = new AbortController();
    controller.current = owner;
    setBusy(true);
    onOverlay(null);
    try {
      const onlyA = await replacementInWorker(
        { kind: 'difference', a: first, b: second },
        owner.signal,
      );
      const onlyB = await replacementInWorker(
        { kind: 'difference', a: second, b: first },
        owner.signal,
      );
      if (owner.signal.aborted) return;
      onOverlay({ a: first, b: second, onlyA, onlyB });
      const uncertainty =
        (first.approximated ? first.toleranceMm : 0) +
        (second.approximated ? second.toleranceMm : 0) +
        Math.max(onlyA.toleranceMm, onlyB.toleranceMm);
      setStatus(
        `Only A: ${onlyA.areaMm2.toFixed(6)} mm²; only B: ${onlyB.areaMm2.toFixed(6)} mm². ${onlyA.contours.length || onlyB.contours.length ? 'Differences highlighted.' : 'No resolved differences.'} Boundary uncertainty ≤ ${uncertainty.toFixed(6)} mm.`,
      );
    } catch (error) {
      if (!owner.signal.aborted)
        setStatus(`Comparison failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      if (controller.current === owner) {
        controller.current = null;
        setBusy(false);
      }
    }
  };
  return (
    <section className={styles.panel} aria-label="Layer comparison">
      {(['A', 'B'] as const).map((name) => (
        <label key={name}>
          Layer {name}
          <select
            aria-label={`Comparison layer ${name}`}
            value={name === 'A' ? a : b}
            onChange={(event) => (name === 'A' ? setA : setB)(event.target.value)}
          >
            <option value="">Choose layer</option>
            {layers.map((layer) => (
              <option key={layer.id} value={layer.id}>
                {layer.displayName}
                {layer.visible ? '' : ' (hidden)'}
              </option>
            ))}
          </select>
        </label>
      ))}
      {(!first || !second || a === b) && <p>Choose two different ready layers to compare.</p>}
      <button
        type="button"
        disabled={busy || !first || !second || a === b}
        onClick={() => void compare()}
      >
        Compare layers
      </button>
      <button
        type="button"
        onClick={() => {
          controller.current?.abort();
          onOverlay(null);
          setStatus('Comparison cleared.');
        }}
      >
        Clear / Cancel
      </button>
      <p role="status">{busy ? 'Comparing…' : status}</p>
    </section>
  );
}
