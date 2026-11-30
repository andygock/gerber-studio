import {
  bulgeArc,
  containsPoint,
  findPatternMatches,
  resolveExposures,
  selectionItems,
  type Vertex,
} from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';
import { transformGeometry } from '../../apps/web/artwork/replacement';
import {
  radiusInvertedHomePlate,
  radiusInvertedHomePlateShape,
  radiusInvertedHomePlateThreeArcShape,
  radiusInvertedHomePlateThreeArcs,
  radiusInvertedPadFrame,
} from '../../apps/web/artwork/stencil-directional';
import {
  type StencilModification,
  stencilOperands,
  validateStencilModification,
} from '../../apps/web/artwork/stencil-modifications';
import { selectedStencilPairs, stencilPairFrames } from '../../apps/web/artwork/stencil-pairs';
import { roundedRectangle } from '../../apps/web/artwork/stencil-primitives';

// Independent reference: rigidly rotated 4×2 pads, centres 10 mm apart. Home cuts two
// triangles totalling .5 mm². Area is 7.5 at every angle, and 15 per pair (ezdxf checked).
const placements = [
  { angle: 0, x: 0, y: 0 },
  { angle: 0, x: 10, y: 0 },
  { angle: 90, x: 0, y: 20 },
  { angle: 90, x: 0, y: 30 },
  { angle: 37, x: 40, y: 20 },
  {
    angle: 37,
    x: 40 + 10 * Math.cos((37 * Math.PI) / 180),
    y: 20 + 10 * Math.sin((37 * Math.PI) / 180),
  },
];
const source =
  '%FSLAX66Y66*%\n%MOMM*%\n%ADD10R,4X2*%\nD10*\n' +
  placements
    .map((p) => `%LR${p.angle}*%\nX${Math.round(p.x * 1e6)}Y${Math.round(p.y * 1e6)}D03*`)
    .join('\n') +
  '\nM02*';
const parsed = interpretGerber(source).geometry;
if (!parsed) throw new Error('Missing pair reference');
const base = parsed;
const items = selectionItems(base);
const ids = placements.map((p) => {
  const item = items.find(
    (i) =>
      Math.hypot(
        (i.bounds.min.x + i.bounds.max.x) / 2 - p.x,
        (i.bounds.min.y + i.bounds.max.y) / 2 - p.y,
      ) < 1e-5,
  );
  if (!item) throw new Error('Missing independently placed pad');
  return item.id;
});
const recipe = {
  version: 1,
  mode: 'resolved',
  targets: ids,
  flashesOnly: false,
  pairing: {
    pairs: [
      [ids[0] as string, ids[1] as string],
      [ids[2] as string, ids[3] as string],
      [ids[4] as string, ids[5] as string],
    ],
    facing: 'inward',
  },
  edit: {
    kind: 'shape',
    shape: 'home',
    dimensionUnits: 'percent',
    widthMm: 100,
    heightMm: 100,
    radiusMm: 0,
    depth: 25,
    mouth: 50,
    parameterUnits: 'percent',
    splitGapMm: 0,
    rotationDegrees: 0,
    flipX: false,
    directionConfirmed: true,
    anchor: 'centre',
    offset: { x: 0, y: 0 },
  },
} satisfies StencilModification;

it('uses actual match groups for rotated pairs, deduplicates symmetry and retains selected scope', () => {
  const result = findPatternMatches(items, ids.slice(0, 2), { toleranceMm: 0.001 });
  expect(result.status).toBe('complete');
  expect(result.matches).toHaveLength(2);
  const groups = [ids.slice(0, 2), ...result.matches.map((match) => match.itemIds)];
  expect(selectedStencilPairs(ids, [...groups, [...(groups[0] ?? [])].reverse()])).toHaveLength(3);
  expect(selectedStencilPairs(ids.slice(0, 2), groups)).toHaveLength(1);
  expect(() => selectedStencilPairs(ids.slice(0, 3), groups)).toThrow('incomplete');
  expect(() =>
    selectedStencilPairs(
      ['a', 'b', 'c'],
      [
        ['a', 'b'],
        ['b', 'c'],
      ],
    ),
  ).toThrow('Overlapping');
  expect(() => selectedStencilPairs(ids)).toThrow('two-pad search');
  expect(
    selectedStencilPairs(
      ['a', 'b'],
      [
        ['a', 'b'],
        ['b', 'c'],
      ],
    ),
  ).toEqual([['a', 'b']]);
});

