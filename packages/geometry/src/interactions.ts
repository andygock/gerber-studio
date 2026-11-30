import type { BoundsMm } from '@gerber-studio/shared';

interface BoundsNode {
  readonly bounds: BoundsMm;
  readonly firstIndex: number;
  readonly indices?: readonly number[];
  readonly children?: readonly BoundsNode[];
}

// A query stops as soon as its visitor finds enough evidence. The source order limit
// keeps the interaction grouping pass from visiting the same pair twice.
export function boundsQuery(bounds: readonly BoundsMm[], margin: number) {
  const intersects = (a: BoundsMm, b: BoundsMm) =>
    a.min.x <= b.max.x + margin &&
    a.max.x + margin >= b.min.x &&
    a.min.y <= b.max.y + margin &&
    a.max.y + margin >= b.min.y;
  const build = (indices: number[]): BoundsNode => {
    const combined = { min: { x: Infinity, y: Infinity }, max: { x: -Infinity, y: -Infinity } };
    let firstIndex = Infinity;
    for (const index of indices) {
      const b = bounds[index];
      if (!b) throw new Error('Missing interaction bounds.');
      combined.min.x = Math.min(combined.min.x, b.min.x);
      combined.min.y = Math.min(combined.min.y, b.min.y);
      combined.max.x = Math.max(combined.max.x, b.max.x);
      combined.max.y = Math.max(combined.max.y, b.max.y);
      firstIndex = Math.min(firstIndex, index);
    }
    if (indices.length <= 8) return { bounds: combined, firstIndex, indices };
    const axis = combined.max.x - combined.min.x >= combined.max.y - combined.min.y ? 'x' : 'y';
    const centre = (index: number) => {
      const b = bounds[index];
      if (!b) throw new Error('Missing interaction bounds.');
      return (b.min[axis] + b.max[axis]) / 2;
    };
    indices.sort((a, b) => centre(a) - centre(b) || a - b);
    const half = Math.floor(indices.length / 2);
    return {
      bounds: combined,
      firstIndex,
      children: [build(indices.slice(0, half)), build(indices.slice(half))],
    };
  };
  const tree = bounds.length ? build(bounds.map((_, index) => index)) : undefined;
  return (query: BoundsMm, before: number, found: (index: number) => boolean): boolean => {
    const visit = (node: BoundsNode): boolean => {
      if (node.firstIndex >= before || !intersects(query, node.bounds)) return false;
      if (node.indices) {
        for (const candidate of node.indices) {
          const b = bounds[candidate];
          if (candidate < before && b && intersects(query, b) && found(candidate)) return true;
        }
      } else {
        for (const child of node.children ?? []) if (visit(child)) return true;
      }
      return false;
    };
    return tree !== undefined && visit(tree);
  };
}

/** The tree only prunes impossible pairs; inclusive source bounds and the grid margin
 * remain the authority, including clear operands and bridges appearing later in the file.
 */
export function interactionRoots(
  bounds: readonly BoundsMm[],
  margin: number,
  onProgress?: (completed: number) => void,
): readonly number[] {
  const parents = bounds.map((_, i) => i);
  const root = (index: number): number => {
    let current = index;
    while (parents[current] !== current) {
      const next = parents[current];
      if (next === undefined) throw new Error('Missing interaction group.');
      current = next;
    }
    while (index !== current) {
      const next = parents[index];
      if (next === undefined) throw new Error('Missing interaction group.');
      parents[index] = current;
      index = next;
    }
    return current;
  };
  onProgress?.(0);
  const queryBounds = boundsQuery(bounds, margin);
  for (const [index, query] of bounds.entries()) {
    queryBounds(query, index, (candidate) => {
      const left = root(index),
        right = root(candidate);
      parents[Math.max(left, right)] = Math.min(left, right);
      return false;
    });
    if (index % 64 === 0 || index === bounds.length - 1) onProgress?.(index + 1);
  }
  return parents.map((_, index) => root(index));
}
