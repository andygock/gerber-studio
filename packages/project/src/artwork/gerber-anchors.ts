import {
  boundsQuery,
  type Contour,
  contourArea,
  contourBounds,
  contourCentroid,
  contourContains,
  freezeGeometry,
  type GeometryDocument,
  reverseVertices,
  scaledCoordinate,
  shapeBounds,
  shapeContours,
  type Vertex,
} from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';

type Anchor = NonNullable<GeometryDocument['gerberAnchors']>[number];
type Candidate = Omit<Anchor, 'contour'>;

// Compare complete boundaries on the Gerber output grid. Area or proximity on its own cannot
// establish that a clipped, merged or split pad still represents one original flash.
function boundaryKey(contour: Contour): string | null {
  if (contour.kind === 'circle')
    return JSON.stringify([
      scaledCoordinate(contour.centre.x),
      scaledCoordinate(contour.centre.y),
      scaledCoordinate(2 * contour.radius),
    ]);
  const encode = (vertices: readonly Vertex[]) => {
    const tokens = vertices.map(([x, y, b]) =>
      JSON.stringify([scaledCoordinate(x), scaledCoordinate(y), b]),
    );
    let start = 0;
    for (const [index, token] of tokens.entries()) if (token < (tokens[start] ?? '')) start = index;
    if (!tokens.length || tokens.some((key, i) => i !== start && key === tokens[start]))
      return null;
    return [...tokens.slice(start), ...tokens.slice(0, start)].join(';');
  };
  const forward = encode(contour.vertices);
  const reverse = encode(reverseVertices(contour.vertices));
  return forward === null || reverse === null ? null : forward < reverse ? forward : reverse;
}

export { boundaryKey as gerberBoundaryKey };

function padKey(outer: Contour, holes: readonly Contour[]): string | null {
  const boundary = boundaryKey(outer);
  const cutouts = holes.map(boundaryKey);
  return boundary === null || cutouts.includes(null)
    ? null
    : JSON.stringify([boundary, cutouts.sort()]);
}

// Use immediate ownership so an island inside a hole gets a point of its own.
export function gerberPadHoles(
  document: Pick<GeometryDocument, 'contours' | 'contourParents'>,
): ReadonlyMap<number, readonly Contour[]> {
  const holes = new Map<number, Contour[]>();
  let remaining = 4_000_000;
  for (const [index, contour] of document.contours.entries()) {
    if (contour.depth % 2 === 0) continue;
    let parent = document.contourParents?.[index];
    if (!document.contourParents) {
      // Older projects can lack explicit ownership. Use the same containment rule as selection.
      const first = contour.kind === 'path' ? contour.vertices[0] : undefined;
      const point =
        contour.kind === 'circle' ? contour.centre : first && { x: first[0], y: first[1] };
      parent =
        point &&
        document.contours.findIndex((candidate) => {
          remaining -= candidate.kind === 'path' ? candidate.vertices.length : 1;
          if (remaining < 0)
            throw new Error('Legacy contour ownership search exceeds 4000000 vertices.');
          return candidate.depth === contour.depth - 1 && contourContains(candidate, point);
        });
    }
    // Strict DXF geometry retains source order and can list a parent after its child.
    if (
      parent === undefined ||
      parent === null ||
      document.contours[parent]?.depth !== contour.depth - 1
    )
      continue;
    const siblings = holes.get(parent) ?? [];
    siblings.push(contour);
    holes.set(parent, siblings);
  }
  return holes;
}

export function gerberPadCentre(outer: Contour, holes: readonly Contour[]): PointMm {
  const centre = contourCentroid(outer);
  let area = contourArea(outer);
  let x = 0;
  let y = 0;
  // Moments about the outer centroid stay stable for small pads far from the board origin.
  for (const hole of holes) {
    const weight = contourArea(hole);
    const cutout = contourCentroid(hole);
    area -= weight;
    x -= weight * (cutout.x - centre.x);
    y -= weight * (cutout.y - centre.y);
  }
  if (!(area > 0)) throw new Error('Gerber pad has no filled area.');
  return { x: centre.x + x / area, y: centre.y + y / area };
}

