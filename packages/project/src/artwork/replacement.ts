import {
  boundaryEdges,
  type Contour,
  contourBounds,
  freezeGeometry,
  type GeometryDocument,
  type PatternMatch,
  type RigidTransform,
  resolveExposures,
  selectionItems,
  transformPoint,
  unionBounds,
  type Vertex,
} from '@gerber-studio/geometry';
import type { BoundsMm, PointMm } from '@gerber-studio/shared';
import { closestEdges } from '../geometry/clearance.js';
import { artworkSubset } from './geometry.js';
import { carryGerberAnchors, gerberAnchors, setGerberAnchor } from './gerber-anchors.js';

// Source anchors are DXF millimetres; target anchors and offsets are reference-board millimetres, Y up.
export interface Alignment {
  readonly mode: 'centre' | 'origin' | 'anchor' | 'twoPoint';
  readonly sourceA: PointMm;
  readonly sourceB: PointMm;
  readonly targetA: PointMm;
  readonly targetB: PointMm;
  readonly angleDegrees: number;
  readonly offset: PointMm;
  readonly mirrorX: boolean;
}
export interface ReplacementRequest {
  readonly base: GeometryDocument;
  readonly pattern: GeometryDocument;
  readonly referenceIds: readonly string[];
  readonly instances: readonly (PatternMatch & {
    // Override the match rotation from the reference set, preserving its mapped centre.
    readonly orientationDegrees?: number;
  })[];
  readonly alignment: Alignment;
  // Explicit rectangle in reference-board coordinates; null removes complete selected items only.
  readonly boundary: BoundsMm | null;
  readonly minimumWebMm: number;
}
// All documents share the board-mm frame; removalMask may extend outside material while removed is actual loss.
export interface ReplacementPreview {
  readonly geometry: GeometryDocument;
  readonly removed: GeometryDocument;
  readonly inserted: GeometryDocument;
  readonly unchanged: GeometryDocument;
  readonly removalMask: GeometryDocument;
  // Complete selected source items, even when a custom boundary supplies the removal mask.
  readonly sourcePattern?: GeometryDocument;
  readonly sets: number;
  readonly warnings: readonly string[];
  readonly minimumGapMm: number | null;
}
export const defaultAlignment: Alignment = {
  mode: 'centre',
  sourceA: { x: 0, y: 0 },
  sourceB: { x: 1, y: 0 },
  targetA: { x: 0, y: 0 },
  targetB: { x: 1, y: 0 },
  angleDegrees: 0,
  offset: { x: 0, y: 0 },
  mirrorX: false,
};
// Bounding-box datum, deliberately independent of the material centroid of asymmetric windows/holes.
export function geometryCentre(geometry: Pick<GeometryDocument, 'boundsMm'>): PointMm {
  const b = geometry.boundsMm;
  if (!b) throw new Error('Alignment requires non-empty geometry.');
  return { x: b.min.x + (b.max.x - b.min.x) / 2, y: b.min.y + (b.max.y - b.min.y) / 2 };
}

