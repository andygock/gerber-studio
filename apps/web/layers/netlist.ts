import {
  boundaryEdges,
  boundsQuery,
  contourBounds,
  contourContains,
  distanceToEdge,
  type Exposure,
  itemContains,
  resolveExposures,
  type SelectionItem,
  selectionItems,
  shapeBounds,
  shapeContours,
} from '@gerber-studio/geometry';
import {
  isMixedDrawingDiagnostic,
  validateFabricationSet,
} from '@gerber-studio/gerber-interpreter';
import type { PointMm } from '@gerber-studio/shared';
import { closestEdges } from '../viewer/clearance';
import type { Layer } from './order';

const separationMm = 0.001;
const workLimit = 2_000_000;

interface Island {
  readonly node: number;
  readonly item: SelectionItem;
  readonly edges: ReturnType<typeof boundaryEdges>;
}

interface Terminal {
  readonly net: string | undefined;
  readonly description: string;
  readonly node: number;
}

function inconclusive(reason: string): string[] {
  return [`Netlist inconclusive: ${reason}`];
}

// This image check requires the full fabrication stack and original, aligned copper and drill data.
export function validateGerberNetlist(layers: readonly Layer[]): string[] {
  const gerber = layers.filter((layer) => layer.sourceFormat !== 'svg');
  if (
    validateFabricationSet(
      gerber.map(({ attributes }) => attributes),
      true,
    ).length
  )
    return inconclusive('the fabrication stack or shared coordinates could not be verified.');
  if (!gerber.some(({ attributes }) => attributes['.FileFunction']?.[0] === 'Copper'))
    return inconclusive('the fabrication set contains no copper layers.');
  const manufacturing = gerber.filter((layer) =>
    ['Copper', 'Plated', 'NonPlated', 'Profile'].includes(
      layer.attributes['.FileFunction']?.[0] ?? '',
    ),
  );
  const mixed = manufacturing.find((layer) => layer.diagnostics.some(isMixedDrawingDiagnostic));
  if (mixed) return inconclusive(`${mixed.displayName} contains declared drawing elements.`);
  if (
    manufacturing.some(
      (layer) =>
        layer.state !== 'ready' ||
        layer.artworkEdited ||
        layer.diagnostics.some(
          ({ code }) =>
            code === 'MANUFACTURING_PATH' ||
            code === 'ARC_CLEARANCE_UNCERTAIN' ||
            code === 'UNSUPPORTED_GEOMETRY',
        ),
    )
  )
    return inconclusive(
      'the fabrication set needs original, fully interpreted copper, drill and profile layers.',
    );

  const incomplete = new Set<string>();
  const islandsByLayer = new Map<number, Island[]>();
  const parents: number[] = [];
  const terminals = new Map<string, Terminal>();
  const sourcePositions = new Map<string, PointMm>();
  const bores: {
    contour: ReturnType<typeof shapeContours>[number];
    edges: ReturnType<typeof boundaryEdges>;
    bounds: ReturnType<typeof contourBounds>;
    first: number;
    last: number;
    uncertaintyMm: number;
  }[] = [];
  let work = 0;
  function charge(units: number) {
    work += units;
    if (work > workLimit)
      throw new Error('the connectivity check reached its geometry work limit.');
  }
  function root(node: number): number {
    let parent = parents[node] ?? node;
    while (parent !== node) {
      const grandparent = parents[parent] ?? parent;
      parents[node] = grandparent;
      node = parent;
      parent = grandparent;
    }
    return node;
  }
  function join(a: number, b: number) {
    const left = root(a),
      right = root(b);
    parents[Math.max(left, right)] = Math.min(left, right);
  }
  function terminalContacts(islands: readonly Island[], point: PointMm) {
    charge(islands.length);
    const connected: number[] = [];
    for (const { item, node, edges } of islands) {
      const distance = separationMm + item.uncertaintyMm;
      const { min, max } = item.bounds;
      if (
        point.x < min.x - distance ||
        point.x > max.x + distance ||
        point.y < min.y - distance ||
        point.y > max.y + distance
      )
        continue;
      charge(2 * edges.length);
      if (edges.some((edge) => distanceToEdge(point, edge) <= distance))
        throw new Error('a pin has uncertain contact with a copper boundary.');
      if (itemContains(item, point)) connected.push(node);
    }
    return connected;
  }

  function nearby(
    a: ReturnType<typeof contourBounds>,
    b: ReturnType<typeof contourBounds>,
    margin: number,
  ) {
    return (
      a.min.x - margin <= b.max.x &&
      a.max.x + margin >= b.min.x &&
      a.min.y - margin <= b.max.y &&
      a.max.y + margin >= b.min.y
    );
  }

  function boundariesMeet(
    a: ReturnType<typeof boundaryEdges>,
    b: ReturnType<typeof boundaryEdges>,
    margin: number,
  ) {
    charge(a.length * b.length);
    return a.some((left) => b.some((right) => closestEdges(left, right).distance <= margin));
  }

  try {
    for (const [layerIndex, layer] of gerber.entries()) {
      const [role, layerNumber] = layer.attributes['.FileFunction'] ?? [];
      if (role !== 'Copper') continue;
      const geometry = layer.geometry;
      if (
        layer.state !== 'ready' ||
        layer.artworkEdited ||
        layer.attributes['.FilePolarity']?.[0] !== 'Positive' ||
        !geometry?.sourceOperations ||
        !geometry.contourParents ||
        geometry.negativeImage
      )
        return inconclusive(`${layer.displayName} requires original positive copper geometry.`);

      charge(geometry.sourceOperations.length + geometry.contours.length);
      for (const contour of geometry.contours)
        if (contour.kind === 'path') charge(contour.vertices.length);
      // Remove etched devices before deriving connectivity (§6.8). Replay
      // the remaining ordered operands so shared conductor material survives.
      const electrical = geometry.sourceOperations.filter(
        (op) => op.metadata.apertureAttributes['.AperFunction']?.[0] !== 'EtchedComponent',
      );
      const copper =
        electrical.length === geometry.sourceOperations.length
          ? geometry
          : resolveExposures(electrical, workLimit, undefined, { maxVertices: workLimit - work });
      if (copper !== geometry)
        for (const contour of copper.contours)
          charge(contour.kind === 'circle' ? 1 : contour.vertices.length);
      const islands = selectionItems(copper).map((item) => {
        const node = parents.length;
        parents.push(node);
        return { node, item, edges: item.geometry.contours.flatMap(boundaryEdges) };
      });
      const maxUncertainty = islands.reduce(
        (max, { item }) => Math.max(max, item.uncertaintyMm),
        0,
      );
      const query = boundsQuery(
        islands.map(({ item }) => item.bounds),
        separationMm + 2 * maxUncertainty,
      );
      for (const [index, island] of islands.entries())
        if (
          query(island.item.bounds, index, (other) => {
            const candidate = islands[other];
            return (
              !!candidate &&
              boundariesMeet(
                island.edges,
                candidate.edges,
                separationMm + island.item.uncertaintyMm + candidate.item.uncertaintyMm,
              )
            );
          })
        )
          return inconclusive(
            `${layer.displayName} has copper islands separated by an uncertain gap.`,
          );
      islandsByLayer.set(Number(layerNumber?.slice(1)), islands);
      for (const operation of electrical) {
        const { metadata } = operation;
        const apertureRole = metadata.apertureAttributes['.AperFunction']?.[0];
        if (apertureRole === 'NonMaterial' || apertureRole === 'Profile')
          return inconclusive(
            `${layer.displayName} contains copper artwork requiring separate interpretation.`,
          );
        const children = metadata.contained;
        const child = children?.[0];
        // A single unlabelled dark operand has no competing terminal or
        // etched-device semantics. Its placed shape still passes all contact checks.
        if (
          child &&
          (children.length !== 1 ||
            child.polarity !== 'dark' ||
            child.contained?.length ||
            Object.keys(child.apertureAttributes).length ||
            Object.keys(child.objectAttributes).length)
        )
          return inconclusive(
            `${layer.displayName} contains aperture blocks with unverified copper attribution.`,
          );
        const [ref, pin] = metadata.objectAttributes['.P'] ?? [];
        const net = metadata.objectAttributes['.N'];
        if (ref && pin && !net?.length)
          incomplete.add(`Netlist inconclusive: ${ref} pin ${pin} has no .N assignment.`);
        if (ref && !pin && net?.some((name) => name && name !== 'N/C'))
          incomplete.add(
            `Netlist inconclusive: ${ref} has a connected pad without a pin identifier.`,
          );
        if (!ref || !pin) continue;
        const origin = metadata.flash?.origin ?? metadata.blockFlashOrigin;
        if (operation.polarity !== 'dark' || (net?.length ?? 0) > 1 || !origin)
          return inconclusive(
            `${layer.displayName} contains a pin without an unambiguous dark pad flash or net assignment.`,
          );

        const location = `${layerIndex}:${metadata.span.startOffset}`;
        const previousOrigin = sourcePositions.get(location);
        if (previousOrigin && (origin.x !== previousOrigin.x || origin.y !== previousOrigin.y))
          return inconclusive(
            `${layer.displayName} repeats terminal identifiers at multiple placements.`,
          );
        sourcePositions.set(location, origin);
        const id = JSON.stringify([ref, pin]);
        const previous = terminals.get(id);
        const name = net?.[0];
        if (previous?.net !== undefined && name !== undefined && previous.net !== name)
          return inconclusive(`${ref} pin ${pin} has conflicting net assignments.`);
        const padBounds = shapeBounds(operation.shape);
        const padContours = shapeContours(operation.shape);
        for (const contour of padContours)
          charge(contour.kind === 'circle' ? 1 : contour.vertices.length);
        const inPad = (point: PointMm) =>
          padContours.filter((contour) => contourContains(contour, point)).length % 2 === 1;
        const [outer, hole] = padContours;
        let witness = origin;
        // A component pad can have a coaxial aperture hole at its flash
        // origin. In a circular annulus the radial midpoint is material.
        if (!inPad(witness) && outer?.kind === 'circle' && outer.depth === 0) {
          if (padContours.length === 1) witness = outer.centre;
          else if (
            padContours.length === 2 &&
            hole?.kind === 'circle' &&
            hole.depth === 1 &&
            hole.centre.x === outer.centre.x &&
            hole.centre.y === outer.centre.y
          )
            witness = { x: outer.centre.x + (outer.radius + hole.radius) / 2, y: outer.centre.y };
        }
        const nodes = terminalContacts(islands, witness);
        const [node] = nodes;
        charge(islands.length);
        if (
          node === undefined ||
          nodes.length !== 1 ||
          !inPad(witness) ||
          islands.some(
            ({ node: candidate, item: { bounds } }) =>
              candidate !== node &&
              padBounds.min.x <= bounds.max.x &&
              padBounds.max.x >= bounds.min.x &&
              padBounds.min.y <= bounds.max.y &&
              padBounds.max.y >= bounds.min.y,
          )
        )
          return inconclusive(`${ref} pin ${pin} could not be associated with one copper island.`);
        // The pin identifier links all of its flashes, even when one copy
        // omits .N. Only an explicit net can name the resulting connection.
        if (previous) join(previous.node, node);
        if (!previous || (previous.net === undefined && name !== undefined))
          terminals.set(id, { net: name, description: `${ref} pin ${pin}`, node });
      }
    }

    if (![...terminals.values()].some(({ net }) => net))
      return inconclusive('the copper files contain no usable CAD pin and net assignments.');
    for (const layer of gerber) {
      const [role, a, b] = layer.attributes['.FileFunction'] ?? [];
      if (role !== 'Plated' && role !== 'NonPlated') continue;
      if (
        layer.state !== 'ready' ||
        layer.artworkEdited ||
        !layer.geometry?.sourceOperations ||
        layer.geometry.negativeImage
      )
        return inconclusive(`${layer.displayName} requires original drill geometry.`);
      const first = Math.min(Number(a), Number(b));
      const last = Math.max(Number(a), Number(b));
      charge(layer.geometry.sourceOperations.length);
      const slots = new Map<number, Exposure[]>();
      const tools: Exposure[][] = [];
      for (const { shape, polarity, metadata } of layer.geometry.sourceOperations) {
        // SR placement may wrap analytic tool boundaries in a compound shape.
        const contour =
          shape.kind === 'compound' && shape.contours.length === 1 ? shape.contours[0] : undefined;
        const analyticCopy =
          shape.kind === 'compound' &&
          !shape.approximated &&
          contour &&
          !contour.approximated &&
          (metadata.flash ? contour.kind === 'circle' : metadata.routPath !== undefined);
        const circularFlash = shape.kind === 'circle' || contour?.kind === 'circle';
        if (
          (shape.kind !== 'circle' &&
            shape.kind !== 'capsule' &&
            shape.kind !== 'arcStroke' &&
            !analyticCopy) ||
          polarity !== 'dark' ||
          (circularFlash ? !metadata.flash : !!metadata.flash) ||
          metadata.definition?.template !== 'C' ||
          metadata.definition.modifiers.length !== 1
        )
          return inconclusive(
            `${layer.displayName} contains drill artwork other than solid circular flashes or circular-tool strokes.`,
          );
        if (
          ['BackDrill', 'CastellatedDrill'].includes(
            metadata.apertureAttributes['.AperFunction']?.[0] ?? '',
          )
        )
          return inconclusive(`${layer.displayName} contains backdrilled or castellated holes.`);
        const piece = { shape, polarity };
        const id = metadata.routPath;
        const chain = id === undefined ? undefined : slots.get(id);
        if (chain) chain.push(piece);
        else {
          const tool = [piece];
          if (id !== undefined) slots.set(id, tool);
          tools.push(tool);
        }
      }
      for (const pieces of tools) {
        const firstPiece = pieces[0];
        if (!firstPiece) throw new Error('Missing drill tool geometry.');
        const union =
          pieces.length > 1
            ? resolveExposures(pieces, workLimit, undefined, { maxVertices: workLimit - work })
            : undefined;
        const outlines = union?.contours ?? shapeContours(firstPiece.shape);
        const [contour] = outlines;
        if (!contour || outlines.length !== 1 || (!union && contour.approximated))
          return inconclusive(
            `${layer.displayName} contains a slot with uncertain tool boundaries.`,
          );
        // The union of contiguous analytic sweeps can have sampled edges.
        // Carry its tolerance into both the bore and copper comparisons.
        const uncertaintyMm = union?.approximated ? union.toleranceMm : 0;
        charge(contour.kind === 'circle' ? 1 : contour.vertices.length);
        const rim = boundaryEdges(contour);
        const witness = rim[0]?.start;
        if (!witness) return inconclusive(`${layer.displayName} contains an empty drill boundary.`);
        const bounds = contourBounds(contour);
        charge(bores.length + last - first + 1);
        if (
          bores.some((bore) => {
            const margin = separationMm + uncertaintyMm + bore.uncertaintyMm;
            if (bore.first > last || bore.last < first || !nearby(bounds, bore.bounds, margin))
              return false;
            const other = bore.edges[0]?.start;
            charge(bore.edges.length + rim.length);
            return (
              boundariesMeet(rim, bore.edges, margin) ||
              contourContains(bore.contour, witness) ||
              !!(other && contourContains(contour, other))
            );
          })
        )
          return inconclusive('drill bores overlap within the same span.');
        bores.push({ contour, edges: rim, bounds, first, last, uncertaintyMm });
        const nodes: number[] = [];
        for (let layerNumber = first; layerNumber <= last; layerNumber++) {
          const islands = islandsByLayer.get(layerNumber) ?? [];
          charge(islands.length);
          for (const { item, node, edges } of islands) {
            const margin = separationMm + uncertaintyMm + item.uncertaintyMm;
            if (!nearby(bounds, item.bounds, margin)) continue;
            if (boundariesMeet(rim, edges, margin))
              return inconclusive('a drill rim has uncertain contact with a copper boundary.');
            charge(edges.length + rim.length);
            // A connected rim separated from the copper boundaries is either
            // entirely in copper or entirely outside. The witness selects the side.
            if (itemContains(item, witness)) nodes.push(node);
            else if (edges[0] && contourContains(contour, edges[0].start))
              return inconclusive('a bore may remove a complete copper island.');
          }
        }
        const [firstNode, ...remainingNodes] = nodes;
        if (role === 'Plated' && firstNode !== undefined) {
          for (const node of remainingNodes) join(firstNode, node);
        }
      }
    }
  } catch (error) {
    return inconclusive(error instanceof Error ? error.message : 'geometry could not be checked.');
  }

  const byIsland = new Map<number, Terminal>();
  const byNet = new Map<string, Terminal>();
  const findings: string[] = [];
  for (const terminal of terminals.values()) {
    if (!terminal.net) continue;
    const component = root(terminal.node);
    const sharing = byIsland.get(component);
    if (sharing && (sharing.net !== terminal.net || terminal.net === 'N/C')) {
      findings.push(
        `Netlist short: ${sharing.description} (${sharing.net}) and ${terminal.description} (${terminal.net}) share copper.`,
      );
    }
    if (!sharing) byIsland.set(component, terminal);
    if (terminal.net === 'N/C') continue;
    const first = byNet.get(terminal.net);
    if (first && root(first.node) !== component) {
      findings.push(
        `Netlist open: ${terminal.net} connects ${first.description} and ${terminal.description} in CAD, but their copper is separate.`,
      );
    }
    if (!first) byNet.set(terminal.net, terminal);
  }
  return [...findings, ...incomplete];
}
