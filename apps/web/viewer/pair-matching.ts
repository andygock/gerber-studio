import {
  type Contour,
  type GeometryDocument,
  type MatchingResult,
  type SelectionItem,
  shapeContours,
} from '@gerber-studio/geometry';

// Pair keys are result-row indices; -1 identifies the original selection. These
// are disposable UI identities, never persisted in an artwork operation.
export interface MatchPair {
  readonly key: number;
  readonly ids: readonly [string, string];
  readonly residual: number;
}
export interface PairFilters {
  readonly region: boolean;
  readonly minX: string;
  readonly minY: string;
  readonly maxX: string;
  readonly maxY: string;
  readonly angle: 'any' | 'parallel' | 'perpendicular' | 'custom';
  readonly degrees: string;
  readonly angleTolerance: string;
  readonly sameComponent: boolean;
}
export const defaultPairFilters: PairFilters = {
  region: false,
  minX: '',
  minY: '',
  maxX: '',
  maxY: '',
  angle: 'any',
  degrees: '0',
  angleTolerance: '1',
  sameComponent: false,
};

export function matchingPairs(
  result: MatchingResult | null,
  source: readonly string[],
): MatchPair[] {
  if (!result || source.length !== 2 || result.matches.some((match) => match.itemIds.length !== 2))
    return [];
  return [
    { key: -1, ids: source as readonly [string, string], residual: 0 },
    ...result.matches.map((match, key) => ({
      key,
      ids: match.correspondence as readonly [string, string],
      residual: match.residualMm,
    })),
  ];
}

// An inverted membership index avoids building a potentially quadratic conflict
// graph when many matches share one pad. It also keeps excluded rows inspectable.
export function pairMembership(
  pairs: readonly MatchPair[],
): ReadonlyMap<string, readonly number[]> {
  const membership = new Map<string, number[]>();
  for (const pair of pairs)
    for (const id of pair.ids) {
      const keys = membership.get(id) ?? [];
      keys.push(pair.key);
      membership.set(id, keys);
    }
  return membership;
}

export function pairAlternatives(
  pair: MatchPair,
  membership: ReadonlyMap<string, readonly number[]>,
): number[] {
  return [...new Set(pair.ids.flatMap((id) => membership.get(id) ?? []))].filter(
    (key) => key !== pair.key,
  );
}

// Explicit new choices take precedence, leaving unrelated accepted pairs intact.
// Bulk ranges use the same rule and never publish two partners for one aperture.
export function disjointPairs(pairs: readonly MatchPair[], priority: readonly number[]): number[] {
  const lookup = new Map(pairs.map((pair) => [pair.key, pair]));
  const used = new Set<string>(),
    accepted: number[] = [];
  for (const key of new Set(priority)) {
    const pair = lookup.get(key);
    if (!pair || pair.ids.some((id) => used.has(id))) continue;
    accepted.push(key);
    for (const id of pair.ids) used.add(id);
  }
  return accepted;
}

// A deterministic greedy proposal preserves explicit choices, then favours
// low-conflict pairs before residual and row order. It is not a maximum-matching
// proof or component attribution; the user can replace any proposed pairing.
export function proposePairs(pairs: readonly MatchPair[], locked: readonly number[]): number[] {
  const membership = pairMembership(pairs);
  const degree = (pair: MatchPair) =>
    pair.ids.reduce((sum, id) => sum + (membership.get(id)?.length ?? 0), 0);
  const order = [...pairs].sort(
    (a, b) => degree(a) - degree(b) || a.residual - b.residual || a.key - b.key,
  );
  return disjointPairs(pairs, [...locked, ...order.map((pair) => pair.key)]);
}

