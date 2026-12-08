import {
  contourArea,
  contourBounds,
  freezeGeometry,
  type GeometryDocument,
  resolveExposures,
  selectionItems,
  unionBounds,
  validateContourParents,
} from '@gerber-studio/geometry';
import { carryGerberAnchors, gerberAnchors } from './gerber-anchors.js';

/** Take complete material items without reclipping or changing their physical boundaries. */
export function artworkSubset(
  document: GeometryDocument,
  ids: readonly string[],
): GeometryDocument {
  validateContourParents(document);
  const items = selectionItems(document);
  const chosen = new Set(ids);
  const available = new Set(items.map((item) => item.id));
  if (ids.some((id) => !available.has(id)))
    throw new Error('Selected artwork is no longer available.');
  if (document.contours.length && !document.contourParents)
    throw new Error('Artwork editing requires resolved contour ownership.');
  const kept = document.contours
    .map((contour, index) => ({ contour, index }))
    .filter(({ contour, index }) =>
      chosen.has(`item-${contour.depth % 2 === 0 ? index : document.contourParents?.[index]}`),
    );
  // Subset indices are new; skip excluded ancestors and recompute depth without changing the retained boundaries.
  const indices = new Map(kept.map(({ index }, next) => [index, next]));
  const parents = kept.map(({ index }) => {
    let parent = document.contourParents?.[index] ?? null;
    while (parent !== null && !indices.has(parent))
      parent = document.contourParents?.[parent] ?? null;
    return parent === null ? null : (indices.get(parent) ?? null);
  });
  const contours = kept.map(({ contour }, index) => {
    let depth = 0;
    for (
      let parent = parents[index];
      parent !== null && parent !== undefined;
      parent = parents[parent]
    )
      depth++;
    return { ...contour, depth };
  });
  return freezeGeometry({
    shapes: [],
    contours,
    contourParents: parents,
    gerberAnchors: gerberAnchors(document).flatMap((anchor) => {
      const index = indices.get(anchor.contour);
      return index === undefined ? [] : [{ ...anchor, contour: index }];
    }),
    boundsMm: unionBounds(contours.map(contourBounds)),
    areaMm2: contours.reduce(
      (area, contour) => area + (contour.depth % 2 ? -1 : 1) * contourArea(contour),
      0,
    ),
    holes: contours.filter((contour) => contour.depth % 2 === 1).length,
    components: contours.filter((contour) => contour.depth % 2 === 0).length,
    toleranceMm: document.toleranceMm,
    approximated: document.approximated,
  });
}

// Replace complete selected items before uniting material at its new position.
export function replaceArtworkSubset(
  document: GeometryDocument,
  ids: readonly string[],
  replacement: GeometryDocument,
): GeometryDocument {
  const selected = new Set(ids);
  const remaining = artworkSubset(
    document,
    selectionItems(document)
      .filter((item) => !selected.has(item.id))
      .map((item) => item.id),
  );
  return pasteArtwork(remaining, replacement);
}

/** Paste is a material union, including when the same artwork is pasted twice. */
export function pasteArtwork(target: GeometryDocument, copied: GeometryDocument): GeometryDocument {
  if (!copied.contours.length) throw new Error('The artwork clipboard is empty.');
  validateContourParents(target);
  validateContourParents(copied);
  if (!target.contours.length) return copied;
  if (target === copied) return target;
  const resolved = resolveExposures(
    [target, copied].map((geometry) => ({
      polarity: 'dark' as const,
      shape: {
        kind: 'compound' as const,
        contours: geometry.contours,
        approximated: geometry.approximated,
      },
    })),
  );
  const previousError = Math.max(
    target.approximated ? target.toleranceMm : 0,
    copied.approximated ? copied.toleranceMm : 0,
  );
  return carryGerberAnchors(
    {
      ...resolved,
      shapes: [],
      // A second clipping pass can add error to already approximated boundaries.
      toleranceMm: Math.max(
        target.toleranceMm,
        copied.toleranceMm,
        previousError + (resolved.approximated ? resolved.toleranceMm : 0),
      ),
    },
    [target, copied],
  );
}