function addCandidate(
  candidates: Map<string, Candidate | null>,
  key: string,
  candidate: Candidate | null,
) {
  const previous = candidates.get(key);
  if (previous === undefined) candidates.set(key, candidate);
  else if (
    previous &&
    candidate &&
    previous.provenance?.nonFlash === candidate.provenance?.nonFlash &&
    JSON.stringify(previous.objectAttributes) === JSON.stringify(candidate.objectAttributes) &&
    JSON.stringify(previous.apertureAttributes) === JSON.stringify(candidate.apertureAttributes) &&
    scaledCoordinate(previous.point.x) === scaledCoordinate(candidate.point.x) &&
    scaledCoordinate(previous.point.y) === scaledCoordinate(candidate.point.y)
  )
    candidates.set(key, previous.custom ? previous : candidate);
  else candidates.set(key, null);
}

function matchingAnchors(
  geometry: GeometryDocument,
  candidates: ReadonlyMap<string, Candidate | null>,
  flashedOuters?: ReadonlyMap<string, Candidate | null>,
): readonly Anchor[] {
  if (!candidates.size) return [];
  const holes = gerberPadHoles(geometry);
  return geometry.contours.flatMap((contour, index) => {
    if (contour.depth % 2) return [];
    const cutouts = holes.get(index) ?? [];
    const key = padKey(contour, cutouts);
    const candidate = key === null ? null : candidates.get(key);
    // A later clear object can cut holes out of an otherwise intact flash. This also
    // recognises re-imported artwork where the exporter wrote explicit clear holes.
    const outer =
      candidate === undefined && cutouts.length && flashedOuters ? boundaryKey(contour) : null;
    const match = outer === null ? candidate : flashedOuters?.get(outer);
    return match ? [{ ...match, contour: index }] : [];
  });
}

function addClippedRegionAnchors(
  resolved: GeometryDocument,
  anchors: Anchor[],
  sources: readonly {
    bounds: ReturnType<typeof contourBounds>;
    anchor: Omit<Candidate, 'point'> | undefined;
  }[],
) {
  const query = boundsQuery(
    sources.map(({ bounds }) => bounds),
    resolved.toleranceMm + 0.000001,
  );
  const known = new Set(anchors.map(({ contour }) => contour));
  const holes = gerberPadHoles(resolved);
  for (const [contour, outer] of resolved.contours.entries()) {
    if (outer.depth % 2 || known.has(contour)) continue;
    let owner = -1;
    const ambiguous = query(contourBounds(outer), sources.length, (i) => {
      if (owner !== -1) return true;
      owner = i;
      return false;
    });
    const candidate = sources[owner]?.anchor;
    if (ambiguous || !candidate) continue;
    anchors.push({
      ...candidate,
      contour,
      point: gerberPadCentre(outer, holes.get(contour) ?? []),
    });
  }
}

