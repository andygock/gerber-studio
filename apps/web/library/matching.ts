import {
  findPatternMatches,
  type GeometryDocument,
  type MatchingResult,
  selectionItems,
  transformPoint,
} from '@gerber-studio/geometry';

// Synthetic template IDs never escape into artwork edits. Reuse complete-boundary matching and discard
// self/mixed template candidates rather than treating a stored source as an item in the current layer.
export function findLibraryMatches(
  source: GeometryDocument,
  target: GeometryDocument,
  toleranceMm: number,
): MatchingResult {
  const template = selectionItems(source).map((item) => ({
    ...item,
    id: `library-source-${item.id}`,
  }));
  if (!template.length || template.length > 64)
    throw new Error('Saved source patterns require 1–64 complete items.');
  const result = findPatternMatches(
    [...template, ...selectionItems(target)],
    template.map((i) => i.id),
    { toleranceMm },
  );
  return {
    ...result,
    matches: result.matches.filter((match) =>
      match.itemIds.every((id) => !id.startsWith('library-source-')),
    ),
  };
}
// T_i * inverse(T_first) changes the datum from a stored template to an actual target occurrence.
export function relativeLibraryMatches(result: MatchingResult): MatchingResult {
  const first = result.matches[0];
  if (!first) return result;
  const inverseAngle = -first.transform.angle;
  const inverseTranslation = transformPoint(
    { x: -first.transform.translation.x, y: -first.transform.translation.y },
    { angle: inverseAngle, translation: { x: 0, y: 0 } },
  );
  return {
    ...result,
    matches: result.matches.map((match) => ({
      ...match,
      transform: {
        angle: match.transform.angle + inverseAngle,
        translation: transformPoint(inverseTranslation, match.transform),
      },
    })),
  };
}
