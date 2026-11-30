import {
  contourArea,
  contourBounds,
  freezeGeometry,
  type GeometryDocument,
  unionBounds,
} from '@gerber-studio/geometry';
import type { Interpretation } from '@gerber-studio/gerber-interpreter';
import { type DxfEntity, type DxfPattern, resolveDxf, resolveNestedDxf } from './dxf';
import { combineArtwork } from './replacement';

// Non-Gerber layers have canonical artwork but no Gerber AST or aperture/source-operation metadata.
export type ImportInterpretation = Omit<Interpretation, 'parseResult'> & {
  readonly parseResult: Interpretation['parseResult'] | null;
};
export function svgInterpretation(geometry: GeometryDocument): ImportInterpretation {
  return {
    parseResult: null,
    diagnostics: [],
    sourceUnits: 'mm',
    geometry,
    fileAttributes: {},
    objects: [],
  };
}
// Synchronous adapter for import tests/non-Worker callers; the browser application resolves in a Worker.
export function interpretSvgTree(root: SvgNode): ImportInterpretation {
  const geometry = readSvg(root).geometry;
  if (!geometry) throw new Error('SVG has no artwork.');
  return svgInterpretation(geometry);
}

// XML is read by the browser, never executed or inserted into the DOM. Workers receive only this tree.
export interface SvgNode {
  readonly tag: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly children: readonly SvgNode[];
}
export function svgTree(text: string): SvgNode {
  if (text.length > 1_000_000) throw new Error('SVG exceeds 1 MB.');
  if (/<!DOCTYPE|<!ENTITY/i.test(text))
    throw new Error('SVG document types/entities are unsupported.');
  const document = new DOMParser().parseFromString(text, 'image/svg+xml');
  if (document.querySelector('parsererror') || document.documentElement.localName !== 'svg')
    throw new Error('Invalid SVG XML document.');
  if (document.documentElement.namespaceURI !== 'http://www.w3.org/2000/svg')
    throw new Error('SVG namespace required.');
  if (document.getElementsByTagName('style').length)
    throw new Error('SVG stylesheets are unsupported; use inline presentation styles.');
  let count = 0;
  const visit = (element: Element, depth: number): SvgNode => {
    if (++count > 10_000 || depth > 64) throw new Error('SVG exceeds structural limits.');
    if (
      element.namespaceURI !== 'http://www.w3.org/2000/svg' &&
      !['metadata', 'namedview'].includes(element.localName)
    )
      throw new Error('Foreign SVG geometry namespaces are unsupported.');
    return {
      tag: element.localName,
      attributes: Object.fromEntries(
        Array.from(element.attributes).map((attribute) => [attribute.name, attribute.value]),
      ),
      children: ['metadata', 'namedview'].includes(element.localName)
        ? []
        : Array.from(element.children).map((child) => visit(child, depth + 1)),
    };
  };
  return visit(document.documentElement, 0);
}

