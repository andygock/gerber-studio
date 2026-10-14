// Durable settings/view state has small JSON values, but loaded extension fields may have a different
// insertion order. Compare by key-sorted content so opening/new defaults do not falsely mark dirty.
export function projectStateKey(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  );
}
