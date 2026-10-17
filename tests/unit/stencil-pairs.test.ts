import { findPatternMatches, selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';
import {
  type StencilModification,
  stencilOperands,
  validateStencilModification,
} from '../../apps/web/artwork/stencil-modifications';
import { selectedStencilPairs, stencilPairFrames } from '../../apps/web/artwork/stencil-pairs';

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
const recipe: StencilModification = {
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
};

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