type Point = readonly [number, number];
type Matrix = readonly [number, number, number, number, number, number];
const identity: Matrix = [1, 0, 0, 1, 0, 0];
const apply = (m: Matrix, p: Point): Point => [
  m[0] * p[0] + m[2] * p[1] + m[4],
  m[1] * p[0] + m[3] * p[1] + m[5],
];
const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];
const numeric = (text: string): number[] => {
  const matches = text.match(/[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][+-]?\d+)?/g) ?? [];
  if (text.replace(/[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][+-]?\d+)?/g, '').replace(/[\s,]/g, ''))
    throw new Error('Invalid SVG numeric list.');
  const values = matches.map(Number);
  if (values.some((value) => !Number.isFinite(value)))
    throw new Error('Non-finite SVG coordinate.');
  return values;
};
function transform(text = ''): Matrix {
  let result = identity;
  const pattern = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  for (const match of text.matchAll(pattern)) {
    const values = numeric(match[2] ?? ''),
      [x = 0, y = 0] = values;
    let next: Matrix;
    if (match[1] === 'matrix' && values.length === 6) next = values as unknown as Matrix;
    else if (match[1] === 'translate' && [1, 2].includes(values.length)) next = [1, 0, 0, 1, x, y];
    else if (match[1] === 'scale' && [1, 2].includes(values.length))
      next = [x, 0, 0, values[1] ?? x, 0, 0];
    else if (match[1] === 'rotate' && [1, 3].includes(values.length)) {
      const angle = (x * Math.PI) / 180,
        c = Math.cos(angle),
        s = Math.sin(angle);
      const cx = values[1] ?? 0,
        cy = values[2] ?? 0;
      next = [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy];
    } else if (['skewX', 'skewY'].includes(match[1] ?? '') && values.length === 1) {
      const tangent = Math.tan((x * Math.PI) / 180);
      next = match[1] === 'skewX' ? [1, 0, tangent, 1, 0, 0] : [1, tangent, 0, 1, 0, 0];
    } else throw new Error('Unsupported SVG transform.');
    result = multiply(result, next);
  }
  if (text.replace(pattern, '').trim()) throw new Error('Invalid SVG transform.');
  if (
    result.some((value) => !Number.isFinite(value)) ||
    Math.abs(result[0] * result[3] - result[1] * result[2]) < 1e-15
  )
    throw new Error('Degenerate SVG transform.');
  return result;
}
const lengthMm = (text: string, positive = true): number => {
  const match =
    /^\s*([+-]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][+-]?\d+)?)\s*(mm|cm|in|pt|pc|px)?\s*$/.exec(text);
  if (!match)
    throw new Error(
      'SVG dimensions require physical or CSS pixel units; percentages are unsupported.',
    );
  const factors: Record<string, number> = {
    mm: 1,
    cm: 10,
    in: 25.4,
    pt: 25.4 / 72,
    pc: 25.4 / 6,
    px: 25.4 / 96,
  };
  const result = Number(match[1]) * (factors[match[2] ?? 'px'] ?? 0);
  if ((positive && !(result > 0)) || !Number.isFinite(result))
    throw new Error('Invalid SVG physical dimension.');
  return result;
};