// Imported provenance describes the original operands. Only an unambiguous, complete surviving
// dark flash gets its source reference. A coincident draw or differently anchored flash is ambiguous.
const importedAnchors = new WeakMap<GeometryDocument, readonly Anchor[]>();
export function gerberAnchors(geometry: GeometryDocument): readonly Anchor[] {
  if (geometry.gerberAnchors) return geometry.gerberAnchors;
  if (!geometry.sourceOperations?.length || geometry.negativeImage) return [];
  const cached = importedAnchors.get(geometry);
  if (cached) return cached;
  if (
    !geometry.sourceOperations.some(
      ({ polarity, metadata }) =>
        polarity === 'dark' &&
        (metadata.flash ||
          metadata.blockFlashOrigin ||
          Object.keys(metadata.apertureAttributes).length ||
          Object.keys(metadata.objectAttributes).length),
    )
  )
    return [];
  const candidates = new Map<string, Candidate | null>();
  const flashedOuters = new Map<string, Candidate | null>();
  const soleDark =
    geometry.sourceOperations.reduce((count, op) => count + Number(op.polarity === 'dark'), 0) ===
    1;
  for (const operation of geometry.sourceOperations) {
    if (operation.polarity !== 'dark') continue;
    const point = operation.metadata.flash?.origin ?? operation.metadata.blockFlashOrigin;
    let { apertureAttributes, objectAttributes } = operation.metadata;
    // Resolved artwork and regenerated coordinates are in mm. Source replay
    // still uses the original dictionary and its original MO units.
    if (operation.metadata.definition?.units === 'in') {
      const mm = (field: string) =>
        Number.isFinite(Number(field) * 25.4)
          ? (Number(field) * 25.4).toFixed(9).replace(/\.?0+$/, '')
          : field;
      const tolerance = apertureAttributes['.DrillTolerance'];
      if (tolerance)
        apertureAttributes = { ...apertureAttributes, '.DrillTolerance': tolerance.map(mm) };
      const height = objectAttributes['.CHgt'];
      if (height) objectAttributes = { ...objectAttributes, '.CHgt': height.map(mm) };
    }
    const attributed =
      Object.keys(apertureAttributes).length || Object.keys(objectAttributes).length;
    // Clear operations cannot introduce material. Every surviving island of a
    // sole dark region therefore has the same source, even after a through-cut.
    const resolvedRegion = soleDark && !point && attributed && operation.metadata.aperture === null;
    const boundaries = resolvedRegion ? geometry.contours : shapeContours(operation.shape);
    const holes = boundaries.some((c) => c.depth % 2)
      ? gerberPadHoles(resolvedRegion ? geometry : { contours: boundaries })
      : undefined;
    for (const [index, outer] of boundaries.entries()) {
      if (outer.depth % 2) continue;
      const inner = holes?.get(index) ?? [];
      const key = padKey(outer, inner);
      // Non-flash centres only locate intact attributed contours through edits.
      // They must not turn a surviving region into a source flash.
      const candidate =
        point || attributed
          ? {
              point: point ?? gerberPadCentre(outer, inner),
              ...(attributed
                ? {
                    provenance: {
                      span: operation.metadata.span,
                      aperture: operation.metadata.aperture,
                      nonFlash: !point,
                    },
                  }
                : {}),
              ...(Object.keys(apertureAttributes).length ? { apertureAttributes } : {}),
              ...(Object.keys(objectAttributes).length ? { objectAttributes } : {}),
            }
          : null;
      if (key !== null) addCandidate(candidates, key, candidate);
      const boundary = boundaryKey(outer);
      if (boundary !== null)
        addCandidate(flashedOuters, boundary, point && !inner.length ? candidate : null);
    }
  }
  const anchors = [...matchingAnchors(geometry, candidates, flashedOuters)];
  // A clear cut can change every boundary key. With complete source operands,
  // an island intersecting just one dark operand's expanded bounds can only
  // come from that operand. Any competing footprint makes the result ambiguous.
  if (
    !soleDark &&
    geometry.sourceOperations.some((op) => op.polarity === 'clear') &&
    geometry.sourceOperations.some(({ metadata }) => metadata.aperture === null)
  ) {
    addClippedRegionAnchors(
      geometry,
      anchors,
      geometry.sourceOperations
        .filter(({ polarity }) => polarity === 'dark')
        .map(({ shape, metadata: m }) => ({
          bounds: shapeBounds(shape),
          anchor:
            m.aperture === null &&
            (Object.keys(m.apertureAttributes).length || Object.keys(m.objectAttributes).length)
              ? {
                  provenance: { span: m.span, aperture: null, nonFlash: true },
                  apertureAttributes: m.apertureAttributes,
                  objectAttributes: m.objectAttributes,
                }
              : undefined,
        })),
    );
  }
  importedAnchors.set(geometry, anchors);
  return anchors;
}

