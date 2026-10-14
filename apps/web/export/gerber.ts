import { bulgeArc, type GeometryDocument, type Vertex } from '@gerber-studio/geometry';
import { combineArtwork } from '../artwork/replacement';

// A Gerber file describes one physical image; union complete layers before emitting clear holes.
export function exportGerberLayers(
  layers: readonly { readonly geometry: GeometryDocument | null; readonly visible: boolean }[],
): string {
  const selected = layers.flatMap((layer) =>
    layer.visible && layer.geometry?.boundsMm ? [layer.geometry] : [],
  );
  if (!selected.length) throw new Error('No visible resolved layers to export.');
  const geometry =
    selected.length === 1
      ? selected[0]
      : combineArtwork(selected.map((geometry) => ({ geometry, polarity: 'dark' })));
  if (!geometry) throw new Error('No resolved artwork.');
  return exportGerber(geometry);
}

// FS66 uses millimetres and 1 nm integer words. Do not silently wrap, clamp or collapse tiny edges.
export function exportGerber(geometry: GeometryDocument): string {
  const coordinate = (value: number) => {
    const integer = Math.round(value * 1_000_000);
    if (!Number.isSafeInteger(integer) || Math.abs(integer) >= 1_000_000_000_000)
      throw new Error('Gerber FS66 coordinate exceeds ±999999.999999 mm.');
    return String(integer === 0 ? 0 : integer);
  };
  const position = (x: number, y: number) => `X${coordinate(x)}Y${coordinate(y)}`;
  const lines = [
    'G04 Gerber Studio resolved artwork; millimetres; 1 nm grid*',
    '%FSLAX66Y66*%',
    '%MOMM*%',
    '%ADD10C,0.001*%',
    'D10*',
    'G75*',
  ];
  let edges = 0,
    bytes = 0;
  const append = (line: string) => {
    bytes += line.length + 1;
    if (bytes > 8_000_000) throw new Error('Gerber export exceeds 8 MB.');
    lines.push(line);
  };
  // Sibling material boundaries have disjoint interiors. Depth order restores islands after clear holes.
  for (const contour of [...geometry.contours].sort((a, b) => a.depth - b.depth)) {
    const vertices: readonly Vertex[] =
      contour.kind === 'circle'
        ? [
            [contour.centre.x + contour.radius, contour.centre.y, 1],
            [contour.centre.x - contour.radius, contour.centre.y, 1],
          ]
        : contour.vertices;
    const first = vertices[0];
    if (!first || vertices.length < 2) throw new Error('Gerber region has no closed boundary.');
    append(contour.depth % 2 ? '%LPC*%' : '%LPD*%');
    append('G36*');
    append(`${position(first[0], first[1])}D02*`);
    for (const [index, start] of vertices.entries()) {
      if (++edges > 200_000) throw new Error('Gerber export exceeds 200000 edges.');
      const end = vertices[(index + 1) % vertices.length];
      if (!end) throw new Error('Missing Gerber boundary endpoint.');
      if (position(start[0], start[1]) === position(end[0], end[1]))
        throw new Error('Gerber boundary collapses on the 1 nm output grid.');
      if (start[2]) {
        const arc = bulgeArc(start, end);
        append(
          `${arc.sweep > 0 ? 'G03' : 'G02'}${position(end[0], end[1])}I${coordinate(arc.centre.x - start[0])}J${coordinate(arc.centre.y - start[1])}D01*`,
        );
      } else append(`G01${position(end[0], end[1])}D01*`);
    }
    append('G37*');
  }
  append('M02*');
  return `${lines.join('\n')}\n`;
}