it.each(['inward', 'outward'] as const)(
  'sizes and faces horizontal/vertical/oblique pairs %s',
  (facing) => {
    const rows = stencilOperands(base, {
      ...recipe,
      pairing: { pairs: recipe.pairing?.pairs ?? [], facing },
    });
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i],
        p = placements[i];
      if (!row || !p) throw new Error('Missing paired reference row');
      expect(row.output.areaMm2).toBeCloseTo(7.5, 6);
      // Unrotate independently. Full-height edge is at -X for +X-facing home plates;
      // the nose has ±.5 endpoints, rather than the original ±1 corners.
      const c = Math.cos((p.angle * Math.PI) / 180),
        s = Math.sin((p.angle * Math.PI) / 180);
      const vertices = row.output.contours.flatMap((contour) =>
        contour.kind === 'circle' ? [] : contour.vertices,
      );
      const points = vertices.map(([x, y]) => ({
        x: (x - p.x) * c + (y - p.y) * s,
        y: -(x - p.x) * s + (y - p.y) * c,
      }));
      expect(Math.max(...points.map((v) => v.x)) - Math.min(...points.map((v) => v.x))).toBeCloseTo(
        4,
        6,
      );
      expect(Math.max(...points.map((v) => v.y)) - Math.min(...points.map((v) => v.y))).toBeCloseTo(
        2,
        6,
      );
      const noseX = (i % 2 === 0 ? 2 : -2) * (facing === 'outward' ? -1 : 1);
      expect(
        points.some((v) => Math.abs(v.x - noseX) < 1e-5 && Math.abs(Math.abs(v.y) - 0.5) < 1e-5),
      ).toBe(true);
    }
  },
);

it('rejects conflicting, missing, partial, forged and coincident pair ownership', () => {
  expect(() => validateStencilModification({ ...recipe, targets: ids.slice(0, 2) }, base)).toThrow(
    'cover every',
  );
  expect(() =>
    stencilPairFrames(base, 'resolved', {
      facing: 'inward',
      pairs: [[ids[0] as string, 'missing']],
    }),
  ).toThrow('Missing');
  expect(() =>
    stencilPairFrames(base, 'resolved', {
      facing: 'inward',
      pairs: [[ids[0] as string, ids[0] as string]],
    }),
  ).toThrow('overlapping');
  expect(() =>
    stencilPairFrames(base, 'resolved', { facing: 'up' as 'inward', pairs: [] }),
  ).toThrow('Invalid');
  expect(() =>
    stencilPairFrames(base, 'resolved', { facing: 'inward', pairs: [null] } as never),
  ).toThrow('Invalid');
});

it.each([
  { shape: radiusInvertedHomePlateShape, facing: 'inward' },
  { shape: radiusInvertedHomePlateShape, facing: 'outward' },
  { shape: radiusInvertedHomePlateThreeArcShape, facing: 'inward' },
  { shape: radiusInvertedHomePlateThreeArcShape, facing: 'outward' },
] as const)('replays $shape on rotated rectangles facing $facing', ({ shape, facing }) => {
  const shaped: StencilModification = {
    ...recipe,
    edit: { ...recipe.edit, shape },
    pairing: { pairs: recipe.pairing?.pairs ?? [], facing },
  };
  const rows = stencilOperands(base, shaped);
  for (const [i, row] of rows.entries()) {
    const p = placements[i];
    const contour = row.output.contours[0];
    if (!p || contour?.kind !== 'path') throw new Error('Missing radiused profile');
    // Independent DXF/area reference in docs/reference-fixtures/RADIUS-INVERTED-HOME-PLATE.md.
    expect(row.output.areaMm2).toBeCloseTo(6.976 - 0.14 * Math.PI, 6);
    expect(row.output.approximated).toBe(false);
    expect(row.output.holes).toBe(0);
    expect(row.output.components).toBe(1);
    const angle = (p.angle * Math.PI) / 180;
    const sign = (i % 2 === 0 ? 1 : -1) * (facing === 'inward' ? 1 : -1);
    const materialAt = (x: number, y: number) =>
      containsPoint(row.output, {
        x: p.x + x * sign * Math.cos(angle) - y * Math.sin(angle),
        y: p.y + x * sign * Math.sin(angle) + y * Math.cos(angle),
      });
    // Geometry may merge the two concave quarter arcs into a single semicircle.
    expect(materialAt(0.67, 0)).toBe(true);
    expect(materialAt(0.69, 0)).toBe(false);
    expect(materialAt(1.99, 0.8)).toBe(true);
    expect(contour.vertices.some(([, , bulge]) => bulge < 0)).toBe(true);
    if (shape === radiusInvertedHomePlateThreeArcShape)
      expect(contour.vertices.filter(([, , bulge]) => bulge !== 0)).toHaveLength(3);
    expect(row.output.boundsMm?.min.x).toBeGreaterThanOrEqual(
      (row.input.boundsMm?.min.x ?? 0) - 1e-8,
    );
    expect(row.output.boundsMm?.max.x).toBeLessThanOrEqual((row.input.boundsMm?.max.x ?? 0) + 1e-8);
  }
  const { pairing: _pairing, ...unpaired } = shaped;
  expect(() => stencilOperands(base, unpaired)).toThrow('complete rectangular pad pairing');
});

