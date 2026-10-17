import {
  contourBounds,
  freezeGeometry,
  type GeometryDocument,
  resolveExposures,
  unionBounds,
  type Vertex,
} from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';
import { geometryCentre, transformGeometry } from './replacement';
import { modifyStencilOpening, type StencilEdit } from './stencil';
import { type DirectionalShape, directionalAperture } from './stencil-directional';
import { advancedGrid, type GridEdit, validateGrid } from './stencil-grid';
import { roundedRectangle } from './stencil-primitives';

// Shape dimensions use frame mm for legacy recipes, or original-opening percentages when specified.
// Library snapshots carry all holes and their anchor; offsets always remain frame mm.
export type ApertureShape =
  | 'rectangle'
  | 'circle'
  | 'rounded'
  | 'obround'
  | 'library'
  | DirectionalShape;
export interface ShapeEdit {
  readonly kind: 'shape';
  // Percent mode reuses the dimension fields (including mm-suffixed names) as percentages.
  // Width/height/split resolve against original frame bounds; radius uses the shorter original side.
  readonly dimensionUnits?: 'percent' | 'mm';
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
}
export type ApertureEdit =
  | StencilEdit
  | GridEdit
  | { readonly kind: 'target'; readonly widthMm: number; readonly heightMm: number }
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
  const range = (v: number, min: number, max: number) => Number.isFinite(v) && v >= min && v <= max;
  if (
    (edit.kind === 'offset' && !range(edit.distanceMm, -1000, 1000)) ||
    (edit.kind === 'dimensions' &&
      ![edit.widthPercent, edit.heightPercent].every((v) => range(v, Number.MIN_VALUE, 1000))) ||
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
  const positive = (v: number) => Number.isFinite(v) && v > 0 && v <= 1000;
  if (edit.kind === 'target' && (!positive(edit.widthMm) || !positive(edit.heightMm)))
    throw new Error('Target dimensions must be above 0 and at most 1000 mm.');
  if (edit.kind === 'grid') validateGrid(edit);
  if (edit.kind !== 'shape') return;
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
    !['rectangle', 'circle', 'rounded', 'obround', 'library', 'home', 'crown', 'v', 'u'].includes(
      edit.shape,
    ) ||
    ![edit.widthMm, edit.heightMm].every(positive) ||
    !Number.isFinite(edit.radiusMm) ||
    edit.radiusMm < 0 ||
    !Number.isFinite(edit.rotationDegrees) ||
    !['centre', 'origin'].includes(edit.anchor) ||
    !edit.offset ||
    ![edit.offset.x, edit.offset.y].every((v) => Number.isFinite(v) && Math.abs(v) <= 1000)
  )
    throw new Error('Invalid aperture shape parameters.');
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
    (edit.radiusMm <= 0 ||
      (edit.dimensionUnits !== 'percent' &&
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
export function editAperture(
  input: GeometryDocument,
  edit: ApertureEdit,
  referenceAreaMm2?: number,
): GeometryDocument {
  // Resolve proportions before physical validation; stored recipes keep their original percentages.
  if (edit.kind === 'shape' && edit.dimensionUnits === 'percent') {
    const b = input.boundsMm;
    if (!b) throw new Error('Aperture has no bounds.');
    const w = b.max.x - b.min.x,
      h = b.max.y - b.min.y;
    return editAperture(
      input,
      {
        ...edit,
        dimensionUnits: 'mm',
        widthMm: (edit.widthMm * w) / 100,
        heightMm: edit.shape === 'circle' ? (edit.widthMm * w) / 100 : (edit.heightMm * h) / 100,
        radiusMm: (edit.radiusMm * Math.min(w, h)) / 100,
        splitGapMm: ((edit.splitGapMm ?? 0) * w) / 100,
      },
      referenceAreaMm2,
    );
  }
  validateApertureEdit(edit);
  if (edit.kind === 'grid') return advancedGrid(input, edit, referenceAreaMm2);
  const bounds = input.boundsMm;
  if (!bounds) throw new Error('Aperture has no bounds.');
  if (edit.kind === 'target')
    return modifyStencilOpening(input, {
      kind: 'dimensions',
      widthPercent: (100 * edit.widthMm) / (bounds.max.x - bounds.min.x),
      heightPercent: (100 * edit.heightMm) / (bounds.max.y - bounds.min.y),
    });
  if (edit.kind !== 'shape') return modifyStencilOpening(input, edit);
  let shape: GeometryDocument;
  let libraryAnchor = edit.patternAnchor;
  if (edit.shape === 'library') {
    shape = edit.pattern as GeometryDocument;
    if (edit.fit) {
      const centre = geometryCentre(shape),
        bounds = shape.boundsMm;
      if (!bounds || !libraryAnchor) throw new Error('Missing custom bounds or anchor.');
      libraryAnchor = {
        x: centre.x + ((libraryAnchor.x - centre.x) * edit.widthMm) / (bounds.max.x - bounds.min.x),
        y:
          centre.y + ((libraryAnchor.y - centre.y) * edit.heightMm) / (bounds.max.y - bounds.min.y),
      };
      shape = editAperture(shape, {
        kind: 'target',
        widthMm: edit.widthMm,
        heightMm: edit.heightMm,
      });
    }
  } else if (['home', 'crown', 'v', 'u'].includes(edit.shape))
    shape = directionalAperture(
      edit.shape as DirectionalShape,
      edit.widthMm,
      edit.heightMm,
      (edit.depth as number) * (edit.parameterUnits === 'percent' ? edit.widthMm / 100 : 1),
      (edit.mouth as number) * (edit.parameterUnits === 'percent' ? edit.heightMm / 100 : 1),
      edit.radiusMm,
      edit.splitGapMm ?? 0,
    );
  else if (edit.shape === 'rounded')
    shape = roundedRectangle(edit.widthMm, edit.heightMm, edit.radiusMm);
  else
    shape = resolveExposures([
      {
        polarity: 'dark',
        shape:
          edit.shape === 'circle'
            ? { kind: 'circle', centre: { x: 0, y: 0 }, radius: edit.widthMm / 2 }
            : edit.shape === 'obround'
              ? {
                  kind: 'capsule',
                  start: {
                    x: edit.widthMm >= edit.heightMm ? -(edit.widthMm - edit.heightMm) / 2 : 0,
                    y: edit.heightMm > edit.widthMm ? -(edit.heightMm - edit.widthMm) / 2 : 0,
                  },
                  end: {
                    x: edit.widthMm >= edit.heightMm ? (edit.widthMm - edit.heightMm) / 2 : 0,
                    y: edit.heightMm > edit.widthMm ? (edit.heightMm - edit.widthMm) / 2 : 0,
                  },
                  radius: Math.min(edit.widthMm, edit.heightMm) / 2,
                }
              : {
                  kind: 'rectangle',
                  centre: { x: 0, y: 0 },
                  width: edit.widthMm,
                  height: edit.heightMm,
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
  return transformGeometry(
    shape,
    {
      angle: (edit.rotationDegrees * Math.PI) / 180,
      translation: { x: target.x + edit.offset.x, y: target.y + edit.offset.y },
    },
    edit.flipX ?? false,
  );
}
