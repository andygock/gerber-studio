import { type GeometryDocument, selectionItems } from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';
import { artworkSubset, pasteArtwork } from './geometry';
import { transformGeometry } from './replacement';

// Move complete material and holes, then union at the destination; overlap intentionally merges objects.
export function moveArtwork(
  document: GeometryDocument,
  ids: readonly string[],
  offset: PointMm,
): GeometryDocument {
  if (!ids.length) throw new Error('Select objects to move.');
  if (
    ![offset.x, offset.y].every(Number.isFinite) ||
    Math.max(Math.abs(offset.x), Math.abs(offset.y)) > 1000000
  )
    throw new Error('Move offsets must be finite and within 1000000 mm.');
  const subset = artworkSubset(document, ids);
  if (offset.x === 0 && offset.y === 0) return document;
  const moved = transformGeometry(subset, { angle: 0, translation: offset });
  const selected = new Set(ids);
  const remaining = artworkSubset(
    document,
    selectionItems(document)
      .filter((item) => !selected.has(item.id))
      .map((item) => item.id),
  );
  return pasteArtwork(remaining, moved);
}

// Copy retains originals and translates complete material/hole topology before the shared union.
export function copyArtwork(
  document: GeometryDocument,
  ids: readonly string[],
  offset: PointMm,
): GeometryDocument {
  if (!ids.length) throw new Error('Select objects to copy.');
  if (
    ![offset.x, offset.y].every(Number.isFinite) ||
    Math.max(Math.abs(offset.x), Math.abs(offset.y)) > 1000000
  )
    throw new Error('Copy offsets must be finite and within 1000000 mm.');
  return pasteArtwork(
    document,
    transformGeometry(artworkSubset(document, ids), { angle: 0, translation: offset }),
  );
}
