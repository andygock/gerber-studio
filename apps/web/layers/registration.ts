import {
  boundaryEdges,
  contourContains,
  distanceToEdge,
  type GeometryDocument,
  shapeContours,
} from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';
import type { Layer } from './order';

type Operation = NonNullable<GeometryDocument['sourceOperations']>[number];
type Span = readonly [number, number];

interface Bore {
  readonly point: PointMm;
  readonly diameter: number;
  readonly span: Span;
  readonly layer: Layer;
}

// Two inputs may each carry up to 0.5 µm of image-processing deviation (§4.14).
const toleranceMm = 0.001;
const workLimit = 2_000_000;

function fileFunction(layer: Layer): readonly string[] {
  return layer.attributes['.FileFunction'] ?? [];
}

function layerNumber(field: string | undefined): number | undefined {
  const number = Number(field);
  return field && /^\d+$/.test(field) && number > 0 && number <= 2147483647 ? number : undefined;
}

function drillSpan(layer: Layer): Span | undefined {
  const [, a, b] = fileFunction(layer);
  const left = layerNumber(a),
    right = layerNumber(b);
  return left && right && left !== right
    ? [Math.min(left, right), Math.max(left, right)]
    : undefined;
}

function originalOperations(layer: Layer): readonly Operation[] | undefined {
  if (
    layer.state === 'ready' &&
    !layer.artworkEdited &&
    !layer.geometry?.negativeImage &&
    layer.attributes['.FilePolarity']?.[0] === 'Positive'
  )
    return layer.geometry?.sourceOperations;
}

function frame(layer: Layer): string | undefined {
  const fields = layer.attributes['.SameCoordinates'];
  if (fields && fields.length <= 1) return fields[0] ?? '';
}

function sameFrame(a: Layer, b: Layer): boolean {
  const first = frame(a);
  return first !== undefined && first === frame(b);
}

function identifier(operation: Operation): string | undefined {
  const [ref, pin] = operation.metadata.objectAttributes['.P'] ?? [];
  return ref && pin ? JSON.stringify([ref, pin]) : undefined;
}

function isBackdrill(operation: Operation): boolean {
  return operation.metadata.apertureAttributes['.AperFunction']?.[0] === 'BackDrill';
}

function bore(layer: Layer, span: Span, operation: Operation): Bore | undefined {
  const { shape, polarity, metadata } = operation;
  if (
    polarity === 'dark' &&
    metadata.flash &&
    shape.kind === 'circle' &&
    shape.radius > 0 &&
    metadata.definition?.template === 'C' &&
    metadata.definition.modifiers.length === 1
  )
    return { point: shape.centre, diameter: shape.radius * 2, span, layer };
}

