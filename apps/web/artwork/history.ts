import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';

type Layer = BoardLayer<GeometryDocument>;
interface Change {
  readonly id: string;
  readonly before: Layer | null;
  readonly after: Layer | null;
  readonly index: number;
}
// A transaction may touch several layers; snapshots retain immutable geometry rather than copying it.
export interface ArtworkEdit {
  readonly label: string;
  readonly changes: readonly Change[];
  readonly beforeActive: string | null;
  readonly afterActive: string | null;
}
export interface ArtworkHistory {
  readonly past: readonly ArtworkEdit[];
  readonly future: readonly ArtworkEdit[];
}
export const emptyArtworkHistory: ArtworkHistory = { past: [], future: [] };
const historyLimit = 100;

// Record artwork identity changes only; presentation edits do not consume the bounded undo stack.
export function recordArtworkEdit(
  history: ArtworkHistory,
  label: string,
  before: readonly Layer[],
  after: readonly Layer[],
  beforeActive: string | null,
  afterActive: string | null,
): ArtworkHistory {
  const old = new Map(before.map((layer) => [layer.id, layer]));
  const next = new Map(after.map((layer) => [layer.id, layer]));
  const changes = [...new Set([...old.keys(), ...next.keys()])].flatMap((id): Change[] => {
    const a = old.get(id) ?? null,
      b = next.get(id) ?? null;
    // Operation settings can change without changing material; those edits still belong in undo/redo history.
    if (
      a &&
      b &&
      a.geometry === b.geometry &&
      a.artworkReplacements === b.artworkReplacements &&
      a.drawings === b.drawings
    )
      return [];
    return [{ id, before: a, after: b, index: after.findIndex((layer) => layer.id === id) }];
  });
  if (!changes.length) return history;
  return {
    past: [...history.past, { label, changes, beforeActive, afterActive }].slice(-historyLimit),
    // Fresh edits abandon the redo path because its snapshots no longer follow the current state.
    future: [],
  };
}

// Reject foreign geometry snapshots while retaining later layer presentation edits such as names/colours.
export function replayArtworkEdit(
  history: ArtworkHistory,
  layers: readonly Layer[],
  direction: 'undo' | 'redo',
): {
  history: ArtworkHistory;
  layers: readonly Layer[];
  active: string | null;
  label: string;
} | null {
  const entry = (direction === 'undo' ? history.past : history.future).at(-1);
  if (!entry) return null;
  const current = new Map(layers.map((layer) => [layer.id, layer]));
  // Validate every affected layer before applying any change so a failed replay cannot publish a partial move.
  for (const change of entry.changes) {
    const expected = direction === 'undo' ? change.after : change.before;
    const actual = current.get(change.id);
    if (expected ? actual?.geometry !== expected.geometry : !!actual)
      throw new Error('Artwork history no longer matches the current layers.');
  }
  let result = [...layers];
  const changes = entry.changes.map((change): Change => {
    const target = direction === 'undo' ? change.before : change.after;
    const actual = current.get(change.id);
    if (!target) {
      result = result.filter((layer) => layer.id !== change.id);
      // Keep later presentation edits when a created layer is removed then redone.
      return { ...change, after: actual ?? change.after };
    }
    if (!actual) result.splice(Math.max(0, change.index), 0, target);
    else
      result = result.map((layer) =>
        layer.id === change.id
          ? {
              ...layer,
              geometry: target.geometry,
              boundsMm: target.boundsMm,
              artworkEdited: target.artworkEdited ?? false,
              artworkReplacementBase: target.artworkReplacementBase ?? null,
              artworkReplacements: target.artworkReplacements ?? [],
              drawingBase: target.drawingBase ?? null,
              drawings: target.drawings ?? [],
              objectMetadata: target.objectMetadata ?? [],
            }
          : layer,
      );
    return change;
  });
  const updated = { ...entry, changes };
  return {
    layers: result,
    active: direction === 'undo' ? entry.beforeActive : entry.afterActive,
    label: entry.label,
    history:
      direction === 'undo'
        ? { past: history.past.slice(0, -1), future: [...history.future, updated] }
        : { past: [...history.past, updated], future: history.future.slice(0, -1) },
  };
}
