import { dxfArtworkAppId, dxfDocument } from './document.js';
import { dxfLimits } from './limits.js';

export { dxfArtworkAppId } from './document.js';
export { dxfLimits } from './limits.js';
export { type DxfLineworkLayer, type DxfPrimitive, exportDxfLinework } from './linework.js';

import type { Contour, GeometryDocument } from '@gerber-studio/geometry';

export interface DxfOptions {
  readonly mode?: 'outlines' | 'filled';
  readonly units?: 'mm' | 'in';
}
export interface DxfLayer {
  readonly displayName: string;
  readonly geometry: GeometryDocument | null;
  readonly visible: boolean;
  readonly colour?: string;
}
// Sanitise display names for DXF's layer-name rules and return unique case-insensitive names in input order;
// reserved layer names are skipped.
export function dxfLayerNames(layers: readonly DxfLayer[]): string[] {
  const used = new Set(['0', 'defpoints']);
  return layers.map((layer) => {
    const base =
      Array.from(layer.displayName)
        .filter((c) => {
          const code = c.codePointAt(0) ?? 0;
          return code >= 32 && code < 127 && !'<>/\\":;?*|,=`'.includes(c);
        })
        .join('')
        .trim()
        .slice(0, 180) || 'Layer';
    let name = base,
      suffix = 1;
    while (used.has(name.toLowerCase())) name = `${base}_${++suffix}`;
    used.add(name.toLowerCase());
    return name;
  });
}
/** R2013 model-space boundaries and odd-parity solid HATCH use the same resolved contours. */
// Export visible resolved layers to R2013 DXF; coordinates are scaled from world millimetres to the selected
// drawing units, and an empty visible set is an error.
export function exportDxfLayers(layers: readonly DxfLayer[], options: DxfOptions = {}): string {
  const mode = options.mode ?? 'outlines',
    units = options.units ?? 'mm';
  if (!['outlines', 'filled'].includes(mode) || !['mm', 'in'].includes(units))
    throw new Error('Invalid DXF settings.');
  const visible = layers.filter((layer) => layer.visible && layer.geometry?.boundsMm);
  if (!visible.length) throw new Error('No artwork to export.');
  const names = dxfLayerNames(visible),
    scale = units === 'in' ? 1 / 25.4 : 1;
  const { put, entity, finish } = dxfDocument(
    names,
    units,
    visible.map((layer) => layer.colour),
    true,
  );
  // Encode circles as two semicircles with the same signed unit bulge; depth parity sets winding for holes.
  const vertices = (contour: Contour) =>
    contour.kind === 'path'
      ? contour.vertices
      : [
          [contour.centre.x + contour.radius, contour.centre.y, contour.depth % 2 ? -1 : 1],
          [contour.centre.x - contour.radius, contour.centre.y, contour.depth % 2 ? -1 : 1],
        ];
  for (const [index, layer] of visible.entries()) {
    const geometry = layer.geometry,
      name = names[index];
    if (!geometry || !name) throw new Error('Missing layer geometry.');
    if (mode === 'filled') {
      const count = geometry.contours.reduce(
        (total, contour) => total + vertices(contour).length,
        0,
      );
      if (count > dxfLimits.hatchVertices)
        throw new Error(
          `DXF layer "${name}" exceeds ${dxfLimits.hatchVertices} HATCH boundary vertices. Use outline export.`,
        );
      entity('HATCH', name);
      put(
        100,
        'AcDbHatch',
        10,
        0,
        20,
        0,
        30,
        0,
        210,
        0,
        220,
        0,
        230,
        1,
        2,
        'SOLID',
        70,
        1,
        71,
        0,
        91,
        geometry.contours.length,
      );
      for (const contour of geometry.contours) {
        const points = vertices(contour);
        // HATCH path flags mark depth-zero boundaries external and depth-one boundaries outermost; deeper
        // loops use parity nesting for islands and holes.
        const flags = 2 | (contour.depth === 0 ? 1 : contour.depth === 1 ? 16 : 0);
        put(92, flags, 72, 1, 73, 1, 93, points.length);
        for (const [x = 0, y = 0, bulge = 0] of points)
          put(10, x * scale, 20, y * scale, 42, bulge);
        put(97, 0);
      }
      put(75, 0, 76, 1, 98, 0);
      put(1001, dxfArtworkAppId, 1070, 1);
    } else
      for (const contour of geometry.contours) {
        entity(contour.kind === 'circle' ? 'CIRCLE' : 'LWPOLYLINE', name);
        if (contour.kind === 'circle')
          put(
            100,
            'AcDbCircle',
            10,
            contour.centre.x * scale,
            20,
            contour.centre.y * scale,
            30,
            0,
            40,
            contour.radius * scale,
          );
        else {
          put(100, 'AcDbPolyline', 90, contour.vertices.length, 70, 1);
          for (const [x, y, bulge] of contour.vertices)
            put(10, x * scale, 20, y * scale, 42, bulge);
        }
        put(1001, dxfArtworkAppId, 1070, 1);
      }
  }
  return finish();
}
export function exportDxf(geometry: GeometryDocument, options: DxfOptions = {}): string {
  return exportDxfLayers([{ displayName: 'Artwork', geometry, visible: true }], options);
}
