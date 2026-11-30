import { type GeometryDocument, selectionItems } from '@gerber-studio/geometry';

// Persist complete pair membership, never nearest-neighbour guesses or disposable match indices.
export interface StencilPairing {
  readonly pairs: readonly (readonly [string, string])[];
  readonly facing: 'inward' | 'outward';
}

// Match rows may repeat a symmetric pair. Conflicting partners and partial rows require correction.
export function selectedStencilPairs(
  targets: readonly string[],
  groups: readonly (readonly string[])[] = [],
): StencilPairing['pairs'] {
  if (targets.length > 1000) throw new Error('Select at most 500 pairs (1000 pads) per operation.');
  if (!targets.length || new Set(targets).size !== targets.length)
    throw new Error('Select two pads or complete matched pairs.');
  const selected = new Set(targets),
    partners = new Map<string, string>();
  const pairs: [string, string][] = [];
  const candidates = groups.length ? groups : targets.length === 2 ? [targets] : [];
  for (const group of candidates) {
    if (!group.some((id) => selected.has(id))) continue;
    if (group.length !== 2) throw new Error('Use matches from a two-pad search.');
    // An unselected overlapping match must not invalidate an already complete selected pair.
    if (group.some((id) => !selected.has(id))) continue;
    const a = group[0] as string,
      b = group[1] as string;
    if (
      a === b ||
      (partners.has(a) && partners.get(a) !== b) ||
      (partners.has(b) && partners.get(b) !== a)
    )
      throw new Error(
        'Overlapping matches give a pad different partners. Select non-overlapping pairs.',
      );
    if (!partners.has(a)) pairs.push([a, b]);
    partners.set(a, b);
    partners.set(b, a);
  }
  if (partners.size !== selected.size)
    throw new Error(
      groups.length
        ? 'A matched pair is incomplete. Select both pads in each match.'
        : 'Select two pads or complete matches from a two-pad search.',
    );
  return pairs;
}

// Centres and axes belong to the immutable input. Angle is world Y-up degrees; X runs between pads.
export function stencilPairFrames(
  base: GeometryDocument,
  mode: 'resolved' | 'flashes',
  pairing: StencilPairing,
): ReadonlyMap<string, { axisDegrees: number; rotationDegrees: number }> {
  if (
    !pairing ||
    !['inward', 'outward'].includes(pairing.facing) ||
    !Array.isArray(pairing.pairs) ||
    pairing.pairs.length > 500
  )
    throw new Error('Invalid stencil pairing.');
  const items = new Map(selectionItems(base).map((item) => [item.id, item]));
  const centre = (id: string) => {
    if (mode === 'flashes') {
      const origin = base.sourceOperations?.[Number(id)]?.metadata.flash?.origin;
      if (!origin) throw new Error('Missing paired flash.');
      return origin;
    }
    const b = items.get(id)?.bounds;
    if (!b) throw new Error('Missing paired opening.');
    return { x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2 };
  };
  const frames = new Map<string, { axisDegrees: number; rotationDegrees: number }>();
  for (const pair of pairing.pairs) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      pair.some((id) => typeof id !== 'string' || frames.has(id)) ||
      pair[0] === pair[1]
    )
      throw new Error('Invalid or overlapping stencil pairs.');
    const a = centre(pair[0]),
      b = centre(pair[1]),
      dx = b.x - a.x,
      dy = b.y - a.y;
    if (Math.hypot(dx, dy) < 1e-6) throw new Error('Paired pads have coincident centres.');
    const axisDegrees = (Math.atan2(dy, dx) * 180) / Math.PI;
    const rotationDegrees = pairing.facing === 'outward' ? 180 : 0;
    frames.set(pair[0], { axisDegrees, rotationDegrees });
    frames.set(pair[1], { axisDegrees, rotationDegrees: rotationDegrees + 180 });
  }
  return frames;
}
