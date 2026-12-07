import {
  boundaryEdges,
  boundsQuery,
  type Contour,
  contourArea,
  contourBounds,
  contourContains,
  DEFAULT_TOLERANCE_MM,
  distanceToEdge,
  edgePoint,
  GEOMETRY_GRID_MM,
  type GeometryDocument,
  profileRings,
  resolveExposures,
  type Shape,
  selectionItems,
  shapeBounds,
  shapeContours,
  tessellate,
  unionBounds,
} from '@gerber-studio/geometry';
import { isMixedDrawingDiagnostic } from '@gerber-studio/gerber-interpreter';
import type { BoundsMm, ObjectAttributeSnapshot, PointMm } from '@gerber-studio/shared';
import { gerberBoundaryKey } from '../artwork/gerber-anchors';
import { closestEdges } from '../viewer/clearance';
import type { Layer } from './order';
import { compareProfileBoundaries } from './profile-boundaries';

type Operation = NonNullable<GeometryDocument['sourceOperations']>[number];
type Span = readonly [number, number];
type Disk = Extract<Contour, { kind: 'circle' }>;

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

function mixedProfileContours(
  paths: NonNullable<GeometryDocument['gerberProfilePaths']>,
  operations: readonly Operation[],
  charge: (work: number) => void,
): readonly Contour[] | undefined {
  type Region = { order: number; dark: boolean; split: boolean };
  type Material = { material: boolean; order: number };
  type Path = Extract<Contour, { kind: 'path' }>;
  const regions = new Map<string, Region>();
  function ringsFor(vertices: Path['vertices']) {
    charge(vertices.length);
    const rings = profileRings(vertices);
    if (!rings) return;
    const contours = rings.map((ring): Path => ({ kind: 'path', vertices: ring, depth: 0 }));
    const keys = contours.map(gerberBoundaryKey);
    if (!keys.includes(null)) return { contours, key: JSON.stringify(keys.sort()) };
  }
  for (const [order, { metadata, shape, polarity }] of operations.entries()) {
    if (metadata.aperture !== null) continue;
    if (shape.kind !== 'region') return;
    for (const vertices of shape.contours) {
      const rings = ringsFor(vertices);
      if (!rings || regions.has(rings.key)) return;
      regions.set(rings.key, {
        order,
        dark: polarity === 'dark',
        split: rings.contours.length > 1,
      });
    }
  }
  const entries: { contour: Path; region: Region | undefined; area: number }[] = [];
  for (const vertices of paths) {
    const rings = ringsFor(vertices);
    if (!rings) return;
    const region = regions.get(rings.key);
    regions.delete(rings.key);
    for (const contour of rings.contours)
      entries.push({ contour, region, area: contourArea(contour) });
  }
  if (regions.size) return;
  entries.sort((a, b) => b.area - a.area);
  const query = boundsQuery(
    entries.map(({ contour }) => contourBounds(contour)),
    0,
  );
  const outside = { material: false, depth: 0, order: -1 };
  const state: (Material & { depth: number; parent: number })[] = [];
  const contours: Contour[] = [];

  function cross(enclosing: Material, region: Region | undefined): Material {
    if (!region) return { material: !enclosing.material, order: enclosing.order };
    return region.order > enclosing.order
      ? { material: region.dark, order: region.order }
      : enclosing;
  }

  function insideSplitRegion(index: number, parent: number): Material {
    const ancestry = [index];
    for (let i = parent; i >= 0; i = state[i]?.parent ?? -1) {
      charge(1);
      ancestry.push(i);
    }
    ancestry.reverse();
    // Within a hole the region has no exposure. Replay the enclosing
    // boundaries with only the regions that cover this side of the loop.
    const active = new Map<Region, number>();
    for (const i of ancestry) {
      const region = entries[i]?.region;
      if (!region) continue;
      if (active.has(region)) active.delete(region);
      else active.set(region, i);
    }
    let inside: Material = outside;
    for (const i of ancestry) {
      const region = entries[i]?.region;
      if (!region || active.get(region) === i) inside = cross(inside, region);
    }
    return inside;
  }

  for (const [index, { contour, region }] of entries.entries()) {
    const first = contour.vertices[0];
    if (!first) return;
    const point = { x: first[0], y: first[1] };
    let parent = -1;
    query({ min: point, max: point }, index, (i) => {
      const loop = entries[i]?.contour;
      if (loop && i > parent) {
        charge(loop.vertices.length);
        if (contourContains(loop, point)) parent = i;
      }
      return false;
    });
    const enclosing = state[parent] ?? outside;
    // A closed tool path changes the material side at its centreline.
    // An explicit region sets that side by polarity unless a later region
    // already covers it, in which case it leaves no effective boundary.
    const inside = region?.split ? insideSplitRegion(index, parent) : cross(enclosing, region);
    const changesMaterial = inside.material !== enclosing.material;
    if (changesMaterial) contours.push({ ...contour, depth: enclosing.depth });
    state.push({
      ...inside,
      depth: enclosing.depth + Number(changesMaterial),
      parent,
    });
  }
  return contours;
}