// Cubic subdivision uses the transformed control hull's distance to the chord as a physical error bound.
// Every curved segment is sampled to <=1 µm before the existing topology validator sees it.
function pathContours(text: string, matrix: Matrix, budget: { points: number }): Point[][] {
  const tokens = text.match(/[a-zA-Z]|[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][+-]?\d+)?/g) ?? [];
  if (
    text.replace(/[a-zA-Z]|[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][+-]?\d+)?/g, '').replace(/[\s,]/g, '')
  )
    throw new Error('Invalid SVG path data.');
  const contours: Point[][] = [];
  let points: Point[] = [],
    p: Point = [0, 0],
    start: Point = p,
    control: Point = p,
    previous = '',
    command = '',
    index = 0;
  const add = (world: Point) => {
    if (++budget.points > 20_000) throw new Error('SVG exceeds 20000 boundary points.');
    if (world.some((value) => !Number.isFinite(value)))
      throw new Error('Invalid SVG path coordinate.');
    const last = points.at(-1);
    if (!last || last[0] !== world[0] || last[1] !== world[1]) points.push(world);
  };
  const finish = () => {
    if (!points.length) return;
    if (points.at(-1)?.[0] === points[0]?.[0] && points.at(-1)?.[1] === points[0]?.[1])
      points.pop();
    if (points.length < 3) throw new Error('SVG fill has a degenerate boundary.');
    contours.push(points);
    points = [];
  };
  const read = () => {
    const token = tokens[index++];
    if (token === undefined || /^[a-zA-Z]$/.test(token))
      throw new Error('Incomplete SVG path segment.');
    return Number(token);
  };
  const pair = (relative: boolean): Point => {
    const x = read(),
      y = read();
    return [x + (relative ? p[0] : 0), y + (relative ? p[1] : 0)];
  };
  const curve = (a: Point, b: Point, c: Point, d: Point, depth = 0): void => {
    const distance = (q: Point) => {
      const dx = d[0] - a[0],
        dy = d[1] - a[1],
        squared = dx * dx + dy * dy;
      const t = squared
        ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / squared))
        : 0;
      return Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy);
    };
    if (Math.max(distance(b), distance(c)) <= 0.001) {
      add(d);
      return;
    }
    if (depth >= 24) throw new Error('SVG curve subdivision budget exceeded.');
    const mid = (u: Point, v: Point): Point => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2];
    const ab = mid(a, b),
      bc = mid(b, c),
      cd = mid(c, d),
      abc = mid(ab, bc),
      bcd = mid(bc, cd),
      centre = mid(abc, bcd);
    curve(a, ab, abc, centre, depth + 1);
    curve(centre, bcd, cd, d, depth + 1);
  };
  while (index < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[index] ?? '')) command = tokens[index++] ?? '';
    if (!command) throw new Error('SVG path must start with a command.');
    const relative = command === command.toLowerCase(),
      upper = command.toUpperCase();
    if (upper === 'Z') {
      finish();
      p = start;
      previous = 'Z';
      command = '';
      continue;
    }
    if (upper === 'M') {
      finish();
      p = pair(relative);
      start = p;
      add(apply(matrix, p));
      command = relative ? 'l' : 'L';
    } else {
      if (!points.length) throw new Error('SVG drawing command requires a move.');
      if (upper === 'L') {
        p = pair(relative);
        add(apply(matrix, p));
      } else if (upper === 'H') {
        p = [read() + (relative ? p[0] : 0), p[1]];
        add(apply(matrix, p));
      } else if (upper === 'V') {
        p = [p[0], read() + (relative ? p[1] : 0)];
        add(apply(matrix, p));
      } else if (['C', 'S', 'Q', 'T'].includes(upper)) {
        const reflected: Point = [2 * p[0] - control[0], 2 * p[1] - control[1]];
        const a =
          upper === 'C' || upper === 'Q'
            ? pair(relative)
            : (upper === 'S' ? ['C', 'S'] : ['Q', 'T']).includes(previous)
              ? reflected
              : p;
        const b = upper === 'C' || upper === 'S' ? pair(relative) : a;
        const end = pair(relative);
        const c1: Point =
          upper === 'Q' || upper === 'T'
            ? [p[0] + (2 * (a[0] - p[0])) / 3, p[1] + (2 * (a[1] - p[1])) / 3]
            : a;
        const c2: Point =
          upper === 'Q' || upper === 'T'
            ? [end[0] + (2 * (a[0] - end[0])) / 3, end[1] + (2 * (a[1] - end[1])) / 3]
            : b;
        curve(apply(matrix, p), apply(matrix, c1), apply(matrix, c2), apply(matrix, end));
        control = b;
        p = end;
      } else if (upper === 'A') {
        let rx = Math.abs(read()),
          ry = Math.abs(read());
        const angle = (read() * Math.PI) / 180,
          large = read(),
          sweep = read(),
          end = pair(relative);
        if (![0, 1].includes(large) || ![0, 1].includes(sweep))
          throw new Error('Invalid SVG arc flags.');
        if (!rx || !ry) add(apply(matrix, end));
        else if (p[0] !== end[0] || p[1] !== end[1]) {
          // SVG endpoint-to-centre conversion, followed by a conservative ellipse/chord error bound.
          const c = Math.cos(angle),
            s = Math.sin(angle),
            dx = (p[0] - end[0]) / 2,
            dy = (p[1] - end[1]) / 2;
          const x = c * dx + s * dy,
            y = -s * dx + c * dy,
            ratio = (x * x) / (rx * rx) + (y * y) / (ry * ry);
          if (ratio > 1) {
            rx *= Math.sqrt(ratio);
            ry *= Math.sqrt(ratio);
          }
          const factor =
            (large === sweep ? -1 : 1) *
            Math.sqrt(
              Math.max(
                0,
                (rx * rx * ry * ry - rx * rx * y * y - ry * ry * x * x) /
                  (rx * rx * y * y + ry * ry * x * x),
              ),
            );
          const cx = (factor * rx * y) / ry,
            cy = (-factor * ry * x) / rx;
          const centre: Point = [
            c * cx - s * cy + (p[0] + end[0]) / 2,
            s * cx + c * cy + (p[1] + end[1]) / 2,
          ];
          const a = Math.atan2((y - cy) / ry, (x - cx) / rx),
            b = Math.atan2((-y - cy) / ry, (-x - cx) / rx);
          let delta = b - a;
          if (sweep && delta < 0) delta += 2 * Math.PI;
          if (!sweep && delta > 0) delta -= 2 * Math.PI;
          const bound = Math.max(rx, ry) * Math.hypot(matrix[0], matrix[1], matrix[2], matrix[3]);
          const steps = Math.max(1, Math.ceil(Math.abs(delta) * Math.sqrt(bound / 0.008)));
          if (!Number.isFinite(steps) || steps > 20_000)
            throw new Error('SVG arc sampling budget exceeded.');
          for (let i = 1; i < steps; i++) {
            const t = a + (delta * i) / steps;
            add(
              apply(matrix, [
                centre[0] + c * rx * Math.cos(t) - s * ry * Math.sin(t),
                centre[1] + s * rx * Math.cos(t) + c * ry * Math.sin(t),
              ]),
            );
          }
          add(apply(matrix, end));
        }
        p = end;
      } else throw new Error(`Unsupported SVG path command ${command}.`);
    }
    previous = upper;
  }
  finish();
  return contours;
}

