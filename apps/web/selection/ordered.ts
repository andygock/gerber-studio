export interface SelectionModifiers {
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly shiftKey?: boolean;
}

/** Range selection follows displayed order; Ctrl/Command+Shift adds that range. */
export function selectOrdered<T extends string | number>(
  order: readonly T[],
  current: readonly T[],
  anchor: T | null,
  id: T,
  modifiers: SelectionModifiers = {},
): { ids: readonly T[]; anchor: T } {
  const toggle = modifiers.ctrlKey || modifiers.metaKey;
  const start = anchor === null ? -1 : order.indexOf(anchor);
  const end = order.indexOf(id);
  if (end < 0) throw new Error('Selection item is absent from the displayed order.');
  // Keep the original range anchor during Shift extension; ordinary clicks/toggles establish a new anchor.
  if (modifiers.shiftKey && start >= 0) {
    const range = order.slice(Math.min(start, end), Math.max(start, end) + 1);
    return { ids: toggle ? [...new Set([...current, ...range])] : range, anchor: anchor as T };
  }
  return {
    ids: toggle
      ? current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id]
      : [id],
    anchor: id,
  };
}