function transferredAnchors(
  resolved: GeometryDocument,
  inputs: readonly GeometryDocument[],
  customOnly = false,
): readonly Anchor[] {
  const candidates = new Map<string, Candidate | null>();
  for (const input of inputs) {
    const anchors = customOnly
      ? (input.gerberAnchors ?? []).filter(({ custom }) => custom)
      : gerberAnchors(input);
    if (!anchors.length) continue;
    const holes = gerberPadHoles(input);
    for (const anchor of anchors) {
      const outer = input.contours[anchor.contour];
      const key = outer && padKey(outer, holes.get(anchor.contour) ?? []);
      if (key !== null && key !== undefined) addCandidate(candidates, key, anchor);
    }
  }
  if (!customOnly && candidates.size) {
    for (const input of inputs) {
      const known = new Set(gerberAnchors(input).map((a) => a.contour));
      if (known.size === input.components) continue;
      const holes = gerberPadHoles(input);
      for (const [i, outer] of input.contours.entries()) {
        if (outer.depth % 2 || known.has(i)) continue;
        const key = padKey(outer, holes.get(i) ?? []);
        if (key !== null && candidates.has(key)) candidates.set(key, null);
      }
    }
  }
  return matchingAnchors(resolved, candidates);
}

// Boolean operations can reorder boundaries. Pad reference points require whole pads.
export function carryGerberAnchors(
  resolved: GeometryDocument,
  inputs: readonly GeometryDocument[],
  allowClippedRegions = false,
): GeometryDocument {
  const anchors = [...transferredAnchors(resolved, inputs)];
  if (allowClippedRegions) {
    const sources = inputs.flatMap((input) => {
      const originals = new Map(
        gerberAnchors(input)
          .filter(
            ({ provenance, custom, objectAttributes }) =>
              provenance?.nonFlash &&
              provenance.aperture === null &&
              !custom &&
              (objectAttributes?.['.N']?.length ?? 0) <= 1,
          )
          .map((anchor) => [anchor.contour, anchor]),
      );
      return input.contours.flatMap((outer, index) =>
        outer.depth % 2 ? [] : [{ bounds: contourBounds(outer), anchor: originals.get(index) }],
      );
    });
    if (sources.some(({ anchor }) => anchor)) addClippedRegionAnchors(resolved, anchors, sources);
  }
  return freezeGeometry({ ...resolved, gerberAnchors: anchors });
}

// Drawing and replacement replays use an earlier baseline. Reapply explicit points to surviving pads.
export function restoreCustomGerberAnchors(
  resolved: GeometryDocument,
  previous: GeometryDocument,
): GeometryDocument {
  const custom = transferredAnchors(resolved, [previous], true);
  if (!custom.length) return resolved;
  const replaced = new Set(custom.map(({ contour }) => contour));
  return freezeGeometry({
    ...resolved,
    gerberAnchors: [
      ...gerberAnchors(resolved).filter(({ contour }) => !replaced.has(contour)),
      ...custom,
    ],
  });
}

export function setGerberAnchor(
  geometry: GeometryDocument,
  contour: number,
  point: PointMm,
): GeometryDocument {
  const boundary = geometry.contours[contour];
  if (!boundary || boundary.depth % 2) throw new Error('Select one pad.');
  // Match the exporter’s absolute FS66 coordinate envelope.
  if ([point.x, point.y].some((value) => Math.abs(scaledCoordinate(value)) >= 1e12))
    throw new Error('Gerber reference must fit the ±999999.999999 mm output range.');
  return freezeGeometry({
    ...geometry,
    gerberAnchors: [
      ...gerberAnchors(geometry).filter((entry) => entry.contour !== contour),
      {
        ...gerberAnchors(geometry).find((entry) => entry.contour === contour),
        contour,
        point,
        custom: true,
      },
    ],
  });
}

// A tool that explicitly replaces one connected pad can keep the user's world-mm point.
// Split or merged material has no unique target for an existing point.
export function inheritCustomGerberAnchor(
  input: GeometryDocument,
  output: GeometryDocument,
): GeometryDocument {
  if (
    input.components !== 1 ||
    output.components !== 1 ||
    output.gerberAnchors?.some(({ custom }) => custom)
  )
    return output;
  const anchor = input.gerberAnchors?.find(({ custom }) => custom);
  return anchor
    ? setGerberAnchor(
        output,
        output.contours.findIndex(({ depth }) => depth % 2 === 0),
        anchor.point,
      )
    : output;
}