/** Reflection precedes rigid placement; bulges reverse with the physical Y-up handedness. */
export function transformGeometry(
  document: GeometryDocument,
  transform: RigidTransform,
  mirrorX = false,
): GeometryDocument {
  if (
    !Number.isFinite(transform.angle) ||
    !Number.isFinite(transform.translation.x) ||
    !Number.isFinite(transform.translation.y)
  )
    throw new Error('Alignment values must be finite.');
  const point = (p: PointMm) => transformPoint({ x: mirrorX ? -p.x : p.x, y: p.y }, transform);
  const vertices = (path: readonly Vertex[]) =>
    path.map(([x, y, bulge]): Vertex => {
      const p = point({ x, y });
      return [p.x, p.y, mirrorX ? -bulge : bulge];
    });
  const contours = document.contours.map(
    (c): Contour =>
      c.kind === 'circle'
        ? { ...c, centre: point(c.centre) }
        : {
            ...c,
            vertices: vertices(c.vertices),
          },
  );
  // Source command locations no longer describe transformed artwork; contour ownership and area still do.
  const { sourceOperations: _sourceOperations, ...clean } = document;
  return freezeGeometry({
    ...clean,
    shapes: [],
    contours,
    ...(document.gerberProfilePaths
      ? { gerberProfilePaths: document.gerberProfilePaths.map(vertices) }
      : {}),
    ...(document.previewHairlines
      ? {
          previewHairlines: document.previewHairlines.map((line) => ({
            start: point(line.start),
            end: point(line.end),
          })),
        }
      : {}),
    gerberAnchors: gerberAnchors(document).map((anchor) => {
      const moved = { ...anchor, point: point(anchor.point) };
      const angle = anchor.objectAttributes?.['.CRot']?.[0];
      if (angle === undefined || !Number.isFinite(Number(angle)) || (!mirrorX && !transform.angle))
        return moved;
      const rotated =
        (mirrorX ? 180 - Number(angle) : Number(angle)) + (transform.angle * 180) / Math.PI;
      return {
        ...moved,
        objectAttributes: {
          ...anchor.objectAttributes,
          '.CRot': [String(Number((((rotated % 360) + 360) % 360).toFixed(9)))],
        },
      };
    }),
    boundsMm: unionBounds(contours.map(contourBounds)),
  });
}
// Fit position and rotation after optional reflection, then add the reference-frame adjustment.
// Two-point distance disagreement beyond the 1 nm grid budget rejects placement rather than fitting scale.
export function alignmentTransform(
  pattern: GeometryDocument,
  reference: GeometryDocument,
  config: Alignment,
): RigidTransform {
  const reflect = (p: PointMm) => ({ x: config.mirrorX ? -p.x : p.x, y: p.y });
  let source =
    config.mode === 'centre'
      ? geometryCentre(pattern)
      : config.mode === 'origin'
        ? { x: 0, y: 0 }
        : config.sourceA;
  const target = config.mode === 'centre' ? geometryCentre(reference) : config.targetA;
  source = reflect(source);
  let angle = (config.angleDegrees * Math.PI) / 180;
  if (config.mode === 'twoPoint') {
    const b = reflect(config.sourceB),
      dx = b.x - source.x,
      dy = b.y - source.y;
    const tx = config.targetB.x - target.x,
      ty = config.targetB.y - target.y;
    const sourceDistance = Math.hypot(dx, dy),
      targetDistance = Math.hypot(tx, ty);
    if (sourceDistance <= 0.000001 || targetDistance <= 0.000001)
      throw new Error('Two-point anchors must be distinct.');
    if (Math.abs(sourceDistance - targetDistance) > 0.000001)
      throw new Error(
        `Anchor distances differ by ${Math.abs(sourceDistance - targetDistance).toFixed(6)} mm; scaling is disabled.`,
      );
    angle += Math.atan2(ty, tx) - Math.atan2(dy, dx);
  }
  const moved = transformPoint(source, { angle, translation: { x: 0, y: 0 } });
  const translation = {
    x: target.x - moved.x + config.offset.x,
    y: target.y - moved.y + config.offset.y,
  };
  if (![angle, translation.x, translation.y].every(Number.isFinite))
    throw new Error('Alignment values must be finite.');
  return { angle, translation };
}

// Ordered material operations retain contour hole polarity and accumulate previous approximation error.
export function combineArtwork(
  operands: readonly { geometry: GeometryDocument; polarity: 'dark' | 'clear' }[],
): GeometryDocument {
  const present = operands.filter(({ geometry }) => geometry.contours.length);
  if (!present.length) return resolveExposures([]);
  if (present.length === 1 && present[0]?.polarity === 'dark') return present[0].geometry;
  const resolved = resolveExposures(
    present.map(({ geometry, polarity }) => ({
      polarity,
      shape: { kind: 'compound', contours: geometry.contours, approximated: geometry.approximated },
    })),
  );
  // Re-clipping an already approximated boundary can add error; it cannot reset the original error budget.
  const previousError = Math.max(
    0,
    ...present.map(({ geometry }) => (geometry.approximated ? geometry.toleranceMm : 0)),
  );
  return carryGerberAnchors(
    {
      ...resolved,
      shapes: [],
      toleranceMm: Math.max(
        resolved.toleranceMm,
        previousError + (resolved.approximated ? resolved.toleranceMm : 0),
      ),
    },
    present.filter(({ polarity }) => polarity === 'dark').map(({ geometry }) => geometry),
    present.some(({ polarity }) => polarity === 'clear'),
  );
}
const union = (geometries: readonly GeometryDocument[]) =>
  combineArtwork(geometries.map((geometry) => ({ geometry, polarity: 'dark' })));

