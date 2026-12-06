import {
  boundaryEdges,
  contourContains,
  distanceToEdge,
  itemContains,
  resolveExposures,
  type SelectionItem,
  selectionItems,
  shapeBounds,
  shapeContours,
} from '@gerber-studio/geometry';
import { validateFabricationSet } from '@gerber-studio/gerber-interpreter';
import type { PointMm } from '@gerber-studio/shared';
import type { Layer } from './order';

const separationMm = 0.001;
const workLimit = 2_000_000;

interface Island {
  readonly node: number;
  readonly item: SelectionItem;
  readonly edges: ReturnType<typeof boundaryEdges>;
}

interface Terminal {
  readonly net: string;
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
  if (
    gerber.some(
      (layer) =>
        ['Copper', 'Plated', 'NonPlated', 'Profile'].includes(
          layer.attributes['.FileFunction']?.[0] ?? '',
        ) &&
        (layer.state !== 'ready' ||
          layer.artworkEdited ||
          layer.diagnostics.some((diagnostic) => diagnostic.code === 'MANUFACTURING_PATH')),
    )
  )
    return inconclusive(
      'the fabrication set needs original, ready copper, drill and profile layers.',
    );

  const islandsByLayer = new Map<number, Island[]>();
  const parents: number[] = [];
  const terminals = new Map<string, Terminal>();
  const sourcePositions = new Map<string, PointMm>();
  const bores: { centre: PointMm; radius: number; first: number; last: number }[] = [];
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
  function contacts(islands: readonly Island[], point: PointMm, radius: number) {
    charge(islands.length);
    const connected: number[] = [];
    for (const { item, node, edges } of islands) {
      const distance = radius + separationMm + item.uncertaintyMm;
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
        throw new Error('a pin or drill has uncertain contact with a copper boundary.');
      if (itemContains(item, point)) connected.push(node);
    }
    return connected;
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
      islandsByLayer.set(Number(layerNumber?.slice(1)), islands);
      for (const operation of electrical) {
        const { metadata } = operation;
        const apertureRole = metadata.apertureAttributes['.AperFunction']?.[0];
        if (apertureRole === 'NonMaterial' || apertureRole === 'Profile')
          return inconclusive(
            `${layer.displayName} contains copper artwork requiring separate interpretation.`,
          );
        if (metadata.contained?.length)
          return inconclusive(
            `${layer.displayName} contains aperture blocks with unverified copper attribution.`,
          );
        const [ref, pin] = metadata.objectAttributes['.P'] ?? [];
        const net = metadata.objectAttributes['.N'];
        if (!ref || !pin || !net?.some(Boolean)) continue;
        if (operation.polarity !== 'dark' || net.length !== 1 || !net[0] || !metadata.flash)
          return inconclusive(
            `${layer.displayName} contains a pin without an unambiguous dark pad flash and net.`,
          );

        const origin = metadata.flash.origin;
        const location = `${layerIndex}:${metadata.span.startOffset}`;
        const previousOrigin = sourcePositions.get(location);
        if (previousOrigin && (origin.x !== previousOrigin.x || origin.y !== previousOrigin.y))
          return inconclusive(
            `${layer.displayName} repeats terminal identifiers at multiple placements.`,
          );
        sourcePositions.set(location, origin);
        const id = JSON.stringify([ref, pin]);
        const previous = terminals.get(id);
        if (previous && previous.net !== net[0])
          return inconclusive(`${ref} pin ${pin} has conflicting net assignments.`);
        const nodes = contacts(islands, origin, 0);
        const [node] = nodes;
        const padBounds = shapeBounds(operation.shape);
        const padContours = shapeContours(operation.shape);
        for (const contour of padContours)
          charge(contour.kind === 'circle' ? 1 : contour.vertices.length);
        charge(islands.length);
        if (
          node === undefined ||
          nodes.length !== 1 ||
          padContours.filter((contour) => contourContains(contour, origin)).length % 2 !== 1 ||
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
        if (previous) join(previous.node, node);
        else terminals.set(id, { net: net[0], description: `${ref} pin ${pin}`, node });
      }
    }

    if (!terminals.size)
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
      for (const { shape, polarity, metadata } of layer.geometry.sourceOperations) {
        if (
          (shape.kind !== 'circle' && shape.kind !== 'capsule') ||
          polarity !== 'dark' ||
          (shape.kind === 'circle' ? !metadata.flash : !!metadata.flash) ||
          metadata.definition?.template !== 'C' ||
          metadata.definition.modifiers.length !== 1
        )
          return inconclusive(
            `${layer.displayName} contains drill artwork other than solid circular flashes or straight slots.`,
          );
        if (
          ['BackDrill', 'CastellatedDrill'].includes(
            metadata.apertureAttributes['.AperFunction']?.[0] ?? '',
          )
        )
          return inconclusive(`${layer.displayName} contains backdrilled or castellated holes.`);
        // A disk enclosing a straight slot is conservative. Accept only
        // lands containing the entire envelope or wholly outside it.
        const envelope =
          shape.kind === 'circle'
            ? shape
            : {
                centre: {
                  x: (shape.start.x + shape.end.x) / 2,
                  y: (shape.start.y + shape.end.y) / 2,
                },
                radius:
                  shape.radius +
                  Math.hypot(shape.end.x - shape.start.x, shape.end.y - shape.start.y) / 2,
              };
        charge(bores.length + last - first + 1);
        if (
          bores.some(
            (bore) =>
              bore.first <= last &&
              bore.last >= first &&
              Math.hypot(bore.centre.x - envelope.centre.x, bore.centre.y - envelope.centre.y) <=
                bore.radius + envelope.radius + separationMm,
          )
        )
          return inconclusive('drill bores overlap within the same span.');
        bores.push({ centre: envelope.centre, radius: envelope.radius, first, last });
        const nodes: number[] = [];
        for (let layerNumber = first; layerNumber <= last; layerNumber++) {
          nodes.push(
            ...contacts(islandsByLayer.get(layerNumber) ?? [], envelope.centre, envelope.radius),
          );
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
  return findings;
}
