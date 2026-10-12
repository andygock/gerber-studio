import type { BoundsMm, PointMm } from '@gerber-studio/shared';

export type SelectionOperation = 'replace' | 'add' | 'toggle';
export function selectionOperation(modifiers: {
  shiftKey: boolean;
  ctrlKey: boolean;
}): SelectionOperation {
  return modifiers.ctrlKey ? 'toggle' : modifiers.shiftKey ? 'add' : 'replace';
}
// Stable insertion order supports tables; deduplicate hits so each ID is toggled only once.
export function applySelection(
  current: readonly string[],
  hits: readonly string[],
  operation: SelectionOperation,
): string[] {
  if (operation === 'replace') return [...new Set(hits)];
  const selected = new Set(current);
  for (const id of new Set(hits)) {
    if (operation === 'toggle' && selected.has(id)) selected.delete(id);
    else selected.add(id);
  }
  return [...selected];
}
export function selectionRectangle(a: PointMm, b: PointMm): BoundsMm {
  return {
    min: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) },
    max: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) },
  };
}
