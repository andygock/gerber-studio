import {
  contourBounds,
  freezeGeometry,
  type GeometryDocument,
  resolveExposures,
  unionBounds,
  type Vertex,
} from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';
import { geometryCentre, transformGeometry } from './replacement.js';
import { modifyStencilOpening, type StencilEdit, validateStencilEditUnits } from './stencil.js';
import {
  type DirectionalShape,
  directionalAperture,
  isRadiusInvertedHomePlateShape,
  type RadiusInvertedParameters,
  radiusInvertedHomePlate,
  radiusInvertedHomePlateShape,
  radiusInvertedHomePlateThreeArcShape,
  radiusInvertedHomePlateThreeArcs,
  radiusInvertedPadFrame,
  radiusInvertedParameterError,
} from './stencil-directional.js';
import { advancedGrid, type GridEdit, validateGrid } from './stencil-grid.js';
import { roundedRectangle } from './stencil-primitives.js';
import { type MixedUnits, mixedLength, validateMixedUnits } from './stencil-units.js';

const shapeLengths = [
  'width',
  'height',
  'radius',
  'split',
  'depth',
  'mouth',
  'offsetX',
  'offsetY',
] as const;

// Shape dimensions use frame mm for legacy recipes, or original-opening percentages when specified.
// Library snapshots carry all holes and their anchor; fixed offsets use frame mm.
export type ApertureShape =
  | 'rectangle'
  | 'circle'
  | 'rounded'
  | 'obround'
  | 'library'
  | DirectionalShape
  | typeof radiusInvertedHomePlateShape
  | typeof radiusInvertedHomePlateThreeArcShape;
export interface ShapeEdit {
  readonly kind: 'shape';
  // Percent mode reuses the dimension fields (including mm-suffixed names) as percentages.
  // Width/height/split resolve against original frame bounds; radius uses the shorter original side.
  readonly dimensionUnits?: 'percent' | 'mm';
  readonly mixedUnits?: MixedUnits<(typeof shapeLengths)[number]>;
  readonly shape: ApertureShape;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly radiusMm: number;
  readonly rotationDegrees: number;
  readonly anchor: 'centre' | 'origin';
  readonly offset: PointMm;
  readonly pattern?: GeometryDocument;
  readonly patternAnchor?: PointMm;
  readonly patternPin?: { readonly entryId: string; readonly revisionId: string };
  readonly fit?: boolean;
  readonly depth?: number;
  readonly mouth?: number;
  readonly parameterUnits?: 'mm' | 'percent';
  readonly splitGapMm?: number;
  readonly flipX?: boolean;
  readonly directionConfirmed?: boolean;
  // Optional area reduction of the nominal size before the replacement profile is built.
  readonly reductionFirstPercent?: number;
  // Coverage uses the original opening's material area in the working frame, including any holes.
  readonly shapeCoverage?: {
    readonly percent: number;
    readonly adjust: 'proportional' | 'keepWidth' | 'keepHeight';
  };
  // Omitted in older recipes, which use the original face and inset percentages.
  readonly radiusInverted?: RadiusInvertedParameters;
}

export function validShapeReduction(percent: number): boolean {
  return Number.isFinite(percent) && percent >= 0 && percent < 100;
}
export function canLockShapeDimension(shape: ApertureShape): boolean {
  return shape === 'rectangle' || shape === 'rounded' || shape === 'obround';
}
export function validShapeCoverage(percent: number): boolean {
  return Number.isFinite(percent) && percent > 0 && percent <= 100;
}
export type ApertureEdit =
  | StencilEdit
  | GridEdit
  | {
      readonly kind: 'target';
      readonly widthMm: number;
      readonly heightMm: number;
      readonly mixedUnits?: MixedUnits<'width' | 'height'>;
    }
  | ShapeEdit;