// The DXF boundary validator supplies strict simple-loop/contact admission; it is not SVG fill truth.
// For nonzero fills retain only boundaries where the signed ancestor winding changes material state.
function filled(contours: Point[][], rule: string): GeometryDocument {
  const entities: DxfEntity[] = contours.map((points) => ({
    layer: 'Artwork',
    type: 'LWPOLYLINE',
    tags: [
      [90, String(points.length)],
      [70, '1'],
      ...points.flatMap(([x, y]): (readonly [number, string])[] => [
        [10, String(x)],
        [20, String(y)],
      ]),
    ],
  }));
  const { geometry, sourceIndices } = resolveNestedDxf(
    { entities, units: 'mm', layers: ['Artwork'] },
    'mm',
    ['Artwork'],
  );
  if (rule === 'evenodd') return geometry;
  if (rule !== 'nonzero') throw new Error('Unsupported SVG fill rule.');
  const signs = sourceIndices.map((source) => {
    const points = contours[source] as Point[];
    const origin = points[0] ?? [0, 0];
    return Math.sign(
      points.reduce((sum, p, i) => {
        const q = points[(i + 1) % points.length] ?? p;
        return (
          sum + (p[0] - origin[0]) * (q[1] - origin[1]) - (q[0] - origin[0]) * (p[1] - origin[1])
        );
      }, 0),
    );
  });
  const selected = geometry.contours.flatMap((contour, index) => {
    let winding = 0,
      depth = 0;
    const ancestors: number[] = [];
    for (
      let parent = geometry.contourParents?.[index];
      parent !== null && parent !== undefined;
      parent = geometry.contourParents?.[parent]
    )
      ancestors.unshift(parent);
    for (const parent of ancestors) {
      const next = winding + (signs[parent] ?? 0);
      if ((winding === 0) !== (next === 0)) depth++;
      winding = next;
    }
    return (winding === 0) !== (winding + (signs[index] ?? 0) === 0) ? [{ ...contour, depth }] : [];
  });
  const { contourParents: _parents, ...physical } = geometry;
  return freezeGeometry({
    ...physical,
    contours: selected,
    boundsMm: unionBounds(selected.map(contourBounds)),
    areaMm2: selected.reduce((sum, c) => sum + (c.depth % 2 ? -1 : 1) * contourArea(c), 0),
    holes: selected.filter((c) => c.depth % 2 === 1).length,
    components: selected.filter((c) => c.depth % 2 === 0).length,
  });
}