// Prepare physical masks from a stable reference snapshot; publishing layer/history changes is a separate step.
export function prepareReplacement(request: ReplacementRequest): ReplacementPreview {
  const { base, pattern, referenceIds, alignment, boundary, instances } = request;
  if (!pattern.contours.length || !referenceIds.length || !instances.length)
    throw new Error('Select reference artwork and replacement sets.');
  if (instances.length > 1000) throw new Error('Replace at most 1000 sets per operation.');
  if (!Number.isFinite(request.minimumWebMm) || request.minimumWebMm < 0)
    throw new Error('Minimum web width must be a non-negative millimetre value.');
  const reference = artworkSubset(base, referenceIds),
    centre = geometryCentre(reference);
  const seen = new Set<string>(),
    allIds: string[] = [];
  for (const instance of instances) {
    if (instance.ambiguous && instance.orientationDegrees === undefined)
      throw new Error('Set an explicit orientation for each ambiguous match.');
    if (
      instance.itemIds.length !== referenceIds.length ||
      instance.correspondence.length !== referenceIds.length ||
      new Set(instance.itemIds).size !== instance.itemIds.length ||
      instance.correspondence.some((id) => !instance.itemIds.includes(id))
    )
      throw new Error('Incomplete replacement match correspondence.');
    for (const id of instance.itemIds) {
      if (seen.has(id))
        throw new Error('Replacement sets share openings; exclude overlapping matches.');
      seen.add(id);
      allIds.push(id);
    }
  }
  const sourcePattern = artworkSubset(base, allIds);
  // A replacement is new material. Carry an explicitly assigned point on the donor,
  // while letting an inherited source reference fall back to the resulting pad centroid.
  const replacementPattern = {
    ...pattern,
    gerberAnchors: (pattern.gerberAnchors ?? []).filter(({ custom }) => custom),
  };
  const placed = transformGeometry(
    replacementPattern,
    alignmentTransform(pattern, reference, alignment),
    alignment.mirrorX,
  );
  const placements = instances.map((match) => {
    if (match.orientationDegrees === undefined) return match.transform;
    // Rotate about the mapped reference datum so a symmetry override cannot displace the matched footprint.
    const angle = (match.orientationDegrees * Math.PI) / 180;
    const target = transformPoint(centre, match.transform),
      rotated = transformPoint(centre, { angle, translation: { x: 0, y: 0 } });
    return { angle, translation: { x: target.x - rotated.x, y: target.y - rotated.y } };
  });
  let removalMask = sourcePattern;
  if (boundary) {
    const { min, max } = boundary;
    if (![min.x, min.y, max.x, max.y].every(Number.isFinite) || max.x <= min.x || max.y <= min.y)
      throw new Error('Clear boundary requires increasing finite X/Y limits.');
    const rectangle = resolveExposures([
      {
        polarity: 'dark',
        shape: {
          kind: 'rectangle',
          centre: { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 },
          width: max.x - min.x,
          height: max.y - min.y,
        },
      },
    ]);
    removalMask = union(placements.map((transform) => transformGeometry(rectangle, transform)));
  }
  // Subsetting preserves unselected islands/holes exactly; broad subtraction is reserved for the explicit rectangle.
  const unchanged = boundary
    ? combineArtwork([
        { geometry: base, polarity: 'dark' },
        { geometry: removalMask, polarity: 'clear' },
      ])
    : artworkSubset(
        base,
        selectionItems(base)
          .filter((item) => !seen.has(item.id))
          .map((item) => item.id),
      );
  const removed = combineArtwork([
    { geometry: base, polarity: 'dark' },
    { geometry: unchanged, polarity: 'clear' },
  ]);
  const customPoints = new Map(
    (base.gerberAnchors ?? [])
      .filter(({ custom }) => custom)
      .map(({ contour, point }) => [`item-${contour}`, point]),
  );
  const individual = placements.map((transform, index) => {
    const output = transformGeometry(placed, transform);
    const ids = instances[index]?.itemIds;
    // Multi-pad matches have no unique mapping from a previous custom point to a new contour.
    const custom = ids?.length === 1 && ids[0] ? customPoints.get(ids[0]) : undefined;
    if (!custom || output.components !== 1 || output.gerberAnchors?.some(({ custom }) => custom))
      return output;
    return setGerberAnchor(
      output,
      output.contours.findIndex(({ depth }) => depth % 2 === 0),
      custom,
    );
  });
  const inserted = union(individual),
    geometry = union([unchanged, inserted]);
  const warnings: string[] = [];
  const overlap = unchanged.areaMm2 + inserted.areaMm2 - geometry.areaMm2;
  if (overlap > 1e-8)
    warnings.push(`Replacement overlaps retained openings (${overlap.toFixed(6)} mm²).`);
  if (individual.reduce((sum, g) => sum + g.areaMm2, 0) - inserted.areaMm2 > 1e-8)
    warnings.push('Replacement instances overlap each other.');
  // This bounded diagnostic measures separation between boundaries, not narrow necks within one boundary.
  const contours = [...unchanged.contours, ...inserted.contours],
    edges = contours.map(boundaryEdges);
  let minimumGapMm: number | null = null,
    work = 0;
  outer: for (let i = 0; i < edges.length; i++)
    for (let j = 0; j < i; j++)
      for (const a of edges[i] ?? [])
        for (const b of edges[j] ?? []) {
          if (++work > 200000) {
            warnings.push('Web check incomplete: exceeds 200000 boundary pairs.');
            break outer;
          }
          const gap = closestEdges(a, b).distance;
          minimumGapMm = minimumGapMm === null ? gap : Math.min(minimumGapMm, gap);
        }
  const uncertainty =
    (base.approximated ? base.toleranceMm : 0) +
    (inserted.approximated ? inserted.toleranceMm : 0) +
    0.000002;
  if (minimumGapMm !== null && minimumGapMm - uncertainty < request.minimumWebMm)
    warnings.push(
      `Boundary separation ${minimumGapMm.toFixed(6)} mm is below or within uncertainty of the ${request.minimumWebMm.toFixed(6)} mm minimum web.`,
    );
  return {
    geometry,
    removed,
    inserted,
    unchanged,
    removalMask,
    sourcePattern,
    sets: instances.length,
    warnings,
    minimumGapMm,
  };
}

// Manual single-set edits use an identity occurrence and the same placement path as searched matches.
export function referenceInstance(ids: readonly string[]): PatternMatch {
  return {
    itemIds: ids,
    correspondence: ids,
    transform: { angle: 0, translation: { x: 0, y: 0 } },
    residualMm: 0,
    ambiguous: false,
  };
}
