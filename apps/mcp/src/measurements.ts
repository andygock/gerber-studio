import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';

export type Layer = BoardLayer<GeometryDocument>;

export function measurements(geometry: GeometryDocument | null) {
  return {
    boundsMm: geometry?.boundsMm ?? null,
    areaMm2: geometry?.areaMm2 ?? 0,
    components: geometry?.components ?? 0,
    holes: geometry?.holes ?? 0,
    toleranceMm: geometry?.toleranceMm ?? null,
  };
}

export function stencilEligibility(layer: Layer): string | null {
  if (layer.state !== 'ready' || !layer.geometry?.components)
    return 'The layer has no resolved openings.';
  if (
    layer.sourceFormat === 'excellon' ||
    layer.classification === 'NC drill' ||
    layer.classification === 'Profile' ||
    layer.geometry.negativeImage ||
    layer.drawings?.length
  )
    return 'The layer is unavailable for resolved stencil edits.';
  if (layer.diagnostics.some(({ code }) => code === 'UNSUPPORTED_GEOMETRY'))
    return 'Unsupported source commands make the layer geometry provisional.';
  if ((layer.artworkReplacements?.length ?? 0) >= 32)
    return 'The layer has reached its replacement operation limit.';
  return null;
}

export function layerSummary(layer: Layer) {
  return {
    id: layer.id,
    name: layer.displayName.slice(0, 256),
    type: layer.drawings?.length
      ? 'drawing'
      : (layer.sourceFormat ?? (layer.source.length ? 'gerber' : 'artwork')),
    classification: layer.classification?.slice(0, 128) ?? null,
    state: layer.state,
    sourceUnits: layer.sourceUnits,
    ...measurements(layer.geometry),
    drawingCount: layer.drawings?.length ?? 0,
    replacementCount: layer.artworkReplacements?.length ?? 0,
    diagnosticCount: layer.diagnostics.length,
    diagnostics: layer.diagnostics.slice(0, 8).map(({ code, severity, message }) => ({
      code: code.slice(0, 128),
      severity,
      message: message.slice(0, 240),
    })),
    stencilIneligibility: stencilEligibility(layer),
  };
}