// Bounds are complete world-mm pad bounds. The angle is an undirected pair axis
// relative to the original pair, modulo 180°, so symmetric correspondence cannot
// spuriously exclude a physically parallel pair.
export function filterPairs(
  pairs: readonly MatchPair[],
  items: readonly SelectionItem[],
  filters: PairFilters,
  components: ReadonlyMap<string, string> = new Map(),
): { eligible: readonly MatchPair[]; error: string } {
  const numeric = (value: string) => (value.trim() ? Number(value) : NaN);
  const values = [filters.minX, filters.minY, filters.maxX, filters.maxY].map(numeric);
  const [minX = NaN, minY = NaN, maxX = NaN, maxY = NaN] = values;
  if (filters.region && (!values.every(Number.isFinite) || minX > maxX || minY > maxY))
    return { eligible: [], error: 'Enter finite region bounds with minimum ≤ maximum (world mm).' };
  const target =
    filters.angle === 'perpendicular'
      ? 90
      : filters.angle === 'parallel'
        ? 0
        : numeric(filters.degrees);
  const tolerance = numeric(filters.angleTolerance);
  if (
    filters.angle !== 'any' &&
    (!Number.isFinite(target) || !Number.isFinite(tolerance) || tolerance < 0 || tolerance > 90)
  )
    return {
      eligible: [],
      error: 'Enter a finite angle and an angular tolerance between 0° and 90°.',
    };
  if (filters.sameComponent && !components.size)
    return {
      eligible: [],
      error: 'No unambiguous supplied component identifiers are available for these openings.',
    };
  const lookup = new Map(items.map((item) => [item.id, item]));
  const axis = (pair: MatchPair) => {
    const a = lookup.get(pair.ids[0])?.centre,
      b = lookup.get(pair.ids[1])?.centre;
    return a && b ? (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI : NaN;
  };
  const original = pairs.find((pair) => pair.key === -1);
  const seedAxis = original ? axis(original) : NaN;
  const eligible = pairs.filter((pair) => {
    if (
      filters.region &&
      pair.ids.some((id) => {
        const b = lookup.get(id)?.bounds;
        return !b || b.min.x < minX || b.min.y < minY || b.max.x > maxX || b.max.y > maxY;
      })
    )
      return false;
    if (
      filters.sameComponent &&
      (!components.get(pair.ids[0]) || components.get(pair.ids[0]) !== components.get(pair.ids[1]))
    )
      return false;
    const delta = ((axis(pair) - seedAxis - target) * Math.PI) / 180;
    return (
      filters.angle === 'any' ||
      Math.abs((Math.atan2(Math.sin(2 * delta), Math.cos(2 * delta)) * 90) / Math.PI) <= tolerance
    );
  });
  return { eligible, error: '' };
}

// Exact contour encoding is a conservative provenance bridge. No proximity,
// area/bounds similarity or tolerance can assign a component to resolved material.
// Differently represented, merged or edited outlines remain unattributed.
function contourKey(contour: Contour): string | null {
  if (contour.kind === 'circle')
    return JSON.stringify([
      'circle',
      contour.depth,
      contour.centre.x,
      contour.centre.y,
      contour.radius,
    ]);
  const vertices = contour.vertices;
  const canonical = (rows: readonly (readonly number[])[]) => {
    const tokens = rows.map((row) => JSON.stringify(row));
    let start = 0;
    for (let i = 1; i < tokens.length; i++)
      if ((tokens[i] ?? '') < (tokens[start] ?? '')) start = i;
    // Repeated identical vertices need a richer canonicaliser; refuse attribution.
    if (tokens.some((token, i) => i !== start && token === tokens[start])) return null;
    return [...tokens.slice(start), ...tokens.slice(0, start)].join(';');
  };
  const forward = canonical(vertices);
  const reverse = canonical(
    vertices
      .map(([x, y], i) => [
        x,
        y,
        -(vertices[(i + vertices.length - 1) % vertices.length]?.[2] ?? 0),
      ])
      .reverse(),
  );
  return forward === null || reverse === null
    ? null
    : JSON.stringify(['path', contour.depth, forward < reverse ? forward : reverse]);
}
function geometryKey(contours: readonly Contour[]): string | null {
  const keys = contours.map(contourKey);
  return keys.some((key) => key === null) ? null : JSON.stringify(keys.sort());
}
export function suppliedPairComponents(
  geometry: GeometryDocument,
  items: readonly SelectionItem[],
): ReadonlyMap<string, string> {
  const sources = new Map<string, Set<string>>();
  for (const source of geometry.sourceOperations ?? []) {
    if (source.polarity !== 'dark') continue;
    const key = geometryKey(shapeContours(source.shape));
    if (key === null) continue;
    const names = sources.get(key) ?? new Set<string>();
    // Coincident unlabelled/non-flash operands also make attribution ambiguous.
    names.add(source.metadata.flash ? (source.metadata.objectAttributes['.C']?.[0] ?? '') : '');
    sources.set(key, names);
  }
  const result = new Map<string, string>();
  for (const item of items) {
    const key = geometryKey(item.geometry.contours),
      names = key === null ? undefined : sources.get(key);
    if (names?.size !== 1) continue;
    const name = [...names][0];
    if (name) result.set(item.id, name);
  }
  return result;
}
