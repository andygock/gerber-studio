import {
  bulgeArc,
  type Contour,
  type GeometryDocument,
  unionBounds,
} from '@gerber-studio/geometry';

// Margin and stroke remain millimetres even when outer document dimensions use inches.
export interface SvgOptions {
  readonly mode?: 'artwork' | 'outlines';
  readonly units?: 'mm' | 'in';
  readonly marginMm?: number;
  readonly strokeWidthMm?: number;
  readonly preserveBoard?: boolean;
}
export interface SvgLayer {
  readonly id: string;
  readonly displayName: string;
  readonly geometry: GeometryDocument | null;
  readonly visible: boolean;
  readonly colour: string;
  readonly opacity: number;
}
// Source names/IDs are untrusted text; strip XML-invalid code points before escaping attributes.
const escapeXml = (value: string) =>
  Array.from(value)
    .filter((c) => {
      const code = c.codePointAt(0) ?? 0;
      return (
        code === 9 ||
        code === 10 ||
        code === 13 ||
        (code >= 32 && code <= 0xd7ff) ||
        (code >= 0xe000 && code <= 0xfffd) ||
        (code >= 0x10000 && code <= 0x10ffff)
      );
    })
    .join('')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .split('\t')
    .join('&#9;')
    .split('\n')
    .join('&#10;')
    .split('\r')
    .join('&#13;');

// Preserve exact circles and bulge arcs instead of tessellating boundaries for SVG.
export function contourPath(contour: Contour): string {
  if (contour.kind === 'circle') {
    const { x, y } = contour.centre,
      r = contour.radius;
    // A full SVG circle needs two arcs because coincident arc endpoints do not describe a circle.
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
export function exportSvgLayers(layers: readonly SvgLayer[], options: SvgOptions = {}): string {
  const mode = options.mode ?? 'artwork',
    units = options.units ?? 'mm',
    stroke = options.strokeWidthMm ?? 0.05;
  const margin = options.marginMm ?? 0;
  if (
    !['artwork', 'outlines'].includes(mode) ||
    !['mm', 'in'].includes(units) ||
    !(stroke > 0) ||
    !Number.isFinite(stroke) ||
    margin < 0 ||
    !Number.isFinite(margin)
  )
    throw new Error('Invalid SVG settings.');
  const visible = layers.filter((l) => l.visible && l.geometry?.boundsMm);
  const b = unionBounds(visible.map((l) => l.geometry?.boundsMm ?? null));
  if (!b) throw new Error('No artwork to export.');
  const pad = margin + (mode === 'outlines' ? stroke / 2 : 0),
    width = b.max.x - b.min.x + 2 * pad,
    height = b.max.y - b.min.y + 2 * pad;
  // Paths/viewBox stay in mm; only outer physical dimensions convert to the requested units.
  const divisor = units === 'in' ? 25.4 : 1;
  if (![width, height, b.min.x - pad, -b.max.y - pad].every(Number.isFinite))
    throw new Error('SVG dimensions exceed the finite coordinate range.');
  const groups = visible
    .map((layer, index) => {
      if (
        !/^#[0-9a-f]{6}$/i.test(layer.colour) ||
        !Number.isFinite(layer.opacity) ||
        layer.opacity < 0 ||
        layer.opacity > 1
      )
        throw new Error('Invalid SVG layer colour or opacity.');
      const geometry = layer.geometry;
      if (!geometry) throw new Error('Missing layer geometry.');
      const style =
        mode === 'artwork'
          ? `fill="${layer.colour}" fill-rule="evenodd"`
          : `fill="none" stroke="${layer.colour}" stroke-width="${stroke}" stroke-linejoin="round"`;
      // Compound paths apply hole parity within each layer, never across separate layer groups.
      const paths =
        mode === 'artwork'
          ? `<path d="${geometry.contours.map(contourPath).join(' ')}"/>`
          : geometry.contours
              .map((c) => `<path data-depth="${c.depth}" d="${contourPath(c)}"/>`)
              .join('');
      const metadata = options.preserveBoard
        ? `<metadata>${escapeXml(
            JSON.stringify({
              shapes: [],
              contours: geometry.contours,
              contourParents: geometry.contourParents,
              boundsMm: geometry.boundsMm,
              areaMm2: geometry.areaMm2,
              holes: geometry.holes,
              components: geometry.components,
              toleranceMm: geometry.toleranceMm,
              approximated: geometry.approximated,
            }),
          )}</metadata>`
        : '';
      return `<g id="layer-${index}" data-source-id="${escapeXml(layer.id)}" opacity="${layer.opacity}" ${style}><title>${escapeXml(layer.displayName)}</title>${metadata}${paths}</g>`;
    })
    .join('');
  // Flip Y once; the negated top bound places world-mm artwork in the SVG viewport.
  const board = options.preserveBoard
    ? ` data-gerber-studio-svg="1" data-mode="${mode}" data-margin-mm="${margin}" data-stroke-mm="${stroke}"`
    : '';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width / divisor}${units}" height="${height / divisor}${units}" viewBox="${b.min.x - pad} ${-b.max.y - pad} ${width} ${height}"${board}><g transform="scale(1,-1)" fill-rule="evenodd">${groups}</g></svg>\n`;
}
export function exportSvg(geometry: GeometryDocument, options: SvgOptions = {}): string {
  return exportSvgLayers(
    [
      {
        id: 'artwork',
        displayName: 'Artwork',
        geometry,
        visible: true,
        colour: '#000000',
        opacity: 1,
      },
    ],
    options,
  );
}
