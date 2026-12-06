import {
  boundsQuery,
  type GeometryDocument,
  shapeBounds,
  unionBounds,
} from '@gerber-studio/geometry';
import type { ObjectAttributeSnapshot, PointMm } from '@gerber-studio/shared';

export type CopperOperand = NonNullable<GeometryDocument['sourceOperations']>[number];

interface Scope {
  readonly metadata: ObjectAttributeSnapshot;
  readonly origin: PointMm | undefined;
  readonly polarity: 'dark' | 'clear';
  readonly path: string;
}

export function placedBlockScopes({ metadata }: CopperOperand): Scope[] {
  const scopes: Scope[] = [
    { metadata, origin: metadata.blockFlashOrigin, polarity: metadata.polarity, path: '' },
  ];
  let parent = metadata;
  let polarity = metadata.polarity;
  let path = '';
  for (const { index, origin } of metadata.blockPath ?? []) {
    const member = parent.contained?.[index];
    if (!member) throw new Error('an aperture block has incomplete placed operand provenance.');
    polarity = polarity === member.polarity ? 'dark' : 'clear';
    path += `/${index}`;
    scopes.push({ metadata: member, origin, polarity, path });
    parent = member;
  }
  if (metadata.blockPath && parent.contained)
    throw new Error('an aperture block has incomplete placed operand provenance.');
  return scopes;
}

export interface BlockTerminal extends Scope {
  readonly net: readonly string[] | undefined;
  readonly pieces: CopperOperand[];
}

export function blockTerminals(
  pieces: readonly CopperOperand[],
  scopesFor: (operand: CopperOperand) => readonly Scope[],
  charge: (work: number) => void,
): BlockTerminal[] {
  const claims = new Map<string, BlockTerminal>();
  for (const piece of pieces) {
    const scopes = scopesFor(piece);
    const named = scopes.filter(({ metadata }) => {
      const [ref, pin] = metadata.objectAttributes['.P'] ?? [];
      return !!ref && !!pin;
    });
    const scope = named[0];
    if (!scope) {
      if (
        scopes.some(({ metadata }) =>
          metadata.objectAttributes['.N']?.some((net) => net && net !== 'N/C'),
        )
      )
        throw new Error('an aperture block has a net label without a verifiable pin association.');
      continue;
    }
    const pin = scope.metadata.objectAttributes['.P']?.slice(0, 2);
    if (
      named.some(({ metadata }) =>
        metadata.objectAttributes['.P']?.slice(0, 2).some((value, index) => value !== pin?.[index]),
      )
    )
      throw new Error(
        'an aperture block has unverified copper attribution from conflicting pin labels.',
      );
    const declared = scopes.flatMap(({ metadata }) => {
      const values = metadata.objectAttributes['.N'];
      return values?.length ? [values] : [];
    });
    const previous = claims.get(scope.path);
    const net = previous?.net ?? declared[0];
    if (
      declared.some(
        (values) => values.length !== net?.length || values.some((v, i) => v !== net[i]),
      )
    )
      throw new Error(
        'an aperture block has unverified copper attribution from conflicting net labels.',
      );
    const assigned = previous?.pieces ?? [];
    assigned.push(piece);
    claims.set(scope.path, { ...scope, net, pieces: assigned });
  }
  const terminals = [...claims.values()];
  const clears = pieces.flatMap((piece, index) =>
    piece.polarity === 'clear' ? [{ piece, index, bounds: shapeBounds(piece.shape) }] : [],
  );
  if (!clears.length || !terminals.length) return terminals;
  const positions = new Map(pieces.map((piece, index) => [piece, index]));
  const query = boundsQuery(
    clears.map(({ bounds }) => bounds),
    0,
  );
  for (const terminal of terminals) {
    const first = terminal.pieces[0];
    const start = first && positions.get(first);
    const bounds = unionBounds(terminal.pieces.map(({ shape }) => shapeBounds(shape)));
    if (start === undefined || !bounds) continue;
    const selected = new Set(terminal.pieces);
    // Block members are appended in order. A clear sibling can cut a
    // labelled terminal even when the clear element has no pin attribute.
    query(bounds, clears.length, (index) => {
      charge(1);
      const cut = clears[index];
      if (cut && cut.index > start) selected.add(cut.piece);
      return false;
    });
    terminal.pieces.length = 0;
    terminal.pieces.push(
      ...[...selected].sort((a, b) => (positions.get(a) ?? 0) - (positions.get(b) ?? 0)),
    );
  }
  return terminals;
}