const asymmetricFace = {
  firstShoulderPercent: 25,
  notchWidthPercent: 60,
  secondShoulderPercent: 15,
  insetPercent: 28,
};

it.each([
  { width: 4, radius: 0.6, area: 6.536177028497429 },
  { width: 2, radius: 0.611548484848485, area: 3.321907245396631 },
  {
    width: 2,
    radius: 0.6497223214285714,
    area: 3.425575385659232,
    parameters: asymmetricFace,
    centreY: 0.085,
  },
])(
  'keeps all three arc joins tangent on a $width × 2 mm pad (area $area)',
  ({ width, radius, area, parameters, centreY }) => {
    const profile = radiusInvertedHomePlateThreeArcs(width, 2, parameters);
    const contour = profile.contours[0];
    if (contour?.kind !== 'path') throw new Error('Missing profile outline');
    const { vertices } = contour;
    expect(profile.approximated).toBe(false);
    expect(profile.areaMm2).toBeCloseTo(area, 10);
    expect(vertices.filter((v) => v[2] !== 0)).toHaveLength(3);
    expect(vertices.filter((v) => v[2] < 0)).toHaveLength(1);
    for (const [i, start] of vertices.entries()) {
      if (!start[2]) continue;
      const before = vertices[(i + vertices.length - 1) % vertices.length];
      const end = vertices[(i + 1) % vertices.length];
      const after = vertices[(i + 2) % vertices.length];
      if (!before || !end || !after) throw new Error('Missing arc neighbours');
      expect(before[2]).toBe(0);
      expect(end[2]).toBe(0);
      const arc = bulgeArc(start, end);
      const tangentDot = (p: typeof start, dx: number, dy: number) =>
        ((p[0] - arc.centre.x) * dx + (p[1] - arc.centre.y) * dy) /
        (arc.radius * Math.hypot(dx, dy));
      expect(tangentDot(start, start[0] - before[0], start[1] - before[1])).toBeCloseTo(0, 12);
      expect(tangentDot(end, after[0] - end[0], after[1] - end[1])).toBeCloseTo(0, 12);
      if (start[2] < 0) {
        expect(arc.radius).toBeCloseTo(radius, 12);
        expect(arc.centre.x - arc.radius).toBeCloseTo(
          (0.5 - (parameters?.insetPercent ?? 33) / 100) * width,
          12,
        );
        expect(arc.centre.y).toBeCloseTo(centreY ?? 0, 12);
      }
    }
  },
);

it('retains the assigned face bands and inline inset in the four-arc profile', () => {
  const profile = radiusInvertedHomePlate(2, 2, asymmetricFace);
  expect(profile.areaMm2).toBeCloseTo(3.3147188288372598, 12);
  expect(profile.approximated).toBe(false);
  expect(profile.boundsMm).toEqual({ min: { x: -1, y: -1 }, max: { x: 1, y: 1 } });
  expect(containsPoint(profile, { x: 0.43, y: 0.1 })).toBe(true);
  expect(containsPoint(profile, { x: 0.45, y: 0.1 })).toBe(false);
  expect(containsPoint(profile, { x: 0.95, y: -0.75 })).toBe(true);
  expect(containsPoint(profile, { x: 0.95, y: 0.85 })).toBe(true);
});

it('retains the envelope of shallow rectangular flashes when the pair axis crosses them obliquely', () => {
  const geometry = interpretGerber(
    '%FSLAX66Y66*%\n%MOMM*%\n%ADD10R,0.5X2*%\nD10*\nX0Y0D03*\nX10000000Y3000000D03*\nM02*',
  ).geometry;
  if (!geometry) throw new Error('Missing shallow flash reference');
  const targets = (geometry.sourceOperations ?? []).map((_, index) => String(index));
  const rows = stencilOperands(geometry, {
    ...recipe,
    mode: 'flashes',
    targets,
    edit: { ...recipe.edit, shape: radiusInvertedHomePlateShape },
    pairing: { pairs: selectedStencilPairs(targets), facing: 'inward' },
  });
  expect(rows).toHaveLength(2);
  for (const { input, output } of rows) {
    expect(output.areaMm2).toBeCloseTo(0.797800677968, 9);
    for (const side of ['min', 'max'] as const) {
      for (const axis of ['x', 'y'] as const) {
        expect(output.boundsMm?.[side][axis]).toBeCloseTo(input.boundsMm?.[side][axis] ?? NaN, 9);
      }
    }
    expect(output.approximated).toBe(false);
  }
});

