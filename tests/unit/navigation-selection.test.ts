import {
  type Contour,
  type GeometryDocument,
  marqueeItems,
  selectionItems,
} from '@gerber-studio/geometry';
import { expect, test } from 'vitest';
import { applySelection, crossingItems, selectionOperation } from '../../apps/web/viewer/selection';

// Independent analytical inputs from NAVIGATION_PROFILES.md; no production Gerber conversion is used.
const document = (contours: Contour[]): GeometryDocument => ({
  contours,
  shapes: [],
  boundsMm: null,
  areaMm2: 0,
  holes: 0,
  components: 0,
  toleranceMm: 0,
  approximated: false,
});
const rectangle = (x1: number, y1: number, x2: number, y2: number) => ({
  min: { x: x1, y: y1 },
  max: { x: x2, y: y2 },
});
const circle = (radius: number, depth = 0): Contour => ({
  kind: 'circle',
  centre: { x: 0, y: 0 },
  radius,
  depth,
});

test('crossing queries distinguish material, holes, true arc intersections and bounding-box false positives', () => {
  const unit = selectionItems(document([circle(1)]));
  expect(crossingItems(unit, rectangle(0.8, 0.8, 1, 1))).toEqual([]);
  expect(crossingItems(unit, rectangle(0.9, -0.1, 1.1, 0.1))).toEqual(['item-0']);
  expect(crossingItems(unit, rectangle(1, -0.1, 1.1, 0.1))).toEqual(['item-0']);
  expect(marqueeItems(unit, rectangle(0.9, -0.1, 1.1, 0.1))).toEqual([]);
  expect(marqueeItems(unit, rectangle(-1, -1, 1, 1))).toEqual(['item-0']);
  const ring = selectionItems(document([circle(4), circle(2, 1)]));
  expect(crossingItems(ring, rectangle(-1, -1, 1, 1))).toEqual([]);
  expect(crossingItems(ring, rectangle(1.9, -0.1, 2.1, 0.1))).toEqual(['item-0']);
});
test('crossing tests finite bulge arcs and lines without display tessellation', () => {
  // CCW upper semicircle from (1,0) to (-1,0), closed by its diameter; area π/2.
  const half = selectionItems(
    document([
      {
        kind: 'path',
        vertices: [
          [1, 0, 1],
          [-1, 0, 0],
        ],
        depth: 0,
      },
    ]),
  );
  expect(crossingItems(half, rectangle(-0.1, 0.9, 0.1, 1.1))).toEqual(['item-0']);
  expect(crossingItems(half, rectangle(-0.1, -0.2, 0.1, -0.1))).toEqual([]);
  expect(crossingItems(half, rectangle(-0.1, -0.1, 0.1, 0.1))).toEqual(['item-0']);
});
test('profile selection modifiers preserve native AutoCAD remove, Fusion Ctrl and Altium Shift toggle', () => {
  const shift = { ctrlKey: false, shiftKey: true };
  expect(selectionOperation(shift, 'autocad')).toBe('remove');
  expect(applySelection(['a', 'b'], ['a', 'c'], 'remove')).toEqual(['b']);
  expect(selectionOperation({ ctrlKey: false, shiftKey: false }, 'autocad')).toBe('add');
  expect(selectionOperation(shift, 'fusion360')).toBe('add');
  expect(selectionOperation(shift, 'altium')).toBe('toggle');
  expect(selectionOperation({ ctrlKey: false, metaKey: true, shiftKey: false }, 'solidworks')).toBe(
    'toggle',
  );
});