// Scope each pin comparison by copper number and reference/pin, and each bore by a physical XY cell.
// A shared work budget also bounds comparisons when many declarations use identical identifiers.
export function validateGerberRegistration(layers: readonly Layer[]): string[] {
  const gerber = layers.filter((layer) => layer.sourceFormat !== 'svg');
  const copper = new Map<number, Layer[]>();
  const pins = new Map<Layer, Map<string, Operation[]>>();
  const plated = new Map<string, Bore[]>();
  const platedFrames = new Set<string>();
  const findings: string[] = [];
  let work = 0;
  let hasPlated = false;
  let incompletePlated = false;

  function charge(units: number) {
    work += units;
    if (work > workLimit)
      throw new Error('the registration check reached its geometry work limit.');
  }

  function inconclusive(layer: Layer, reason: string) {
    findings.push(`Registration inconclusive: ${layer.displayName} ${reason}`);
  }

  function matchesPad(point: PointMm, operation: Operation): boolean | undefined {
    const { metadata, polarity, shape } = operation;
    const role = metadata.apertureAttributes['.AperFunction']?.[0] ?? '';
    if (
      polarity !== 'dark' ||
      !metadata.flash ||
      ['ViaPad', 'WasherPad', 'EtchedComponent', 'ViaDrill'].includes(role)
    )
      return undefined;
    if (
      Math.hypot(point.x - metadata.flash.origin.x, point.y - metadata.flash.origin.y) <=
      toleranceMm
    )
      return true;
    const contours = shapeContours(shape);
    let count = 0;
    for (const contour of contours) {
      charge(contour.kind === 'circle' ? 1 : contour.vertices.length);
      if (boundaryEdges(contour).some((edge) => distanceToEdge(point, edge) <= toleranceMm))
        return undefined;
      if (contourContains(contour, point)) count++;
    }
    return count % 2 === 1;
  }

  function checkMissingOperations(layer: Layer, operations: readonly Operation[], role: string) {
    if (!layer.objectMetadata?.length) return;
    charge(layer.objectMetadata.length + operations.length);
    const published = new Set(operations.map(({ metadata }) => metadata.span.startOffset));
    if (
      layer.objectMetadata.some(
        (metadata) =>
          metadata.apertureAttributes['.AperFunction']?.[0] === role &&
          !published.has(metadata.span.startOffset),
      )
    )
      inconclusive(layer, `has a ${role} declaration without usable plotted geometry.`);
  }

  try {
    charge(gerber.length);
    for (const layer of gerber) {
      const [role, value] = fileFunction(layer);
      if (role === 'Copper' && value?.startsWith('L')) {
        const number = layerNumber(value.slice(1));
        if (number !== undefined) {
          const group = copper.get(number) ?? [];
          group.push(layer);
          copper.set(number, group);
        }
      } else if (role === 'Plated') {
        hasPlated = true;
        const id = frame(layer);
        if (id !== undefined) platedFrames.add(id);
        const operations = originalOperations(layer),
          span = drillSpan(layer);
        if (!operations || !span) incompletePlated = true;
        else {
          charge(operations.length);
          for (const operation of operations) {
            if (isBackdrill(operation)) {
              findings.push(
                `Registration mismatch: ${layer.displayName} declares a backdrill in a plated drill file.`,
              );
              continue;
            }
            const candidate = bore(layer, span, operation);
            if (!candidate) {
              incompletePlated = true;
              continue;
            }
            const key = `${Math.floor(candidate.point.x / toleranceMm)},${Math.floor(candidate.point.y / toleranceMm)}`;
            const cell = plated.get(key) ?? [];
            cell.push(candidate);
            plated.set(key, cell);
          }
        }
      }
    }

    for (const layer of gerber) {
      const [role, value] = fileFunction(layer);
      if (role === 'Component') {
        const operations = originalOperations(layer);
        const number = value?.startsWith('L') ? layerNumber(value.slice(1)) : undefined;
        const targets = number === undefined ? undefined : copper.get(number);
        const target = targets?.length === 1 ? targets[0] : undefined;
        const copperOperations = target ? originalOperations(target) : undefined;
        if (!operations || !target || !copperOperations || !sameFrame(layer, target)) {
          inconclusive(
            layer,
            `needs original pin and copper data with matching coordinates on ${value ?? 'its referenced layer'}.`,
          );
          continue;
        }
        let pads = pins.get(target);
        if (!pads) {
          pads = new Map();
          charge(copperOperations.length);
          for (const operation of copperOperations) {
            const id = identifier(operation);
            if (!id) continue;
            const group = pads.get(id) ?? [];
            group.push(operation);
            pads.set(id, group);
          }
          pins.set(target, pads);
        }

        checkMissingOperations(layer, operations, 'ComponentPin');
        charge(operations.length);
        for (const operation of operations) {
          const { metadata, polarity } = operation;
          if (metadata.apertureAttributes['.AperFunction']?.[0] !== 'ComponentPin') continue;
          const id = identifier(operation);
          const location = `at line ${metadata.span.startLine}`;
          const point = metadata.flash?.origin;
          if (!id || !point || polarity !== 'dark') {
            inconclusive(layer, `has an unverified component pin marker ${location}.`);
            continue;
          }
          const [ref, pin] = metadata.objectAttributes['.P'] ?? [];
          const candidates = pads.get(id) ?? [];
          charge(candidates.length);
          let ambiguous = false;
          const matches = candidates.some((candidate) => {
            const result = matchesPad(point, candidate);
            ambiguous ||= result === undefined;
            return result === true;
          });
          if (matches) continue;
          if (ambiguous || !candidates.length)
            inconclusive(
              layer,
              `cannot verify the copper pad for ${ref} pin ${pin} on ${value} ${location}.`,
            );
          else
            findings.push(
              `Registration mismatch: ${ref} pin ${pin} falls outside its declared pads on copper ${value} (${layer.displayName}, line ${metadata.span.startLine}).`,
            );
        }
      } else if (role === 'NonPlated') {
        const operations = originalOperations(layer);
        const span = drillSpan(layer);
        if (!operations) {
          inconclusive(layer, 'needs original drill data to check for backdrill registration.');
          continue;
        }
        checkMissingOperations(layer, operations, 'BackDrill');
        charge(operations.length);
        for (const operation of operations) {
          if (!isBackdrill(operation)) continue;
          const drill = span && bore(layer, span, operation);
          const line = `line ${operation.metadata.span.startLine}`;
          if (!drill || !hasPlated) {
            inconclusive(
              layer,
              `cannot verify the circular backdrill and its plated bore at ${line}.`,
            );
            continue;
          }
          const x = Math.floor(drill.point.x / toleranceMm),
            y = Math.floor(drill.point.y / toleranceMm);
          const hits: Bore[] = [];
          for (let dx = -1; dx <= 1; dx++)
            for (let dy = -1; dy <= 1; dy++) {
              const candidates = plated.get(`${x + dx},${y + dy}`) ?? [];
              charge(candidates.length);
              for (const candidate of candidates)
                if (
                  Math.hypot(
                    candidate.point.x - drill.point.x,
                    candidate.point.y - drill.point.y,
                  ) <= toleranceMm
                )
                  hits.push(candidate);
            }
          const aligned = hits.filter((candidate) => sameFrame(layer, candidate.layer));
          const containing = aligned.filter(
            ({ span: [first, last] }) =>
              first <= drill.span[0] &&
              last >= drill.span[1] &&
              (first !== drill.span[0] || last !== drill.span[1]),
          );
          const matches = containing.filter(
            (candidate) => Math.abs(candidate.diameter - drill.diameter) <= toleranceMm,
          );
          if (matches.length === 1) continue;
          const id = frame(layer);
          if (
            matches.length > 1 ||
            incompletePlated ||
            id === undefined ||
            !platedFrames.has(id) ||
            aligned.length < hits.length
          ) {
            inconclusive(
              layer,
              `cannot identify one plated bore with verified coordinates for the backdrill at ${line}.`,
            );
          } else {
            const reason = !aligned.length
              ? 'has no plated bore at this position'
              : !containing.length
                ? 'does not occupy a proper sub-span of the plated bore'
                : 'nominal diameter differs from the plated bore';
            findings.push(
              `Registration mismatch: ${layer.displayName} backdrill at ${line} ${reason}.`,
            );
          }
        }
      }
    }
  } catch (error) {
    findings.push(
      `Registration inconclusive: ${error instanceof Error ? error.message : 'the geometry could not be checked.'}`,
    );
  }
  return findings;
}