export interface ApertureFrame {
  readonly axes: 'world' | 'local';
  readonly angleDegrees: number;
}
export interface Similarity {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly x: number;
  readonly y: number;
}
// Similarities preserve circular arcs. Reflection reverses bulges; bounds/area/tolerance must follow units.
export function mapAperture(document: GeometryDocument, m: Similarity): GeometryDocument {
  const scale = Math.hypot(m.a, m.b),
    det = m.a * m.d - m.b * m.c;
  if (
    !Object.values(m).every(Number.isFinite) ||
    !(scale > 0) ||
    Math.abs(Math.hypot(m.c, m.d) - scale) > scale * 1e-10 ||
    Math.abs(m.a * m.c + m.b * m.d) > scale * scale * 1e-10
  )
    throw new Error('Invalid aperture coordinate frame.');
  if (document.approximated && scale > 1 + 1e-10)
    throw new Error(
      'Cannot enlarge approximate aperture geometry beyond its admitted error budget.',
    );
  const point = (p: PointMm) => ({
    x: m.a * p.x + m.c * p.y + m.x,
    y: m.b * p.x + m.d * p.y + m.y,
  });
  const contours = document.contours.map((c) =>
    c.kind === 'circle'
      ? { ...c, centre: point(c.centre), radius: c.radius * scale }
      : {
          ...c,
          vertices: c.vertices.map(([x, y, b]): Vertex => {
            const p = point({ x, y });
            return [p.x, p.y, det < 0 ? -b : b];
          }),
        },
  );
  return freezeGeometry({
    shapes: [],
    contours,
    ...(document.contourParents ? { contourParents: document.contourParents } : {}),
    boundsMm: unionBounds(contours.map(contourBounds)),
    areaMm2: document.areaMm2 * Math.abs(det),
    components: document.components,
    holes: document.holes,
    approximated: document.approximated,
    toleranceMm: document.toleranceMm * scale,
  });
}
export function inverseFrame(m: Similarity): Similarity {
  const det = m.a * m.d - m.b * m.c;
  if (!Number.isFinite(det) || !det) throw new Error('Singular aperture frame.');
  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    x: (m.c * m.y - m.d * m.x) / det,
    y: (m.b * m.x - m.a * m.y) / det,
  };
}
export function apertureFrame(
  origin: PointMm,
  angleDegrees: number,
  scale = 1,
  mirror = 'N',
): Similarity {
  const angle = (angleDegrees * Math.PI) / 180,
    c = Math.cos(angle) * scale,
    s = Math.sin(angle) * scale;
  const mx = mirror.includes('X') ? -1 : 1,
    my = mirror.includes('Y') ? -1 : 1;
  return { a: c * mx, b: s * mx, c: -s * my, d: c * my, x: origin.x, y: origin.y };
}
export function validateApertureEdit(edit: ApertureEdit): void {
  if (
    !edit ||
    !['offset', 'dimensions', 'area', 'panes', 'grid', 'target', 'shape'].includes(edit.kind)
  )
    throw new Error('Unsupported stencil modification.');
  if (edit.kind === 'target') validateMixedUnits(edit.mixedUnits, ['width', 'height']);
  else if (edit.kind === 'shape') validateMixedUnits(edit.mixedUnits, shapeLengths);
  else if (edit.kind !== 'grid') validateStencilEditUnits(edit);
  const range = (v: number, min: number, max: number) => Number.isFinite(v) && v >= min && v <= max;
  if (
    (edit.kind === 'offset' && !range(edit.distanceMm, -1000, 1000)) ||
    (edit.kind === 'dimensions' &&
      (!range(edit.widthPercent, edit.mixedUnits?.width ? 0 : Number.MIN_VALUE, 1000) ||
        !range(edit.heightPercent, edit.mixedUnits?.height ? 0 : Number.MIN_VALUE, 1000))) ||
    (edit.kind === 'area' && !range(edit.reductionPercent, 0, 100 - Number.EPSILON * 100)) ||
    (edit.kind === 'panes' &&
      (!Number.isInteger(edit.rows) ||
        !Number.isInteger(edit.columns) ||
        !range(edit.rows, 1, 100) ||
        !range(edit.columns, 1, 100) ||
        edit.rows * edit.columns > 1000 ||
        !range(edit.webMm, 0, 1000) ||
        !range(edit.insetMm, 0, 1000) ||
        (edit.coveragePercent !== null && !range(edit.coveragePercent, Number.MIN_VALUE, 100))))
  )
    throw new Error('Invalid stencil dimensions.');
  if (
    edit.kind === 'target' &&
    (!range(edit.widthMm, edit.mixedUnits?.width ? 0 : Number.MIN_VALUE, 1000) ||
      !range(edit.heightMm, edit.mixedUnits?.height ? 0 : Number.MIN_VALUE, 1000))
  )
    throw new Error('Target dimensions must be above 0 and at most 1000 mm.');
  if (edit.kind === 'grid') validateGrid(edit);
  if (edit.kind !== 'shape') return;
  if (edit.reductionFirstPercent !== undefined && !validShapeReduction(edit.reductionFirstPercent))
    throw new Error('Reduction first must be from 0% to below 100%.');
  if (edit.shapeCoverage !== undefined) {
    if (!edit.shapeCoverage || !validShapeCoverage(edit.shapeCoverage.percent))
      throw new Error('Target coverage must be above 0% and at most 100%.');
    if (
      edit.shapeCoverage.adjust !== 'proportional' &&
      (!canLockShapeDimension(edit.shape) ||
        !['keepWidth', 'keepHeight'].includes(edit.shapeCoverage.adjust))
    )
      throw new Error('This replacement shape cannot keep that dimension fixed.');
  }
  if (edit.dimensionUnits !== undefined && !['percent', 'mm'].includes(edit.dimensionUnits))
    throw new Error('Invalid shape dimension units.');
  if (
    edit.patternPin &&
    ![edit.patternPin.entryId, edit.patternPin.revisionId].every(
      (v) => typeof v === 'string' && /^[a-zA-Z0-9-]{1,100}$/.test(v),
    )
  )
    throw new Error('Invalid custom shape revision pin.');
  if (edit.flipX !== undefined && typeof edit.flipX !== 'boolean')
    throw new Error('Invalid shape reflection.');
  if (
    ![
      'rectangle',
      'circle',
      'rounded',
      'obround',
      'library',
      'home',
      'crown',
      'v',
      'u',
      radiusInvertedHomePlateShape,
      radiusInvertedHomePlateThreeArcShape,
    ].includes(edit.shape) ||
    !range(edit.widthMm, edit.mixedUnits?.width ? 0 : Number.MIN_VALUE, 1000) ||
    !range(
      edit.heightMm,
      edit.mixedUnits?.height || (edit.shape === 'circle' && edit.mixedUnits?.width)
        ? 0
        : Number.MIN_VALUE,
      1000,
    ) ||
    !Number.isFinite(edit.radiusMm) ||
    edit.radiusMm < 0 ||
    !Number.isFinite(edit.rotationDegrees) ||
    !['centre', 'origin'].includes(edit.anchor) ||
    !edit.offset ||
    ![edit.offset.x, edit.offset.y].every((v) => Number.isFinite(v) && Math.abs(v) <= 1000)
  )
    throw new Error('Invalid aperture shape parameters.');
  if (edit.radiusInverted !== undefined) {
    if (!isRadiusInvertedHomePlateShape(edit.shape))
      throw new Error('Face proportions and inset are specific to Radius Inverted Home Plate.');
    const error = radiusInvertedParameterError(edit.radiusInverted);
    if (error) throw new Error(error);
  }
  if (['home', 'crown', 'v', 'u'].includes(edit.shape)) {
    if (
      edit.directionConfirmed !== true ||
      typeof edit.flipX !== 'boolean' ||
      !['mm', 'percent'].includes(edit.parameterUnits ?? '') ||
      !Number.isFinite(edit.depth) ||
      !Number.isFinite(edit.mouth) ||
      !Number.isFinite(edit.splitGapMm) ||
      (edit.splitGapMm ?? -1) < 0
    )
      throw new Error(
        'Review the directional end and enter finite depth, mouth and split parameters.',
      );
    const d = (edit.depth as number) * (edit.parameterUnits === 'percent' ? edit.widthMm / 100 : 1),
      n = (edit.mouth as number) * (edit.parameterUnits === 'percent' ? edit.heightMm / 100 : 1);
    if (
      !edit.mixedUnits &&
      edit.dimensionUnits !== 'percent' &&
      (d <= 0 ||
        d >= edit.widthMm ||
        n <= 0 ||
        n >= edit.heightMm ||
        (edit.splitGapMm as number) >= edit.widthMm)
    )
      throw new Error('Depth/mouth/split dimensions do not fit the directional aperture.');
  }
  if (edit.shape === 'circle' && edit.widthMm !== edit.heightMm)
    throw new Error('Circle width and height must agree.');
  if (
    edit.shape === 'rounded' &&
    ((edit.radiusMm <= 0 && !edit.mixedUnits?.radius) ||
      (!edit.mixedUnits &&
        edit.dimensionUnits !== 'percent' &&
        (!edit.shapeCoverage || edit.shapeCoverage.adjust === 'proportional') &&
        edit.radiusMm >= Math.min(edit.widthMm, edit.heightMm) / 2))
  )
    throw new Error(
      'Rounded radius must be positive and below half the shorter side; use obround at the limit.',
    );
  if (
    edit.shape === 'library' &&
    (!edit.pattern?.contours.length ||
      !edit.patternAnchor ||
      ![edit.patternAnchor.x, edit.patternAnchor.y].every(Number.isFinite) ||
      typeof edit.fit !== 'boolean')
  )
    throw new Error('Choose a saved library shape and anchor.');
}