export function originalBoardProfile(layer: Layer, charge: (work: number) => void) {
  const geometry = layer.geometry;
  const paths = geometry?.gerberProfilePaths;
  const operations = originalOperations(layer);
  if (
    !operations ||
    !geometry ||
    !paths?.length ||
    operations.some(({ metadata }) => metadata.flash || metadata.blockFlashOrigin) ||
    layer.diagnostics.some(
      ({ code }) => code === 'MANUFACTURING_PATH' || code === 'ARC_CLEARANCE_UNCERTAIN',
    )
  )
    return;
  // Filled regions already express material polarity. Closed tool paths
  // describe the board boundary at the centreline, regardless of tool width.
  const regionOnly =
    operations.length === paths.length &&
    operations.every(({ metadata }) => metadata.aperture === null);
  const mixed = !regionOnly && operations.some(({ metadata }) => metadata.aperture === null);
  const contours = regionOnly
    ? geometry.contours
    : mixed
      ? mixedProfileContours(paths, operations, charge)
      : paths.map((vertices): Contour => ({ kind: 'path', depth: 0, vertices }));
  const rounded = layer.diagnostics.some(
    ({ code }) => code === 'ARC_ROUNDING' || code === 'ARC_QUADRANT_ROUNDING',
  );
  return {
    geometry,
    contours,
    regionOnly,
    drawnOnly: !regionOnly && !mixed,
    rounded,
    uncertaintyMm: (regionOnly || mixed) && geometry.approximated ? geometry.toleranceMm : 0,
  };
}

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
    pairs.length < 2 ||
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
  const offsetX = first.pad.x - first.marker.x;
  const offsetY = first.pad.y - first.marker.y;
  if (
    pairs.every(
      ({ marker, pad }) =>
        Math.hypot(marker.x + offsetX - pad.x, marker.y + offsetY - pad.y) <= toleranceMm,
    )
  )
    return 'an origin offset';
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
  const padDx = second.pad.x - first.pad.x;
  const padDy = second.pad.y - first.pad.y;
  const scale = Math.hypot(padDx, padDy) / length;
  if (scale === 0) return;
  const padAngle = Math.atan2(padDy, padDx);
  const scaleDifference = Math.abs(scale - 1) * length;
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
            scale * (x * cos - y * sin) + first.pad.x - pad.x,
            scale * (x * sin + y * cos) + first.pad.y - pad.y,
          ) <= toleranceMm
        );
      })
    )
      return scaleDifference > toleranceMm
        ? sign < 0
          ? 'a reflection with a relative scale difference'
          : 'a relative scale difference'
        : sign < 0
          ? 'a reflection'
          : 'a relative rotation';
  }
}

