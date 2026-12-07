import {
  DEFAULT_MAX_GEOMETRY_VERTICES,
  freezeGeometry,
  type GeometryDocument,
  resolveWindingRegion,
} from '@gerber-studio/geometry';
import type { Interpretation } from '@gerber-studio/gerber-interpreter';
import type { DxfPattern } from './dxf';
import { combineArtwork } from './replacement';

// Non-Gerber layers have canonical artwork but no Gerber AST or aperture/source-operation metadata.
export type ImportInterpretation = Omit<Interpretation, 'parseResult'> & {
  readonly parseResult: Interpretation['parseResult'] | null;
};
export function svgInterpretation(
  geometry: GeometryDocument,
  diagnostics: ImportInterpretation['diagnostics'] = [],
): ImportInterpretation {
  return {
    parseResult: null,
    diagnostics,
    sourceUnits: 'mm',
    geometry,
    fileAttributes: {},
    objects: [],
  };
}

type Point = readonly [number, number];
type Matrix = readonly [number, number, number, number, number, number];
const apply = (m: Matrix, [x, y]: Point): Point => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];
const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];
const midpoint = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const svgSamplingMm = 0.001;

// The bridge emits absolute, space-separated M/L/Q/C/Z. Sample after the physical transform
// so a large scale or shear cannot enlarge the allowed control-hull deviation.
function pathContours(commands: string, matrix: Matrix, budget: { points: number }): Point[][] {
  const tokens = commands.trim().split(/\s+/);
  const contours: Point[][] = [];
  let points: Point[] = [];
  let current: Point = [0, 0];
  let index = 0;
  const add = (point: Point) => {
    if (++budget.points > DEFAULT_MAX_GEOMETRY_VERTICES)
      throw new Error(`SVG exceeds ${DEFAULT_MAX_GEOMETRY_VERTICES} boundary points.`);
    const last = points.at(-1);
    if (last?.[0] !== point[0] || last?.[1] !== point[1]) points.push(point);
  };
  const finish = () => {
    if (points.at(-1)?.[0] === points[0]?.[0] && points.at(-1)?.[1] === points[0]?.[1])
      points.pop();
    // A zero-area open segment contributes only its stroke outline, emitted separately by usvg.
    if (points.length >= 3) contours.push(points);
    points = [];
  };
  const read = (): Point => {
    const point = apply(matrix, [Number(tokens[index++]), Number(tokens[index++])]);
    if (!point.every(Number.isFinite)) throw new Error('Invalid normalised SVG path coordinate.');
    return point;
  };
  const curve = (a: Point, b: Point, c: Point, d: Point, depth = 0): void => {
    const distance = (q: Point) => {
      const dx = d[0] - a[0],
        dy = d[1] - a[1];
      const squared = dx * dx + dy * dy;
      const t = squared
        ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / squared))
        : 0;
      return Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy);
    };
    if (Math.max(distance(b), distance(c)) <= svgSamplingMm) {
      add(d);
      return;
    }
    if (depth >= 22) throw new Error('SVG curve exceeds the subdivision limit.');
    const ab = midpoint(a, b);
    const bc = midpoint(b, c);
    const cd = midpoint(c, d);
    const left = midpoint(ab, bc);
    const right = midpoint(bc, cd);
    const middle = midpoint(left, right);
    curve(a, ab, left, middle, depth + 1);
    curve(middle, right, cd, d, depth + 1);
  };
  while (index < tokens.length) {
    const command = tokens[index++];
    if (command === 'M' || command === 'Z') finish();
    if (command === 'Z') continue;
    if (command === 'M' || command === 'L') {
      current = read();
      add(current);
    } else if (command === 'C') {
      const a = read(),
        b = read(),
        end = read();
      curve(current, a, b, end);
      current = end;
    } else if (command === 'Q') {
      const control = read(),
        end = read();
      const cubicControl = (p: Point): Point => [
        p[0] + (2 * (control[0] - p[0])) / 3,
        p[1] + (2 * (control[1] - p[1])) / 3,
      ];
      curve(current, cubicControl(current), cubicControl(end), end);
      current = end;
    } else throw new Error('Invalid normalised SVG path command.');
  }
  finish();
  return contours;
}