// Area formulas follow the independent replacement coverage reference. A locked rounded
// rectangle also keeps its radius, whereas an obround radius follows its shorter side.
function solveShapeSpan(shape: ApertureShape, fixed: number, radius: number, area: number): number {
  if (shape === 'rounded') return (area + (4 - Math.PI) * radius ** 2) / fixed;
  if (shape !== 'obround') return area / fixed;
  const cornerLoss = 1 - Math.PI / 4;
  if (area >= (Math.PI / 4) * fixed ** 2) return area / fixed + cornerLoss * fixed;
  // Rationalise the smaller quadratic root to retain precision for small target areas.
  return (2 * area) / (fixed + Math.sqrt(fixed ** 2 - 4 * cornerLoss * area));
}

// Dimensions are measured before placement rotation, in the same frame as the editor's inputs.
export interface ShapeFitDimensions {
  readonly widthMm: number;
  readonly heightMm: number;
  readonly radiusMm?: number;
}

function shapeFit(shape: GeometryDocument, area?: number, radius?: number) {
  const scale = area === undefined ? 1 : Math.sqrt(area / shape.areaMm2);
  if (!Number.isFinite(scale) || scale <= 0)
    throw new Error('The replacement shape has no usable area for target coverage.');
  // The placement datum is already at zero. A similarity retains arcs and hole topology.
  const geometry =
    scale === 1 ? shape : mapAperture(shape, apertureFrame({ x: 0, y: 0 }, 0, scale));
  const bounds = geometry.boundsMm;
  if (!bounds) throw new Error('Replacement shape has no bounds.');
  return {
    geometry,
    dimensions: {
      widthMm: bounds.max.x - bounds.min.x,
      heightMm: bounds.max.y - bounds.min.y,
      ...(radius !== undefined ? { radiusMm: radius * scale } : {}),
    },
  };
}

