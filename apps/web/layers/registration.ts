import {
  boundaryEdges,
  boundsQuery,
  type Contour,
  contourBounds,
  contourContains,
  distanceToEdge,
  type GeometryDocument,
  resolveExposures,
  type Shape,
  shapeContours,
  unionBounds,
} from '@gerber-studio/geometry';
import { isMixedDrawingDiagnostic } from '@gerber-studio/gerber-interpreter';
import type { BoundsMm, ObjectAttributeSnapshot, PointMm } from '@gerber-studio/shared';
import { closestEdges } from '../viewer/clearance';
import type { Layer } from './order';
import { compareProfileBoundaries } from './profile-boundaries';

type Operation = NonNullable<GeometryDocument['sourceOperations']>[number];
type Span = readonly [number, number];
type Disk = Extract<Contour, { kind: 'circle' }>;
type Rectangle = Extract<Shape, { kind: 'rectangle' }>;

interface Bore {
  readonly point: PointMm;
  readonly diameter: number;
  readonly span: Span;
  readonly layer: Layer;
}

interface PinPair {
  readonly marker: PointMm;
  readonly pad: PointMm;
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

const isProfileObject = ({ apertureAttributes }: ObjectAttributeSnapshot): boolean =>
  apertureAttributes['.AperFunction']?.[0] === 'Profile';

function identifier(operation: Operation): string | undefined {
  const [ref, pin] = operation.metadata.objectAttributes['.P'] ?? [];
  return ref && pin ? JSON.stringify([ref, pin]) : undefined;
}

function isBackdrill(operation: Operation): boolean {
  return operation.metadata.apertureAttributes['.AperFunction']?.[0] === 'BackDrill';
}

function circularBoundary(shape: Shape): Disk | undefined {
  if (shape.kind === 'circle') return { ...shape, depth: 0 };
  if (shape.kind === 'compound' && !shape.approximated && shape.contours.length === 1) {
    const contour = shape.contours[0];
    if (contour?.kind === 'circle' && !contour.approximated && contour.depth === 0) return contour;
  }
}

function bore(layer: Layer, span: Span, operation: Operation): Bore | undefined {
  const { shape, polarity, metadata } = operation;
  const disk = circularBoundary(shape);
  if (
    polarity === 'dark' &&
    metadata.flash &&
    disk &&
    disk.radius > 0 &&
    metadata.definition?.template === 'C' &&
    metadata.definition.modifiers.length === 1
  )
    return { point: disk.centre, diameter: disk.radius * 2, span, layer };
}

function fittedOrientation(pairs: readonly PinPair[]): string | undefined {
  const first = pairs[0];
  if (
    !first ||
    pairs.length < 3 ||
    !pairs.some(({ marker, pad }) => Math.hypot(marker.x - pad.x, marker.y - pad.y) > toleranceMm)
  )
    return;
  const second = pairs.find(
    ({ marker }) =>
      Math.hypot(marker.x - first.marker.x, marker.y - first.marker.y) > 4 * toleranceMm,
  );
  if (!second) return;
  const dx = second.marker.x - first.marker.x;
  const dy = second.marker.y - first.marker.y;
  const length = Math.hypot(dx, dy);
  // At least one independent witness is needed to distinguish a reflection
  // from a rotation about a row of collinear pin markers.
  if (
    !pairs.some(
      ({ marker }) =>
        Math.abs((marker.x - first.marker.x) * dy - (marker.y - first.marker.y) * dx) >
        4 * toleranceMm * length,
    )
  )
    return;
  const padAngle = Math.atan2(second.pad.y - first.pad.y, second.pad.x - first.pad.x);
  for (const sign of [1, -1]) {
    const angle = padAngle - Math.atan2(dy, sign * dx);
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    if (
      pairs.every(({ marker, pad }) => {
        const x = sign * (marker.x - first.marker.x);
        const y = marker.y - first.marker.y;
        return (
          Math.hypot(
            x * cos - y * sin + first.pad.x - pad.x,
            x * sin + y * cos + first.pad.y - pad.y,
          ) <= toleranceMm
        );
      })
    )
      return sign < 0
        ? 'a reflection'
        : Math.hypot(sin, cos - 1) * length <= toleranceMm
          ? 'an origin offset'
          : 'a relative rotation';
  }
}

// Scope each pin comparison by copper number and reference/pin, and each bore by a physical XY cell.
// A shared work budget also bounds comparisons when many declarations use identical identifiers.
export function validateGerberRegistration(layers: readonly Layer[]): string[] {
  const findings: string[] = [];
  const gerber = layers.filter((layer) => {
    if (layer.sourceFormat === 'svg') return false;
    if (layer.diagnostics.some(isMixedDrawingDiagnostic)) {
      findings.push(
        `Registration inconclusive: ${layer.displayName} contains declared drawing elements.`,
      );
      return false;
    }
    if (!layer.diagnostics.some(({ code }) => code === 'UNSUPPORTED_GEOMETRY')) return true;
    findings.push(
      `Registration inconclusive: ${layer.displayName} contains skipped Gerber commands.`,
    );
    return false;
  });
  const copper = new Map<number, Layer[]>();
  const placements = new Map<string, Layer>();
  const pins = new Map<Layer, Map<string, Operation[]>>();
  const plated = new Map<string, Bore[]>();
  const platedFrames = new Set<string>();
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
    const origin = metadata.flash?.origin ?? metadata.blockFlashOrigin;
    if (
      polarity !== 'dark' ||
      !origin ||
      ['ViaPad', 'WasherPad', 'EtchedComponent', 'ViaDrill'].includes(role)
    )
      return undefined;
    if (Math.hypot(point.x - origin.x, point.y - origin.y) <= toleranceMm) return true;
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

  function checkProfile() {
    const profiles = gerber.filter((layer) => fileFunction(layer)[0] === 'Profile');
    const replicas = gerber.filter((layer) => {
      if (fileFunction(layer)[0] === 'Profile') return false;
      if (layer.geometry?.gerberProfilePaths?.length) return true;
      const metadata = layer.objectMetadata;
      const operations = layer.geometry?.sourceOperations;
      charge((metadata?.length ?? 0) + (operations?.length ?? 0));
      return (
        metadata?.some(isProfileObject) || operations?.some((op) => isProfileObject(op.metadata))
      );
    });
    const profile = profiles.length === 1 ? profiles[0] : undefined;
    if (!profile) {
      for (const layer of replicas)
        inconclusive(
          layer,
          'needs a single separate machine-readable profile to verify its replica.',
        );
      return;
    }
    const geometry = profile.geometry;
    const paths = geometry?.gerberProfilePaths;
    const operations = originalOperations(profile);
    if (
      !operations ||
      !geometry ||
      !paths?.length ||
      operations.some(({ metadata }) => metadata.flash || metadata.blockFlashOrigin) ||
      profile.diagnostics.some(
        ({ code }) => code === 'MANUFACTURING_PATH' || code === 'ARC_CLEARANCE_UNCERTAIN',
      )
    ) {
      inconclusive(profile, 'needs original, valid centrelines to verify board containment.');
      return;
    }
    // For a pure region profile, LP controls which regions fill or cut material.
    // Drawn profiles use their closed tool centrelines, including zero-width paths.
    const regionOnly =
      operations.length === paths.length &&
      operations.every(({ metadata }) => metadata.aperture === null);
    const mixedProfile =
      !regionOnly && operations.some(({ metadata }) => metadata.aperture === null);
    const contours = regionOnly
      ? geometry.contours
      : paths.map((vertices): Contour => ({ kind: 'path', depth: 0, vertices }));
    charge(
      contours.reduce(
        (sum, contour) => sum + (contour.kind === 'circle' ? 1 : contour.vertices.length),
        0,
      ),
    );
    const edges = contours.flatMap(boundaryEdges);
    const bounds = unionBounds(contours.map(contourBounds));
    if (!bounds) {
      inconclusive(profile, 'has no board material enclosed by its profile regions.');
      return;
    }
    for (const layer of replicas) {
      if (!sameFrame(layer, profile)) {
        inconclusive(layer, `has no matching coordinate declaration for ${profile.displayName}.`);
        continue;
      }
      const image = layer.geometry;
      const copyPaths = image?.gerberProfilePaths;
      if (
        layer.state !== 'ready' ||
        layer.artworkEdited ||
        !image?.sourceOperations ||
        image.negativeImage ||
        !copyPaths?.length ||
        [layer, profile].some((item) =>
          item.diagnostics.some(({ code }) =>
            [
              'MANUFACTURING_PATH',
              'ARC_CLEARANCE_UNCERTAIN',
              'ARC_ROUNDING',
              'ARC_QUADRANT_ROUNDING',
            ].includes(code),
          ),
        )
      ) {
        inconclusive(
          layer,
          `needs original, valid profile paths to compare with ${profile.displayName}.`,
        );
        continue;
      }
      charge(image.sourceOperations.length + (layer.objectMetadata?.length ?? 0));
      const labelled = image.sourceOperations.filter(({ metadata }) => isProfileObject(metadata));
      if (labelled.some(({ metadata }) => metadata.flash || metadata.blockFlashOrigin)) {
        inconclusive(
          layer,
          'uses flashes where the profile replica requires closed paths or regions.',
        );
        continue;
      }
      // Read only labelled exposures when composing region replicas. Unrelated material can
      // fill holes in the full layer. Drawn outlines describe the profile at the tool centre.
      const hasDraws =
        labelled.some(({ metadata }) => metadata.aperture !== null) ||
        layer.objectMetadata?.some(
          (metadata) => metadata.aperture !== null && isProfileObject(metadata),
        );
      if (
        mixedProfile ||
        (hasDraws && labelled.some(({ metadata }) => metadata.aperture === null))
      ) {
        inconclusive(
          layer,
          'needs separate region polarity and tool centrelines to verify a mixed profile.',
        );
        continue;
      }
      const regions =
        labelled.length && !hasDraws
          ? resolveExposures(labelled, workLimit, undefined, {
              maxVertices: Math.max(1, workLimit - work),
            })
          : undefined;
      const copyContours =
        regions?.contours ??
        copyPaths.map((vertices): Contour => ({ kind: 'path', depth: 0, vertices }));
      const uncertainty =
        (regionOnly && geometry.approximated ? geometry.toleranceMm : 0) +
        (regions?.approximated ? regions.toleranceMm : 0);
      const comparison = compareProfileBoundaries(
        contours,
        copyContours,
        toleranceMm,
        uncertainty,
        charge,
      );
      if (comparison === 'mismatch')
        findings.push(
          `Registration mismatch: ${layer.displayName} profile replica differs from ${profile.displayName}.`,
        );
      else if (comparison === 'inconclusive')
        inconclusive(
          layer,
          `has a profile replica that cannot be matched within the registration tolerance for ${profile.displayName}.`,
        );
    }
    for (const layer of gerber) {
      const [role] = fileFunction(layer);
      if (!role || !/^(Copper|Plated|NonPlated|Component|Soldermask|Legend|Paste)$/.test(role))
        continue;
      const artwork = layer.boundsMm;
      if (layer.state !== 'ready' || layer.artworkEdited) continue;
      if (!sameFrame(layer, profile)) {
        if (!replicas.includes(layer))
          inconclusive(layer, `has no matching coordinate declaration for ${profile.displayName}.`);
        continue;
      }
      if (
        artwork &&
        (artwork.max.x < bounds.min.x - toleranceMm ||
          artwork.min.x > bounds.max.x + toleranceMm ||
          artwork.max.y < bounds.min.y - toleranceMm ||
          artwork.min.y > bounds.max.y + toleranceMm)
      ) {
        findings.push(
          `Registration mismatch: ${layer.displayName} lies outside ${profile.displayName}.`,
        );
        continue;
      }
      if (role !== 'Plated' && role !== 'NonPlated' && role !== 'Component') continue;
      const operations = originalOperations(layer) ?? [];
      charge(operations.length);
      for (const { metadata, polarity, shape } of operations) {
        const point = metadata.flash?.origin;
        const kind = metadata.apertureAttributes['.AperFunction']?.[0];
        if (!point || polarity !== 'dark' || (role === 'Component' && kind !== 'ComponentPin'))
          continue;
        if (role !== 'Component' && shape.kind !== 'circle') continue;
        charge(2 * edges.length);
        const clearance =
          toleranceMm + (role !== 'Component' && shape.kind === 'circle' ? shape.radius : 0);
        if (edges.some((edge) => distanceToEdge(point, edge) <= clearance)) continue;
        const nesting = contours.reduce(
          (n, contour) => n + Number(contourContains(contour, point)),
          0,
        );
        if (nesting % 2 === 0)
          findings.push(
            `Registration mismatch: ${layer.displayName} flash at line ${metadata.span.startLine} lies outside board material defined by ${profile.displayName}.`,
          );
      }
    }
  }

  function surfaceProbe(layer: Layer | undefined, polarity: 'Positive' | 'Negative') {
    const image = layer?.geometry;
    if (
      !image ||
      layer.state !== 'ready' ||
      layer.artworkEdited ||
      image.negativeImage ||
      layer.attributes['.FilePolarity']?.[0] !== polarity
    )
      return;
    const margin = toleranceMm + (image.approximated ? image.toleranceMm : 0);
    const edges = image.contours.map((contour) => {
      charge(contour.kind === 'circle' ? 1 : contour.vertices.length);
      return boundaryEdges(contour);
    });
    const query = boundsQuery(image.contours.map(contourBounds), margin);
    const rectangleEdges = ({ min, max }: BoundsMm) =>
      boundaryEdges({
        kind: 'path',
        depth: 0,
        vertices: [
          [min.x, min.y, 0],
          [max.x, min.y, 0],
          [max.x, max.y, 0],
          [min.x, max.y, 0],
        ],
      });
    return (pad: Disk | Rectangle) => {
      let inside = false;
      let partial = false;
      let uncertain = false;
      const bounds =
        pad.kind === 'circle'
          ? contourBounds(pad)
          : {
              min: { x: pad.centre.x - pad.width / 2, y: pad.centre.y - pad.height / 2 },
              max: { x: pad.centre.x + pad.width / 2, y: pad.centre.y + pad.height / 2 },
            };
      const inset = {
        min: { x: bounds.min.x + margin, y: bounds.min.y + margin },
        max: { x: bounds.max.x - margin, y: bounds.max.y - margin },
      };
      const outerRim = pad.kind === 'rectangle' ? rectangleEdges(bounds) : [];
      const innerRim =
        pad.kind === 'rectangle' && inset.min.x < inset.max.x && inset.min.y < inset.max.y
          ? rectangleEdges(inset)
          : [];
      // An image boundary that enters the pad proves partial coverage. When
      // the boundary stays clear of the pad, the centre determines coverage.
      query(bounds, edges.length, (i) => {
        const contour = image.contours[i];
        const rim = edges[i];
        if (!contour || !rim) return false;
        charge((2 + innerRim.length + outerRim.length) * rim.length + 1);
        inside = inside !== contourContains(contour, pad.centre);
        if (pad.kind === 'circle') {
          for (const edge of rim) {
            const distance = distanceToEdge(pad.centre, edge);
            partial ||= distance < pad.radius - margin;
            uncertain ||= distance <= pad.radius + margin;
          }
        } else {
          for (const edge of rim) {
            const { x, y } = edge.start;
            partial ||=
              innerRim.length > 0 &&
              ((x >= inset.min.x && x <= inset.max.x && y >= inset.min.y && y <= inset.max.y) ||
                innerRim.some((side) => closestEdges(side, edge).distance <= 1e-9));
            uncertain ||= outerRim.some((side) => closestEdges(side, edge).distance <= margin);
          }
        }
        return partial;
      });
      if (partial) return 'partial';
      if (uncertain) return 'uncertain';
      return inside ? 'inside' : 'outside';
    };
  }

  function checkSurfaceRegistration() {
    for (const side of ['Top', 'Bot']) {
      const copper = gerber.filter((layer) => {
        const [role, , face] = fileFunction(layer);
        return role === 'Copper' && face === side;
      });
      const face = copper.length === 1 ? copper[0] : undefined;
      const operands = face && originalOperations(face);
      // Clear copper commands can remove some of the declared pad footprint.
      if (!face || !operands || operands.some(({ polarity }) => polarity === 'clear')) continue;
      const surface = (role: string) => {
        const matches = gerber.filter((layer) => {
          const [kind, faceName, index] = fileFunction(layer);
          return kind === role && faceName === side && (index === undefined || Number(index) === 1);
        });
        const layer = matches.length === 1 ? matches[0] : undefined;
        return layer && sameFrame(face, layer) ? layer : undefined;
      };
      const mask = surface('Soldermask');
      const legend = surface('Legend');
      const openings = surfaceProbe(mask, 'Negative');
      const markings = surfaceProbe(legend, 'Positive');
      if (!openings && !markings) continue;
      charge(operands.length);
      for (const { metadata, shape } of operands) {
        const [functionName, definition] = metadata.apertureAttributes['.AperFunction'] ?? [];
        if (
          (functionName !== 'SMDPad' && functionName !== 'BGAPad') ||
          (definition !== 'CuDef' && definition !== 'SMDef') ||
          !metadata.flash
        )
          continue;
        const pad = shape.kind === 'rectangle' ? shape : circularBoundary(shape);
        if (!pad || (pad.kind === 'circle' && !pad.radius)) continue;
        const [ref, pin] = metadata.objectAttributes['.P'] ?? [];
        const label = ref && pin ? `${ref} pin ${pin}` : `pad at line ${metadata.span.startLine}`;
        const exposure = openings?.(pad);
        if (mask && exposure === 'uncertain')
          inconclusive(
            mask,
            `has a boundary within the registration tolerance of ${label} on ${face.displayName}.`,
          );
        else if (
          mask &&
          exposure &&
          (definition === 'CuDef' ? exposure !== 'inside' : exposure !== 'partial')
        )
          findings.push(
            `Registration mismatch: ${mask.displayName} does not expose the declared ${definition} footprint for ${label} on ${face.displayName}.`,
          );
        if (legend && markings && definition === 'CuDef') {
          const coverage = markings(pad);
          if (coverage === 'uncertain')
            inconclusive(
              legend,
              `has a boundary within the registration tolerance of ${label} on ${face.displayName}.`,
            );
          else if (coverage !== 'outside')
            findings.push(
              `Registration mismatch: ${legend.displayName} overlaps ${label} on ${face.displayName}.`,
            );
        }
      }
    }
  }

  try {
    charge(gerber.length);
    checkProfile();
    checkSurfaceRegistration();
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
        if (!operations || !target || !copperOperations) {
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

        const declared = sameFrame(layer, target);
        if (!declared)
          inconclusive(layer, `needs a matching coordinate declaration for copper ${value}.`);
        else checkMissingOperations(layer, operations, 'ComponentPin');
        const pairs = new Map<string, PinPair | null>();
        let outsidePad = false;
        charge(operations.length);
        for (const operation of operations) {
          const { metadata, polarity } = operation;
          const functionName = metadata.apertureAttributes['.AperFunction']?.[0];
          const reference = metadata.objectAttributes['.C']?.[0];
          if (functionName === 'ComponentMain' && reference && declared) {
            const prior = placements.get(reference);
            if (prior && prior !== layer)
              findings.push(
                `Registration mismatch: ${reference} is placed on both ${prior.displayName} and ${layer.displayName} (line ${metadata.span.startLine}).`,
              );
            placements.set(reference, layer);
          }
          if (functionName !== 'ComponentPin') continue;
          const id = identifier(operation);
          const location = `at line ${metadata.span.startLine}`;
          const point = metadata.flash?.origin;
          if (!id || !point || polarity !== 'dark') {
            if (declared)
              inconclusive(layer, `has an unverified component pin marker ${location}.`);
            continue;
          }
          const [ref, pin] = metadata.objectAttributes['.P'] ?? [];
          const candidates = pads.get(id) ?? [];
          charge(candidates.length);
          const markerNet = metadata.objectAttributes['.N'];
          const markerFunction = metadata.objectAttributes['.P']?.[2];
          if (
            declared &&
            candidates.some(({ metadata: pad }) => {
              const nets = pad.objectAttributes['.N'];
              const fn = pad.objectAttributes['.P']?.[2];
              return (
                (markerNet?.length === 1 && nets?.length === 1 && markerNet[0] !== nets[0]) ||
                (markerFunction && fn && markerFunction !== fn)
              );
            })
          )
            findings.push(
              `Registration mismatch: ${ref} pin ${pin} has conflicting electrical attributes on ${layer.displayName} and copper ${value} (${location}).`,
            );
          let ambiguous = false;
          const matches = candidates.some((candidate) => {
            const result = matchesPad(point, candidate);
            ambiguous ||= result === undefined;
            return result === true;
          });
          const sole = candidates.length === 1 ? candidates[0]?.metadata : undefined;
          const pad = sole?.flash?.origin ?? sole?.blockFlashOrigin;
          if (pad && !ambiguous) {
            outsidePad ||= !matches;
            pairs.set(id, pairs.has(id) ? null : { marker: point, pad });
          }
          if (!declared) continue;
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
        const fit =
          outsidePad &&
          fittedOrientation([...pairs.values()].flatMap((pair) => (pair ? [pair] : [])));
        if (fit)
          findings.push(
            `Registration evidence: pin references on ${layer.displayName} and copper ${value} are consistent with ${fit}.`,
          );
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