// Named SVG colours are opaque; system and context-dependent keywords require source conversion.
const namedColours = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond
blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan
darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange
darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet
deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite
gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush
lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey
lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime
limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen
mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin
navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise
palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue
saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow
springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen`.split(
    /\s+/,
  ),
);

// Only the presence of opaque material matters. Alpha and contextual paints require source conversion.
function hasMaterialFill(value = 'black'): boolean {
  const fill = value.trim().toLowerCase();
  if (fill === 'none' || fill === 'transparent') return false;
  if (fill.startsWith('url(')) throw new Error('SVG paint servers are unsupported.');
  if (/^#[\da-f]{3}$|^#[\da-f]{6}$/.test(fill)) return true;
  if (namedColours.has(fill)) return true;
  // Legacy comma-separated and modern space-separated RGB/HSL each carry three opaque channels.
  const colour = /^(rgb|hsl)\(([^()]*)\)$/.exec(fill);
  const channels = colour?.[2]?.trim();
  if (channels) {
    const parts = channels.includes(',') ? channels.split(/\s*,\s*/) : channels.split(/\s+/);
    if (
      parts.length === 3 &&
      parts.every((part, index) => {
        const channel = /^([+-]?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?)(%|deg|grad|rad|turn)?$/.exec(part);
        if (!channel || !Number.isFinite(Number(channel[1]))) return false;
        const unit = channel[2] ?? '';
        if (colour?.[1] === 'rgb') return unit === '' || unit === '%';
        return index === 0 ? unit !== '%' : unit === '%' || unit === '';
      })
    )
      return true;
  }
  throw new Error('Resolve SVG alpha/context-dependent or unsupported colours before import.');
}

// Resolve one filled SVG viewport to physical artwork, keeping the DXF editor's transport contract.
export function readSvg(root: SvgNode): DxfPattern {
  const a = root.attributes;
  if (root.tag !== 'svg') throw new Error('SVG root required.');
  const width = a.width ? lengthMm(a.width) : (300 * 25.4) / 96,
    height = a.height ? lengthMm(a.height) : (150 * 25.4) / 96;
  const box = a.viewBox ? numeric(a.viewBox) : [0, 0, (width * 96) / 25.4, (height * 96) / 25.4];
  const [x = 0, y = 0, w = 0, h = 0] = box;
  if (box.length !== 4 || !(w > 0 && h > 0)) throw new Error('Invalid SVG viewBox.');
  // Default xMidYMid meet letterboxes; none permits anisotropic scale. Slice needs clipping and is rejected.
  const aspect = a.preserveAspectRatio ?? 'xMidYMid meet';
  let sx = width / w,
    sy = height / h,
    tx = 0,
    ty = 0;
  if (aspect !== 'none') {
    const match = /^(xMin|xMid|xMax)(YMin|YMid|YMax)(?:\s+meet)?$/.exec(aspect);
    if (!match) throw new Error('Unsupported SVG preserveAspectRatio (slice requires clipping).');
    sx = sy = Math.min(sx, sy);
    tx = (width - w * sx) * (match[1] === 'xMin' ? 0 : match[1] === 'xMax' ? 1 : 0.5);
    ty = (height - h * sy) * (match[2] === 'YMin' ? 0 : match[2] === 'YMax' ? 1 : 0.5);
  }
  const frame: Matrix = [sx, 0, 0, -sy, tx - x * sx, -ty + y * sy];
  const documents: GeometryDocument[] = [],
    budget = { points: 0 };
  let nodes = 0,
    sampled = false;
  const visit = (
    node: SvgNode,
    parent: Matrix,
    inherited: Record<string, string>,
    depth: number,
  ) => {
    if (++nodes > 10_000 || depth > 64) throw new Error('SVG exceeds structural limits.');
    if (['metadata', 'title', 'desc', 'defs', 'namedview'].includes(node.tag)) return;
    const attributes = node.attributes,
      paint = { ...inherited };
    for (const key of [
      'fill',
      'fill-rule',
      'stroke',
      'stroke-width',
      'display',
      'visibility',
      'opacity',
      'fill-opacity',
      'stroke-opacity',
    ])
      if (attributes[key] !== undefined) paint[key] = attributes[key] ?? '';
    for (const declaration of (attributes.style ?? '').split(';').filter((value) => value.trim())) {
      const [key, value, ...extra] = declaration.split(':');
      if (!key || value === undefined || extra.length) throw new Error('Invalid SVG style.');
      const name = key.trim();
      if (
        ![
          'fill',
          'fill-rule',
          'stroke',
          'stroke-width',
          'display',
          'visibility',
          'opacity',
          'fill-opacity',
          'stroke-opacity',
          'stroke-linecap',
          'stroke-linejoin',
          'stroke-miterlimit',
          'stroke-dasharray',
          'stroke-dashoffset',
        ].includes(name)
      )
        throw new Error(`Unsupported SVG style ${name}.`);
      paint[name] = value.trim();
    }
    if (
      ['clip-path', 'mask', 'filter', 'href', 'xlink:href', 'vector-effect'].some(
        (key) => attributes[key] !== undefined,
      )
    )
      throw new Error('SVG clipping, references, filters and vector effects are unsupported.');
    for (const key of ['opacity', 'fill-opacity', 'stroke-opacity']) {
      const value = paint[key];
      if (
        value !== undefined &&
        (!/^\d*\.?\d+$/.test(value) || Number(value) < 0 || Number(value) > 1)
      )
        throw new Error('SVG opacity requires a number between zero and one.');
    }
    if (paint.display === 'none' || Number(paint.opacity) === 0) return;
    if (
      !['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline'].includes(node.tag)
    )
      throw new Error(`Unsupported SVG element ${node.tag}; convert it to paths.`);
    if (node.tag === 'svg' && depth) throw new Error('Nested SVG viewports are unsupported.');
    const matrix = multiply(parent, transform(attributes.transform));
    if (['svg', 'g'].includes(node.tag)) {
      for (const child of node.children) visit(child, matrix, paint, depth + 1);
      return;
    }
    if (node.children.some((child) => !['title', 'desc', 'metadata'].includes(child.tag)))
      throw new Error('Animated or nested SVG shape content is unsupported.');
    if (paint.visibility === 'hidden' || paint.visibility === 'collapse') return;
    if (paint.stroke && paint.stroke !== 'none' && paint['stroke-width'] !== '0')
      throw new Error('SVG strokes must be converted to filled paths before import.');
    if (Number(paint['fill-opacity']) === 0 || !hasMaterialFill(paint.fill)) return;
    const value = (key: string, fallback = 0) => {
      const raw = attributes[key];
      if (raw === undefined) return fallback;
      if (/^\s*[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][+-]?\d+)?\s*(mm|cm|in|pt|pc|px)\s*$/.test(raw)) {
        // Absolute SVG lengths are CSS user units (96 px/in) before the viewBox transform.
        const sign = raw.trim().startsWith('-') ? -1 : 1;
        return (sign * lengthMm(raw.trim().replace(/^[+-]/, ''), false) * 96) / 25.4;
      }
      const numbers = numeric(raw);
      if (numbers.length !== 1) throw new Error(`SVG ${key} requires user-coordinate units.`);
      return numbers[0] ?? fallback;
    };
    let contours: Point[][];
    let sampledElement = false;
    if (node.tag === 'path') {
      contours = pathContours(attributes.d ?? '', matrix, budget);
      sampledElement = /[CcSsQqTtAa]/.test(attributes.d ?? '');
    } else if (node.tag === 'rect') {
      const px = value('x'),
        py = value('y'),
        rw = value('width'),
        rh = value('height');
      if (!(rw > 0 && rh > 0)) throw new Error('SVG rectangle must have positive dimensions.');
      if (value('rx') || value('ry')) throw new Error('Convert rounded SVG rectangles to paths.');
      contours = [
        [
          [px, py],
          [px + rw, py],
          [px + rw, py + rh],
          [px, py + rh],
        ].map((point) => apply(matrix, [point[0] ?? 0, point[1] ?? 0])),
      ];
    } else if (node.tag === 'circle' || node.tag === 'ellipse') {
      const cx = value('cx'),
        cy = value('cy'),
        rx = value(node.tag === 'circle' ? 'r' : 'rx'),
        ry = node.tag === 'circle' ? rx : value('ry');
      if (!(rx > 0 && ry > 0)) throw new Error('SVG ellipse must have positive radii.');
      const scale = Math.hypot(matrix[0], matrix[1]);
      if (
        rx === ry &&
        Math.abs(scale - Math.hypot(matrix[2], matrix[3])) < 1e-12 &&
        Math.abs(matrix[0] * matrix[2] + matrix[1] * matrix[3]) < 1e-12
      ) {
        budget.points += 2;
        if (budget.points > 20_000) throw new Error('SVG exceeds 20000 boundary points.');
        const [wx, wy] = apply(matrix, [cx, cy]);
        documents.push(
          resolveDxf(
            {
              entities: [
                {
                  layer: 'Artwork',
                  type: 'CIRCLE',
                  tags: [
                    [10, String(wx)],
                    [20, String(wy)],
                    [40, String(rx * scale)],
                  ],
                },
              ],
              units: 'mm',
              layers: ['Artwork'],
            },
            'mm',
            ['Artwork'],
          ),
        );
        return;
      }
      sampledElement = true;
      const steps = Math.max(
        12,
        Math.ceil(
          2 *
            Math.PI *
            Math.sqrt(
              (Math.max(rx, ry) * Math.hypot(matrix[0], matrix[1], matrix[2], matrix[3])) / 0.008,
            ),
        ),
      );
      if (!Number.isFinite(steps) || steps > 20_000)
        throw new Error('SVG ellipse sampling budget exceeded.');
      budget.points += steps;
      contours = [
        Array.from({ length: steps }, (_, i) =>
          apply(matrix, [
            cx + rx * Math.cos((2 * Math.PI * i) / steps),
            cy + ry * Math.sin((2 * Math.PI * i) / steps),
          ]),
        ),
      ];
    } else {
      const numbers = numeric(attributes.points ?? '');
      if (numbers.length % 2) throw new Error('SVG points require complete coordinate pairs.');
      budget.points += numbers.length / 2;
      contours = [
        Array.from({ length: numbers.length / 2 }, (_, i) =>
          apply(matrix, [numbers[i * 2] ?? 0, numbers[i * 2 + 1] ?? 0]),
        ),
      ];
    }
    if (node.tag === 'rect') budget.points += 4;
    if (budget.points > 20_000) throw new Error('SVG exceeds 20000 boundary points.');
    sampled ||= sampledElement;
    if (contours.length) {
      const document = filled(contours, paint['fill-rule'] ?? 'nonzero');
      // Curve sampling belongs to this element, even when the SVG also contains exact rectangles.
      documents.push(
        sampledElement
          ? freezeGeometry({
              ...document,
              contours: document.contours.map((contour) => ({ ...contour, approximated: true })),
            })
          : document,
      );
    }
  };
  visit(root, frame, {}, 0);
  if (!documents.length) throw new Error('SVG contains no supported filled artwork.');
  const resolved =
    documents.length === 1
      ? documents[0]
      : combineArtwork(documents.map((geometry) => ({ geometry, polarity: 'dark' })));
  if (!resolved?.boundsMm) throw new Error('SVG contains no material.');
  const geometry = freezeGeometry({
    ...resolved,
    approximated: resolved.approximated || sampled,
    // Boolean approximation and SVG curve sampling are independent errors and must accumulate.
    toleranceMm: Math.max(
      resolved.toleranceMm,
      (resolved.approximated ? resolved.toleranceMm : 0) + (sampled ? 0.001 : 0),
    ),
  });
  return { entities: [], units: 'mm', layers: ['Artwork'], geometry };
}
