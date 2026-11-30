import { type GeometryDocument, selectionItems } from '@gerber-studio/geometry';
import { expect, it, vi } from 'vitest';
import { drawGroupConnectors, highlightColours } from '../../apps/web/viewer/selection-highlight';

it('draws every candidate connector at fixed screen width, with distinct accepted and hover styles', () => {
  const geometry: GeometryDocument = {
    contours: [0, 2, 4, 6].map((x) => ({
      kind: 'circle',
      depth: 0,
      centre: { x, y: 0 },
      radius: 0.2,
    })),
    shapes: [],
    boundsMm: null,
    areaMm2: 0,
    components: 0,
    holes: 0,
    approximated: false,
    toleranceMm: 0.005,
  };
  const items = selectionItems(geometry);
  const moves = vi.fn(),
    lines = vi.fn(),
    dash = vi.fn();
  const strokes: { colour: string; alpha: number; width: number }[] = [];
  const context = {
    globalAlpha: 1,
    lineWidth: 1,
    strokeStyle: '',
    beginPath: vi.fn(),
    moveTo: moves,
    lineTo: lines,
    setLineDash: dash,
    stroke() {
      strokes.push({ colour: this.strokeStyle, alpha: this.globalAlpha, width: this.lineWidth });
    },
  };
  const pairs = [
    ['item-0', 'item-1'],
    ['item-1', 'item-2'],
    ['item-2', 'item-3'],
  ] as const;
  drawGroupConnectors(
    context as unknown as CanvasRenderingContext2D,
    items,
    pairs,
    20,
    'candidate',
  );
  // AB, BC and CD all have a line even though B and C participate twice.
  expect(moves.mock.calls).toEqual([
    [0, 0],
    [2, 0],
    [4, 0],
  ]);
  expect(lines.mock.calls).toEqual([
    [2, 0],
    [4, 0],
    [6, 0],
  ]);
  expect(strokes.at(-1)).toEqual({
    colour: highlightColours.matchOutline,
    alpha: 0.4,
    width: 1 / 20,
  });
  expect(context.globalAlpha).toBe(1);
  expect(dash.mock.calls.at(-1)).toEqual([[]]);
  drawGroupConnectors(context as unknown as CanvasRenderingContext2D, items, [pairs[0]], 5);
  expect(strokes.at(-1)).toEqual({ colour: highlightColours.selected, alpha: 0.85, width: 1 / 5 });
  drawGroupConnectors(
    context as unknown as CanvasRenderingContext2D,
    items,
    [pairs[1]],
    5,
    'hover',
  );
  expect(strokes.at(-1)?.colour).toBe(highlightColours.hover);
  moves.mockClear();
  lines.mockClear();
  drawGroupConnectors(
    context as unknown as CanvasRenderingContext2D,
    items,
    [['item-2', 'item-0', 'item-1'], ['item-3']],
    5,
  );
  // A three-pad set links centres in correspondence order. A lone pad needs no line.
  expect(moves.mock.calls).toEqual([[4, 0]]);
  expect(lines.mock.calls).toEqual([
    [0, 0],
    [2, 0],
  ]);
  expect(geometry.areaMm2).toBe(0);
  expect(geometry.contours).toHaveLength(4);
});