// Scope each pin comparison by copper number and reference/pin, and each bore by a physical XY cell.
// A shared work budget also bounds comparisons when many declarations use identical identifiers.
export function validateGerberRegistration(layers: readonly Layer[]): string[] {
  const findings: string[] = [];
  const gerber = layers.filter((layer) => {
    if (layer.sourceFormat !== undefined && layer.sourceFormat !== 'gerber') return false;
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
  const pins = new Map<Layer, ReturnType<typeof pinRegistration>>();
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

  function pointInShape(point: PointMm, shape: Shape, margin: number): boolean | undefined {
    let count = 0;
    for (const contour of shapeContours(shape)) {
      charge(contour.kind === 'circle' ? 1 : contour.vertices.length);
      if (boundaryEdges(contour).some((edge) => distanceToEdge(point, edge) <= margin))
        return undefined;
      if (contourContains(contour, point)) count++;
    }
    return count % 2 === 1;
  }

  function pinRegistration(operations: readonly Operation[], uncertaintyMm: number) {
    charge(operations.length);
    const pads = new Map<string, { operation: Operation; index: number }[]>();
    const clears: { shape: Shape; index: number }[] = [];
    for (const [index, operation] of operations.entries()) {
      if (operation.polarity === 'clear') clears.push({ shape: operation.shape, index });
      const id = identifier(operation);
      if (!id) continue;
      const group = pads.get(id) ?? [];
      group.push({ operation, index });
      pads.set(id, group);
    }
    const margin = toleranceMm + uncertaintyMm;
    const nearClear = boundsQuery(
      clears.map(({ shape }) => shapeBounds(shape)),
      margin,
    );
    function hasLaterClear(
      after: number,
      bounds: BoundsMm,
      touches: (shape: Shape) => boolean,
    ): boolean {
      return nearClear(bounds, clears.length, (candidate) => {
        charge(1);
        const clear = clears[candidate];
        return !!clear && clear.index > after && touches(clear.shape);
      });
    }
    return { pads, hasLaterClear, lastClear: clears.at(-1)?.index ?? -1, margin };
  }

  function matchesPad(
    point: PointMm,
    { operation, index }: { operation: Operation; index: number },
    { hasLaterClear, lastClear, margin }: ReturnType<typeof pinRegistration>,
  ): boolean | undefined {
    const { metadata, polarity, shape } = operation;
    const role = metadata.apertureAttributes['.AperFunction']?.[0] ?? '';
    const origin = metadata.flash?.origin ?? metadata.blockFlashOrigin;
    if (
      polarity !== 'dark' ||
      !origin ||
      ['ViaPad', 'WasherPad', 'EtchedComponent', 'ViaDrill'].includes(role)
    )
      return undefined;
    const atOrigin = Math.hypot(point.x - origin.x, point.y - origin.y) <= toleranceMm;
    if (atOrigin && index >= lastClear) return true;
    const inside = pointInShape(point, shape, toleranceMm);
    if (!atOrigin && inside !== true) return inside;
    // Later clear material can invalidate the pin association. A later
    // unlabelled dark flash supplies material without restoring that association.
    if (
      hasLaterClear(
        index,
        { min: point, max: point },
        (clear) => pointInShape(point, clear, margin) !== false,
      ) ||
      // An annular pad's reference point can lie in its hole. If a later
      // clear can reach the annulus, the reference point alone is insufficient.
      (atOrigin && inside !== true && hasLaterClear(index, shapeBounds(shape), () => true))
    )
      return undefined;
    return true;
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
      for (const layer of gerber) {
        const operations = layer.geometry?.sourceOperations ?? [];
        if (fileFunction(layer)[0] !== 'Plated') continue;
        charge(operations.length);
        if (
          operations.some(
            ({ metadata }) =>
              metadata.apertureAttributes['.AperFunction']?.[0] === 'CastellatedDrill',
          )
        )
          inconclusive(layer, 'needs a separate board profile to verify castellated holes.');
      }
      return;
    }
    const board = originalBoardProfile(profile, charge);
    if (!board) {
      inconclusive(profile, 'needs original, valid centrelines to verify board containment.');
      return;
    }
    const { geometry, contours, regionOnly } = board;
    if (!contours) {
      inconclusive(
        profile,
        'has mixed profile boundaries whose region order could not be verified.',
      );
      return;
    }
    charge(
      contours.reduce(
        (sum, contour) => sum + (contour.kind === 'circle' ? 1 : contour.vertices.length),
        0,
      ),
    );
    const edges = contours.flatMap(boundaryEdges);
    const roundedProfile = board.rounded;
    const profileMargin = toleranceMm + board.uncertaintyMm;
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
      const mixedCopy = hasDraws && labelled.some(({ metadata }) => metadata.aperture === null);
      const regions =
        labelled.length && !hasDraws
          ? resolveExposures(labelled, workLimit, undefined, {
              maxVertices: Math.max(1, workLimit - work),
            })
          : undefined;
      const copyContours = mixedCopy
        ? mixedProfileContours(copyPaths, labelled, charge)
        : (regions?.contours ??
          copyPaths.map((vertices): Contour => ({ kind: 'path', depth: 0, vertices })));
      if (!copyContours) {
        inconclusive(
          layer,
          'has mixed profile boundaries whose region order could not be verified.',
        );
        continue;
      }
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
        if (kind === 'CastellatedDrill') {
          const disk = circularBoundary(shape);
          const line = `at line ${metadata.span.startLine}`;
          if (role !== 'Plated' || !point || polarity !== 'dark' || !disk || roundedProfile) {
            inconclusive(layer, `has no verifiable plated castellation and profile ${line}.`);
            continue;
          }
          charge(edges.length);
          let distance = Infinity;
          for (const edge of edges)
            distance = Math.min(distance, distanceToEdge(disk.centre, edge));
          // An open disk containing a regular profile edge point straddles
          // that edge. Tangency can move to either side within the error budget.
          if (distance > disk.radius + profileMargin)
            findings.push(
              `Registration mismatch: ${layer.displayName} castellated drill ${line} does not cross a board edge of ${profile.displayName}.`,
            );
          else if (distance >= disk.radius - profileMargin)
            inconclusive(
              layer,
              `has a castellated drill ${line} within tolerance of tangency to ${profile.displayName}.`,
            );
          continue;
        }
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

  type Coverage = 'inside' | 'outside' | 'partial' | 'uncertain';

  function originalSurface(layer: Layer | undefined) {
    if (
      !layer?.geometry ||
      layer.state !== 'ready' ||
      layer.artworkEdited ||
      layer.geometry.negativeImage
    )
      return;
    return layer.geometry;
  }

  function surfaceProbe(layer: Layer | undefined, material: 'present' | 'absent') {
    const image = originalSurface(layer);
    const polarity = layer?.attributes['.FilePolarity']?.[0];
    if (!image || (polarity !== 'Positive' && polarity !== 'Negative')) return;
    return footprintProbe(
      image.contours,
      material === 'present' ? polarity === 'Negative' : polarity === 'Positive',
      image.approximated ? toleranceMm + image.toleranceMm : toleranceMm,
    );
  }

  function footprintProbe(
    surfaceContours: readonly Contour[],
    complement: boolean,
    margin: number,
  ) {
    const edges = surfaceContours.map((contour) => {
      charge(contour.kind === 'circle' ? 1 : contour.vertices.length);
      return boundaryEdges(contour);
    });
    const query = boundsQuery(surfaceContours.map(contourBounds), margin);
    const classify = (inside: boolean): Coverage => (inside !== complement ? 'inside' : 'outside');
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
    function classifyGeneralPad(pad: Shape, sourceUncertainty: number): Coverage {
      const contours = shapeContours(pad);
      const bounds = unionBounds(contours.map(contourBounds));
      if (!bounds) return 'uncertain';
      const padEdges = contours.flatMap(boundaryEdges);
      const maskContours: Contour[] = [];
      const maskEdges: ReturnType<typeof boundaryEdges> = [];
      const padUncertainty = Math.max(
        sourceUncertainty,
        pad.kind === 'compound' && pad.approximated ? toleranceMm : 0,
      );
      const uncertainty = margin + padUncertainty;
      const extent = {
        min: { x: bounds.min.x - padUncertainty, y: bounds.min.y - padUncertainty },
        max: { x: bounds.max.x + padUncertainty, y: bounds.max.y + padUncertainty },
      };
      query(extent, edges.length, (i) => {
        const contour = surfaceContours[i];
        const rim = edges[i];
        if (contour && rim) {
          charge(rim.length);
          maskContours.push(contour);
          for (const edge of rim) maskEdges.push(edge);
        }
        return false;
      });
      charge(padEdges.length * maskEdges.length);
      const parity = (loops: readonly Contour[], point: PointMm) =>
        loops.reduce((inside, contour) => inside !== contourContains(contour, point), false);
      let inside = false;
      let outside = false;
      let uncertain = false;
      // A probe on the edge of one image establishes material on both sides of
      // that edge when the other boundary is farther away than the uncertainty.
      for (const edge of maskEdges) {
        for (const t of [0, 0.25, 0.5, 0.75]) {
          const point = edgePoint(edge, t);
          charge(padEdges.length + contours.length);
          if (
            !padEdges.some((side) => distanceToEdge(point, side) <= uncertainty) &&
            parity(contours, point)
          )
            return 'partial';
        }
      }
      for (const edge of padEdges) {
        uncertain ||= maskEdges.some((side) => closestEdges(edge, side).distance <= uncertainty);
        for (const t of [0, 0.25, 0.5, 0.75]) {
          const point = edgePoint(edge, t);
          charge(maskEdges.length + maskContours.length);
          if (maskEdges.some((side) => distanceToEdge(point, side) <= uncertainty)) continue;
          if (parity(maskContours, point)) inside = true;
          else outside = true;
        }
        if (inside && outside) return 'partial';
      }
      return uncertain || (!inside && !outside) ? 'uncertain' : classify(inside);
    }
    return (pad: Shape, uncertainty = 0): Coverage => {
      if ((pad.kind !== 'circle' && pad.kind !== 'rectangle') || uncertainty)
        return classifyGeneralPad(pad, uncertainty);
      let inside = false;
      let partial = false;
      let uncertain = false;
      const bounds =
        pad.kind === 'circle'
          ? contourBounds({ ...pad, depth: 0 })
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
        const contour = surfaceContours[i];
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
      return classify(inside);
    };
  }

  interface SurfacePad {
    readonly shape: Shape;
    readonly definition: 'CuDef' | 'SMDef';
    readonly label: string;
    readonly bounds: BoundsMm;
    readonly footprint: { readonly shape: Shape; readonly uncertaintyMm: number } | undefined;
  }

  function effectiveCopper(
    nominal: Shape,
    material: readonly Contour[],
    layerUncertainty: number,
  ): SurfacePad['footprint'] {
    if (!material.length) return;
    const nominalContours = shapeContours(nominal);
    const nativeUncertainty =
      nominal.kind === 'compound' && nominal.approximated
        ? Math.max(layerUncertainty, DEFAULT_TOLERANCE_MM)
        : 0;
    const curveAllowance = (contours: readonly Contour[]) =>
      contours.some((contour) => contour.kind === 'circle' || contour.vertices.some((v) => v[2]))
        ? DEFAULT_TOLERANCE_MM
        : 0;
    function subtract(cuts: readonly Contour[], cutUncertainty: number): GeometryDocument {
      const vertexBudget = workLimit - work;
      for (const contour of [...nominalContours, ...cuts])
        charge(tessellate(contour, DEFAULT_TOLERANCE_MM, workLimit - work).length);
      return resolveExposures(
        [
          { shape: nominal, polarity: 'dark' },
          {
            shape: { kind: 'compound', contours: cuts, approximated: cutUncertainty > 0 },
            polarity: 'clear',
          },
        ],
        2,
        undefined,
        { maxVertices: vertexBudget },
      );
    }
    // A ∩ B = A − (A − B). Restrict final copper to the declared pad
    // envelope without assigning ownership of later dark material to the pad.
    const missing = subtract(material, layerUncertainty);
    const rounding = GEOMETRY_GRID_MM * Math.SQRT2;
    const nominalCurves = curveAllowance(nominalContours);
    const missingUncertainty =
      nativeUncertainty +
      layerUncertainty +
      Math.max(nominalCurves, curveAllowance(material)) +
      rounding;
    if (!missing.contours.length) return { shape: nominal, uncertaintyMm: missingUncertainty };
    const effective = subtract(missing.contours, missingUncertainty);
    const uncertaintyMm =
      missingUncertainty + Math.max(nominalCurves, curveAllowance(missing.contours)) + rounding;
    return effective.contours.length
      ? { shape: { kind: 'compound', contours: effective.contours }, uncertaintyMm }
      : undefined;
  }

  function finiteComplement(image: GeometryDocument): GeometryDocument {
    const contours: Contour[] = [];
    const indexMap = new Map<number, number>();
    for (const [index, contour] of image.contours.entries()) {
      if (!contour.depth) continue;
      indexMap.set(index, contours.length);
      contours.push({ ...contour, depth: contour.depth - 1 });
    }
    const holes = contours.filter(({ depth }) => depth % 2 === 1).length;
    return {
      shapes: [],
      contours,
      boundsMm: unionBounds(contours.map(contourBounds)),
      components: contours.length - holes,
      holes,
      areaMm2: contours.reduce(
        (area, contour) => area + (contour.depth % 2 ? -1 : 1) * contourArea(contour),
        0,
      ),
      toleranceMm: image.toleranceMm,
      approximated: image.approximated,
      contourParents: [...indexMap.keys()].map((index) => {
        const parent = image.contourParents?.[index];
        return parent == null ? null : (indexMap.get(parent) ?? null);
      }),
    };
  }

  function checkPaste(
    paste: Layer | undefined,
    face: Layer,
    pads: readonly SurfacePad[],
    openings: ReturnType<typeof surfaceProbe>,
  ) {
    const image = originalSurface(paste);
    if (!paste || !image || !pads.length) return;
    const polarity = paste.attributes['.FilePolarity']?.[0];
    if (polarity !== 'Positive' && polarity !== 'Negative') return;
    if (image.holes && !image.contourParents) {
      inconclusive(paste, 'needs resolved paste component and hole ownership.');
      return;
    }
    charge(
      image.contours.reduce(
        (sum, contour) => sum + (contour.kind === 'circle' ? 1 : contour.vertices.length),
        0,
      ),
    );
    const query = boundsQuery(
      pads.map(({ bounds }) => bounds),
      toleranceMm,
    );
    // Complement only finite enclosed components. A negative image leaves
    // its exterior unbounded, so that exterior cannot identify a paste aperture.
    const finite = polarity === 'Negative' ? finiteComplement(image) : image;
    const uncertainty = image.approximated ? image.toleranceMm : 0;
    for (const { bounds, geometry } of selectionItems(finite)) {
      const material: Shape = {
        kind: 'compound',
        contours: geometry.contours,
        approximated: image.approximated,
      };
      const candidates: { pad: SurfacePad; coverage: Coverage }[] = [];
      query(bounds, pads.length, (index) => {
        const pad = pads[index];
        if (!pad) return false;
        const target = shapeContours(pad.shape);
        const outer = target[0];
        const pasteOuter = geometry.contours[0];
        const approximatePad = pad.shape.kind === 'compound' && pad.shape.approximated;
        const boundary =
          !approximatePad &&
          !image.approximated &&
          target.length === 1 &&
          geometry.contours.length === 1 &&
          outer &&
          pasteOuter &&
          gerberBoundaryKey(outer);
        const coverage =
          boundary && pasteOuter && boundary === gerberBoundaryKey(pasteOuter)
            ? 'inside'
            : footprintProbe(
                target,
                false,
                toleranceMm + (approximatePad ? toleranceMm : 0),
              )(material, uncertainty);
        if (coverage !== 'outside') candidates.push({ pad, coverage });
        return candidates.length > 1;
      });
      // Paste carries no pin association. Compare physical coverage only
      // where one declared footprint meets the paste component.
      if (candidates.length > 1) {
        inconclusive(paste, 'has a paste component that may serve more than one declared pad.');
        continue;
      }
      const [candidate] = candidates;
      if (!candidate) continue;
      const { pad, coverage: nominalCoverage } = candidate;
      const description = `${pad.label} on ${face.displayName}`;
      if (nominalCoverage === 'uncertain') {
        inconclusive(paste, `has paste within the boundary tolerance for ${description}.`);
        continue;
      }
      const { footprint } = pad;
      if (!footprint || (pad.definition === 'SMDef' && !openings)) {
        inconclusive(paste, `needs an effective ${pad.definition} footprint for ${description}.`);
        continue;
      }
      const copperCoverage =
        footprint.shape === pad.shape && !footprint.uncertaintyMm
          ? nominalCoverage
          : footprintProbe(
              shapeContours(footprint.shape),
              false,
              toleranceMm + footprint.uncertaintyMm,
            )(material, uncertainty);
      const maskCoverage =
        pad.definition === 'SMDef' ? openings?.(material, uncertainty) : undefined;
      if (
        copperCoverage === 'outside' ||
        copperCoverage === 'partial' ||
        maskCoverage === 'outside' ||
        maskCoverage === 'partial'
      )
        findings.push(
          `Registration advisory: ${paste.displayName} extends beyond the declared ${pad.definition} paste footprint for ${description}.`,
        );
      else if (copperCoverage === 'uncertain' || maskCoverage === 'uncertain')
        inconclusive(paste, `has paste within the boundary tolerance for ${description}.`);
    }
  }

  function checkSurfaceRegistration() {
    for (const side of ['Top', 'Bot']) {
      const copper = gerber.filter((layer) => {
        const [role, , face] = fileFunction(layer);
        return role === 'Copper' && face === side;
      });
      const face = copper.length === 1 ? copper[0] : undefined;
      const operands = face && originalOperations(face);
      const image = face?.geometry;
      if (!face || !operands || !image) continue;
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
      const paste = surface('Paste');
      const openings = surfaceProbe(mask, 'absent');
      const markings = surfaceProbe(legend, 'present');
      if (!openings && !markings && !paste) continue;
      charge(operands.length);
      const clears = operands.flatMap(({ polarity, shape }, index) =>
        polarity === 'clear' ? [{ index, bounds: shapeBounds(shape) }] : [],
      );
      const nearClear = boundsQuery(
        clears.map(({ bounds }) => bounds),
        toleranceMm,
      );
      const layerUncertainty = image.approximated ? image.toleranceMm : 0;
      const imageBounds = clears.length
        ? image.contours.map((contour) => {
            charge(contour.kind === 'circle' ? 1 : contour.vertices.length);
            return contourBounds(contour);
          })
        : [];
      const nearCopper = boundsQuery(imageBounds, toleranceMm + layerUncertainty);
      const pads: SurfacePad[] = [];
      for (const [index, { metadata, shape, polarity }] of operands.entries()) {
        const [functionName, definition] = metadata.apertureAttributes['.AperFunction'] ?? [];
        if (
          (functionName !== 'SMDPad' && functionName !== 'BGAPad') ||
          (definition !== 'CuDef' && definition !== 'SMDef') ||
          !metadata.flash ||
          polarity !== 'dark'
        )
          continue;
        const pad = circularBoundary(shape) ?? shape;
        if (pad.kind === 'circle' && !pad.radius) continue;
        const [ref, pin] = metadata.objectAttributes['.P'] ?? [];
        const label = ref && pin ? `${ref} pin ${pin}` : `pad at line ${metadata.span.startLine}`;
        const bounds = shapeBounds(pad);
        let footprint: SurfacePad['footprint'] = { shape: pad, uncertaintyMm: 0 };
        if (
          nearClear(bounds, clears.length, (candidate) => {
            charge(1);
            return (clears[candidate]?.index ?? -1) > index;
          })
        ) {
          const material: Contour[] = [];
          nearCopper(bounds, imageBounds.length, (candidate) => {
            charge(1);
            const contour = image.contours[candidate];
            if (contour) material.push(contour);
            return false;
          });
          footprint = effectiveCopper(pad, material, layerUncertainty);
        }
        if (paste) pads.push({ shape: pad, label, bounds, definition, footprint });
        if (!openings && !markings) continue;
        if (!footprint) {
          inconclusive(face, `has no surviving copper footprint for ${label}.`);
          continue;
        }
        const exposure = openings?.(footprint.shape, footprint.uncertaintyMm);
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
          const coverage = markings(footprint.shape, footprint.uncertaintyMm);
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
      checkPaste(paste, face, pads, openings);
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
        let registration = pins.get(target);
        if (!registration) {
          const image = target.geometry;
          registration = pinRegistration(
            copperOperations,
            image?.approximated ? image.toleranceMm : 0,
          );
          pins.set(target, registration);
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
          const candidates = registration.pads.get(id) ?? [];
          charge(candidates.length);
          const markerNet = metadata.objectAttributes['.N'];
          const markerFunction = metadata.objectAttributes['.P']?.[2];
          if (
            declared &&
            candidates.some(({ operation: { metadata: pad } }) => {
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
            const result = matchesPad(point, candidate, registration);
            ambiguous ||= result === undefined;
            return result === true;
          });
          const sole = candidates.length === 1 ? candidates[0]?.operation.metadata : undefined;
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
