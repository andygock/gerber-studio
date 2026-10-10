import { boundary, type GeometryDocument, type Shape } from '@gerber-studio/geometry';

function element(shape: Shape): string {
  if (shape.kind === 'circle')
    return `<circle cx="${shape.centre.x}" cy="${shape.centre.y}" r="${shape.radius}"/>`;
  if (shape.kind === 'rectangle')
    return `<rect x="${shape.centre.x - shape.width / 2}" y="${shape.centre.y - shape.height / 2}" width="${shape.width}" height="${shape.height}"/>`;
  const [a, b, c, d] = boundary(shape);
  if (!a || !b || !c || !d) throw new Error('Invalid capsule boundary.');
  return `<path d="M ${a[0]} ${a[1]} L ${b[0]} ${b[1]} A ${shape.radius} ${shape.radius} 0 0 1 ${c[0]} ${c[1]} L ${d[0]} ${d[1]} A ${shape.radius} ${shape.radius} 0 0 1 ${a[0]} ${a[1]} Z"/>`;
}
export function exportSvg(geometry: GeometryDocument): string {
  const b = geometry.boundsMm;
  if (!b) throw new Error('No artwork to export.');
  const width = b.max.x - b.min.x;
  const height = b.max.y - b.min.y;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="${b.min.x} ${-b.max.y} ${width} ${height}"><g transform="scale(1,-1)" fill="black" fill-rule="nonzero">${geometry.shapes.map(element).join('')}</g></svg>\n`;
}
