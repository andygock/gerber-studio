import type { GeometryDocument } from '@gerber-studio/geometry';
import type { GerberSource } from '@gerber-studio/gerber-parser';

export function hasGerberArtwork(layer: {
  readonly geometry: GeometryDocument | null;
  readonly source?: GerberSource;
}): boolean {
  const { source, geometry } = layer;
  return !!(
    geometry &&
    (geometry.boundsMm ||
      (source && (geometry.sourceOperations || geometry.gerberProfilePaths?.length)))
  );
}
