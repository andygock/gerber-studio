import {
  contourArea,
  contourBounds,
  freezeGeometry,
  type GeometryDocument,
  selectionItems,
  unionBounds,
  validateContourParents,
} from '@gerber-studio/geometry';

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
