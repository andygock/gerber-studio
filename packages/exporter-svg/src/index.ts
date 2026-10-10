import { bulgeArc, type Contour, type GeometryDocument } from '@gerber-studio/geometry';

export function contourPath(contour: Contour): string {
  if (contour.kind === 'circle') {
    const { x, y } = contour.centre,
      r = contour.radius;
    return `M ${x - r} ${y} A ${r} ${r} 0 1 1 ${x + r} ${y} A ${r} ${r} 0 1 1 ${x - r} ${y} Z`;
  }
  const first = contour.vertices[0];
  if (!first) throw new Error('Empty contour.');
  let result = `M ${first[0]} ${first[1]}`;
  for (const [i, a] of contour.vertices.entries()) {
    const b = contour.vertices[(i + 1) % contour.vertices.length];
    if (!b) continue;
    if (a[2]) {
      const arc = bulgeArc(a, b);
      result += ` A ${arc.radius} ${arc.radius} 0 ${Math.abs(arc.sweep) > Math.PI ? 1 : 0} ${arc.sweep > 0 ? 1 : 0} ${b[0]} ${b[1]}`;
    } else result += ` L ${b[0]} ${b[1]}`;
  }
  return `${result} Z`;
}
export function exportSvg(geometry: GeometryDocument): string {
  const b = geometry.boundsMm;
  if (!b) throw new Error('No artwork to export.');
  const width = b.max.x - b.min.x,
    height = b.max.y - b.min.y;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="${b.min.x} ${-b.max.y} ${width} ${height}"><g transform="scale(1,-1)" fill="black" fill-rule="evenodd"><path d="${geometry.contours.map(contourPath).join(' ')}"/></g></svg>\n`;
}
