import type { BoundsMm } from '@gerber-studio/shared';
import type { SelectionItem } from './selection.js';

interface Entry {
  readonly item: SelectionItem;
  readonly rank: number;
}

// Matching queries centroids, rather than material bounds. Two sorted axes let
// sparse rows and columns both skip unrelated items without changing hit tests.
// This index is search-local: mutable API inputs cannot leave a stale cache.
export class MatchingIndex {
  private readonly x: readonly Entry[];
  private readonly y: readonly Entry[];

  constructor(items: readonly SelectionItem[]) {
    const entries = [...items]
      .sort((a, b) => a.bounds.min.x - b.bounds.min.x)
      .map((item, rank) => ({ item, rank }));
    this.x = [...entries].sort((a, b) => a.item.centre.x - b.item.centre.x);
    this.y = [...entries].sort((a, b) => a.item.centre.y - b.item.centre.y);
  }

  query(bounds: BoundsMm, work: () => void): SelectionItem[] {
    // Lower/upper binary bounds are inclusive, including coincident centroids.
    const range = (entries: readonly Entry[], axis: 'x' | 'y') => {
      const bound = (value: number, upper: boolean) => {
        let lo = 0,
          hi = entries.length;
        while (lo < hi) {
          const mid = Math.floor((lo + hi) / 2);
          const coordinate = (entries[mid] as Entry).item.centre[axis];
          if (coordinate < value || (upper && coordinate === value)) lo = mid + 1;
          else hi = mid;
        }
        return lo;
      };
      return [bound(bounds.min[axis], false), bound(bounds.max[axis], true)] as const;
    };
    const xr = range(this.x, 'x'),
      yr = range(this.y, 'y');
    const [entries, [lo, hi]] =
      xr[1] - xr[0] <= yr[1] - yr[0] ? ([this.x, xr] as const) : ([this.y, yr] as const);
    const found: Entry[] = [];
    for (let i = lo; i < hi; i++) {
      work();
      const entry = entries[i] as Entry,
        p = entry.item.centre;
      if (p.x >= bounds.min.x && p.x <= bounds.max.x && p.y >= bounds.min.y && p.y <= bounds.max.y)
        found.push(entry);
    }
    // The former bounds index visited this order. Preserve it so symmetric
    // assignments retain their chosen transform and source correspondence.
    return found.sort((a, b) => a.rank - b.rank).map((entry) => entry.item);
  }

  near(point: SelectionItem['centre'], radius: number, work: () => void): SelectionItem[] {
    return this.query(
      {
        min: { x: point.x - radius, y: point.y - radius },
        max: { x: point.x + radius, y: point.y + radius },
      },
      work,
    ).filter((item) => Math.hypot(item.centre.x - point.x, item.centre.y - point.y) <= radius);
  }
}