const facetedPadVertices: Vertex[] = [
  [2, -2.1, 0],
  [2, 2.1, 0],
  [1.88, 2.38, 0],
  [1.6, 2.5, 0],
  [-1.6, 2.5, 0],
  [-1.88, 2.38, 0],
  [-2, 2.1, 0],
  [-2, -2.1, 0],
  [-1.88, -2.38, 0],
  [-1.6, -2.5, 0],
  [1.6, -2.5, 0],
  [1.88, -2.38, 0],
];

// The two-facet corner ratios are from the independent RIHP-CLIPPED-PADS reference.
it.each([radiusInvertedHomePlateShape, radiusInvertedHomePlateThreeArcShape] as const)(
  'fits %s inside faceted pads in rotated pairs',
  (shape) => {
    const pad = resolveExposures([
      {
        polarity: 'dark',
        shape: {
          kind: 'compound',
          contours: [{ kind: 'path', depth: 0, vertices: facetedPadVertices }],
        },
      },
    ]);
    const angle = Math.PI / 5;
    const board = resolveExposures(
      [0, 10].map((x) => ({
        polarity: 'dark' as const,
        shape: {
          kind: 'compound' as const,
          contours: transformGeometry(pad, {
            angle,
            translation: { x: x * Math.cos(angle), y: x * Math.sin(angle) },
          }).contours,
        },
      })),
    );
    const targets = selectionItems(board).map(({ id }) => id);
    const [first, second] = targets;
    if (!first || !second) throw new Error('Missing faceted pads.');
    const modified = {
      ...recipe,
      targets,
      pairing: { pairs: [[first, second]], facing: 'inward' },
      edit: { ...recipe.edit, shape },
    } satisfies StencilModification;
    for (const row of stencilOperands(board, modified)) {
      expect(row.output.approximated).toBe(false);
      expect(row.output.components).toBe(1);
      expect(row.output.holes).toBe(0);
      const local = transformGeometry(row.output, { angle: -angle, translation: { x: 0, y: 0 } });
      const bounds = local.boundsMm;
      if (!bounds) throw new Error('Missing fitted outline.');
      expect(bounds.max.x - bounds.min.x).toBeCloseTo(812 / 215, 6);
      expect(bounds.max.y - bounds.min.y).toBeCloseTo(203 / 43, 6);
      const outline = local.contours[0];
      expect(outline?.kind === 'path' && outline.vertices.some(([, , bulge]) => bulge !== 0)).toBe(
        true,
      );
    }
    expect(() =>
      stencilOperands(board, {
        ...modified,
        edit: { ...modified.edit, shapeCoverage: { percent: 100, adjust: 'proportional' } },
      }),
    ).toThrow('exceeds the fit');
  },
);

it('uses the conservative chord envelope for rounded pad corners', () => {
  const pad = roundedRectangle(4, 5, 0.4);
  const frame = radiusInvertedPadFrame(pad, 0);
  expect(frame.fit?.width).toBeCloseTo((4 * 41) / 45, 6);
  expect(frame.fit?.height).toBeCloseTo((5 * 41) / 45, 6);
});

// Subdivide the support lines without changing their mathematical half-planes.
it.each([false, true])('fits split sides with layer approximation=%s', (approximated) => {
  const pad = roundedRectangle(4, 5, 0.4);
  const split = facetedPadVertices.flatMap(([x, y, bulge], i): Vertex[] => {
    const [nx, ny] = facetedPadVertices[(i + 1) % facetedPadVertices.length] as Vertex;
    if (x !== nx && y !== ny) return [[x, y, bulge]];
    return Array.from({ length: 4 }, (_, j) => [x + ((nx - x) * j) / 4, y + ((ny - y) * j) / 4, 0]);
  });
  // Start the contour midway through a straight run to exercise the closing edge.
  const vertices = [...split.slice(2), ...split.slice(0, 2)];
  const { fit } = radiusInvertedPadFrame(
    {
      ...pad,
      approximated,
      toleranceMm: approximated ? 0.01 : 0,
      contours: [{ kind: 'path', depth: 0, vertices }],
    },
    0,
  );
  const scale = (20.3 - (approximated ? 0.01 * Math.sqrt(58) : 0)) / 21.5;
  expect(fit?.width).toBeCloseTo(4 * scale, 7);
  expect(fit?.height).toBeCloseTo(5 * scale, 7);
});