export function editAperture(
  input: GeometryDocument,
  edit: ApertureEdit,
  referenceAreaMm2?: number,
): GeometryDocument {
  if (edit?.kind === 'shape') return fitReplacementShape(input, edit).geometry;
  validateApertureEdit(edit);
  if (edit.kind === 'grid') return advancedGrid(input, edit, referenceAreaMm2);
  if (edit.kind !== 'target') return modifyStencilOpening(input, edit);
  const bounds = input.boundsMm;
  if (!bounds) throw new Error('Aperture has no bounds.');
  const width = bounds.max.x - bounds.min.x,
    height = bounds.max.y - bounds.min.y;
  const targetWidth = mixedLength(edit.widthMm, edit.mixedUnits?.width, false, width);
  const targetHeight = mixedLength(edit.heightMm, edit.mixedUnits?.height, false, height);
  if (![targetWidth, targetHeight].every((v) => v > 0 && v <= 1000))
    throw new Error('Target dimensions must be above 0 and at most 1000 mm.');
  return modifyStencilOpening(input, {
    kind: 'dimensions',
    widthPercent: (100 * targetWidth) / width,
    heightPercent: (100 * targetHeight) / height,
  });
}

export function fitReplacementShape(
  input: GeometryDocument,
  edit: ShapeEdit,
): { geometry: GeometryDocument; dimensions: ShapeFitDimensions } {
  validateApertureEdit(edit);
  // Resolve nominal % and mm terms once, then reduce their linear sizes before generating
  // any contours. Area scales with the square of length. Placement offsets use the original frame.
  const coverage = edit.shapeCoverage;
  const targetArea = coverage ? input.areaMm2 * (coverage.percent / 100) : 0;
  const reductionScale = coverage ? 1 : Math.sqrt(1 - (edit.reductionFirstPercent ?? 0) / 100);
  if (isRadiusInvertedHomePlateShape(edit.shape)) {
    // The paired target frame aligns X with the shaped edge. Corner relief uses an
    // inscribed rectangle, while coverage still refers to the original pad area.
    const bounds = input.boundsMm;
    if (!bounds) throw new Error('Aperture has no bounds.');
    const pad = radiusInvertedPadFrame(input, 0);
    const profile =
      edit.shape === radiusInvertedHomePlateThreeArcShape
        ? radiusInvertedHomePlateThreeArcs
        : radiusInvertedHomePlate;
    const shape = profile(
      (pad.fit?.width ?? bounds.max.x - bounds.min.x) * reductionScale,
      (pad.fit?.height ?? bounds.max.y - bounds.min.y) * reductionScale,
      edit.radiusInverted,
    );
    if (pad.fit && coverage && targetArea > shape.areaMm2 * (1 + 1e-10))
      throw new Error(
        'Target coverage exceeds the fit inside the pad corners. Lower the percentage.',
      );
    const fitted = shapeFit(shape, coverage ? targetArea : undefined);
    return {
      ...fitted,
      geometry: transformGeometry(fitted.geometry, {
        angle: pad.fit ? (pad.angle * Math.PI) / 180 : 0,
        translation: pad.fit?.centre ?? geometryCentre(input),
      }),
    };
  }
  // Resolve each operand in the target's frame. Directional features use the finished shape
  // dimensions, while the outline, split, radius and placement refer to the original opening.
  if (edit.dimensionUnits === 'percent' || edit.mixedUnits) {
    const b = input.boundsMm;
    if (!b) throw new Error('Aperture has no bounds.');
    const w = b.max.x - b.min.x,
      h = b.max.y - b.min.y;
    const { mixedUnits, ...shape } = edit;
    const proportional = shape.dimensionUnits === 'percent';
    const width = mixedLength(shape.widthMm, mixedUnits?.width, proportional, w);
    const height =
      shape.shape === 'circle'
        ? width
        : mixedLength(shape.heightMm, mixedUnits?.height, proportional, h);
    const directional = ['home', 'crown', 'v', 'u'].includes(shape.shape);
    return fitReplacementShape(input, {
      ...shape,
      dimensionUnits: 'mm',
      widthMm: width,
      heightMm: height,
      radiusMm: mixedLength(shape.radiusMm, mixedUnits?.radius, proportional, Math.min(w, h)),
      splitGapMm: mixedLength(shape.splitGapMm ?? 0, mixedUnits?.split, proportional, w),
      offset: {
        x: mixedLength(shape.offset.x, mixedUnits?.offsetX, false, w),
        y: mixedLength(shape.offset.y, mixedUnits?.offsetY, false, h),
      },
      ...(directional && {
        parameterUnits: 'mm',
        depth: mixedLength(
          shape.depth as number,
          mixedUnits?.depth,
          shape.parameterUnits === 'percent',
          width,
        ),
        mouth: mixedLength(
          shape.mouth as number,
          mixedUnits?.mouth,
          shape.parameterUnits === 'percent',
          height,
        ),
      }),
    });
  }
  const radius = edit.radiusMm * reductionScale;
  const width =
    coverage?.adjust === 'keepHeight'
      ? solveShapeSpan(edit.shape, edit.heightMm, radius, targetArea)
      : edit.widthMm * reductionScale;
  const height =
    coverage?.adjust === 'keepWidth'
      ? solveShapeSpan(edit.shape, edit.widthMm, radius, targetArea)
      : edit.heightMm * reductionScale;
  if (coverage && coverage.adjust !== 'proportional') {
    if (![width, height].every((span) => Number.isFinite(span) && span > 0 && span <= 1000))
      throw new Error('Target coverage needs a dimension outside the supported range (0–1000 mm).');
    if (edit.shape === 'rounded' && radius >= Math.min(width, height) / 2)
      throw new Error('Target coverage cannot keep this side and corner radius fixed.');
  }
  let shape: GeometryDocument;
  let libraryAnchor = edit.patternAnchor;
  if (edit.shape === 'library') {
    shape = edit.pattern as GeometryDocument;
    if (edit.fit) {
      const centre = geometryCentre(shape),
        bounds = shape.boundsMm;
      if (!bounds || !libraryAnchor) throw new Error('Missing custom bounds or anchor.');
      libraryAnchor = {
        x: centre.x + ((libraryAnchor.x - centre.x) * width) / (bounds.max.x - bounds.min.x),
        y: centre.y + ((libraryAnchor.y - centre.y) * height) / (bounds.max.y - bounds.min.y),
      };
      shape = editAperture(shape, {
        kind: 'target',
        widthMm: width,
        heightMm: height,
      });
    } else if (libraryAnchor && reductionScale !== 1) {
      // Scale the pinned contours and their datum together to preserve an off-centre anchor.
      shape = mapAperture(shape, apertureFrame({ x: 0, y: 0 }, 0, reductionScale));
      libraryAnchor = { x: libraryAnchor.x * reductionScale, y: libraryAnchor.y * reductionScale };
    }
  } else if (['home', 'crown', 'v', 'u'].includes(edit.shape))
    shape = directionalAperture(
      edit.shape as DirectionalShape,
      width,
      height,
      (edit.depth as number) * (edit.parameterUnits === 'percent' ? width / 100 : reductionScale),
      (edit.mouth as number) * (edit.parameterUnits === 'percent' ? height / 100 : reductionScale),
      radius,
      (edit.splitGapMm ?? 0) * reductionScale,
    );
  else if (edit.shape === 'rounded') shape = roundedRectangle(width, height, radius);
  else
    shape = resolveExposures([
      {
        polarity: 'dark',
        shape:
          edit.shape === 'circle'
            ? { kind: 'circle', centre: { x: 0, y: 0 }, radius: width / 2 }
            : edit.shape === 'obround'
              ? {
                  kind: 'capsule',
                  start: {
                    x: width >= height ? -(width - height) / 2 : 0,
                    y: height > width ? -(height - width) / 2 : 0,
                  },
                  end: {
                    x: width >= height ? (width - height) / 2 : 0,
                    y: height > width ? (height - width) / 2 : 0,
                  },
                  radius: Math.min(width, height) / 2,
                }
              : {
                  kind: 'rectangle',
                  centre: { x: 0, y: 0 },
                  width,
                  height,
                },
      },
    ]);
  // Bounds centre is stable under resize; the library datum is kept for explicit source-origin placement.
  const anchor =
    edit.anchor === 'centre'
      ? geometryCentre(shape)
      : edit.shape === 'library'
        ? (libraryAnchor as PointMm)
        : { x: 0, y: 0 };
  const target = edit.anchor === 'centre' ? geometryCentre(input) : { x: 0, y: 0 };
  shape = transformGeometry(shape, { angle: 0, translation: { x: -anchor.x, y: -anchor.y } });
  const fitted = shapeFit(
    shape,
    coverage?.adjust === 'proportional' ? targetArea : undefined,
    edit.shape === 'rounded' ? radius : undefined,
  );
  return {
    ...fitted,
    geometry: transformGeometry(
      fitted.geometry,
      {
        angle: (edit.rotationDegrees * Math.PI) / 180,
        translation: { x: target.x + edit.offset.x, y: target.y + edit.offset.y },
      },
      edit.flipX ?? false,
    ),
  };
}