interface NormalisedPath {
  readonly commands: string;
  readonly rule: 'evenodd' | 'nonzero';
  readonly stroke: boolean;
}
interface NormalisedGroup {
  readonly transform: Matrix;
  readonly paths: readonly NormalisedPath[];
  readonly groups: readonly NormalisedGroup[];
  readonly clip: NormalisedClip | null;
}
interface NormalisedClip {
  readonly transform: Matrix;
  readonly content: NormalisedGroup;
  readonly clip: NormalisedClip | null;
}

// usvg resolves SVG semantics in CSS pixels. Convert to the board's Y-up millimetres once.
export function resolveNormalisedSvg({
  root,
  viewport,
  warnings,
  textOnPath,
}: {
  root: NormalisedGroup;
  viewport: readonly [number, number];
  warnings: readonly string[];
  textOnPath: boolean;
}): DxfPattern {
  const mm = 25.4 / 96;
  const budget = { points: 0 };
  const dark = (geometry: GeometryDocument) => ({ geometry, polarity: 'dark' as const });
  const clear = (geometry: GeometryDocument) => ({ geometry, polarity: 'clear' as const });
  const intersect = (content: GeometryDocument, clip: GeometryDocument) => {
    if (!content.boundsMm || !clip.boundsMm) return clip.boundsMm ? content : clip;
    const outside = combineArtwork([dark(content), clear(clip)]);
    return combineArtwork([dark(content), clear(outside)]);
  };
  const resolveClip = (clip: NormalisedClip, parent: Matrix): GeometryDocument => {
    const geometry = visit(clip.content, multiply(parent, clip.transform));
    return clip.clip ? intersect(geometry, resolveClip(clip.clip, parent)) : geometry;
  };
  const visit = (group: NormalisedGroup, parent: Matrix): GeometryDocument => {
    const matrix = multiply(parent, group.transform);
    const geometry = combineArtwork([
      ...group.paths.flatMap(({ commands, rule, stroke }) => {
        const contours = pathContours(commands, matrix, budget);
        if (!contours.length) return [];
        const document = resolveWindingRegion(contours, rule);
        const curved = /[CQ]/.test(commands);
        return [
          dark(
            curved || stroke
              ? freezeGeometry({
                  ...document,
                  approximated: true,
                  toleranceMm: document.toleranceMm + (stroke ? 0.002 : 0.001),
                  contours: document.contours.map((contour) => ({
                    ...contour,
                    approximated: true,
                  })),
                })
              : document,
          ),
        ];
      }),
      ...group.groups.map((child) => dark(visit(child, matrix))),
    ]);
    return group.clip ? intersect(geometry, resolveClip(group.clip, matrix)) : geometry;
  };
  const resolved = visit(root, [mm, 0, 0, -mm, 0, 0]);
  const width = viewport[0] * mm;
  const height = viewport[1] * mm;
  const bounds = resolved.boundsMm;
  const geometry =
    bounds &&
    (bounds.min.x < 0 || bounds.max.x > width || bounds.min.y < -height || bounds.max.y > 0)
      ? intersect(
          resolved,
          resolveWindingRegion(
            [
              [
                [0, 0],
                [0, -height],
                [width, -height],
                [width, 0],
              ],
            ],
            'nonzero',
          ),
        )
      : resolved;
  if (!geometry.boundsMm) throw new Error('SVG contains no supported filled or stroked artwork.');
  const diagnostics: ImportInterpretation['diagnostics'] = [
    ...warnings.map((message) => ({
      severity: 'warning' as const,
      code: 'SVG_FONT_SUBSTITUTION',
      message,
    })),
    ...(textOnPath
      ? [
          {
            severity: 'warning' as const,
            code: 'SVG_TEXT_PATH_APPROXIMATION',
            message:
              'SVG text position and angle along a path are approximate. Review the outlines before fabrication.',
          },
        ]
      : []),
  ];
  return {
    entities: [],
    units: 'mm',
    layers: ['Artwork'],
    geometry,
    ...(diagnostics.length && { diagnostics }),
  };
}
