import type { SelectionItem } from '@gerber-studio/geometry';
import type { BoundsMm } from '@gerber-studio/shared';

// Shared by canvas and legend; contrast outlines keep bright highlights legible on overlapping layer colours.
export const highlightColours = {
  source: '#ffd166',
  match: '#ff735a',
  matchOutline: '#ffe3c2',
  selected: '#ff4fd8',
  hover: '#67e8f9',
  contrast: '#101518',
  light: '#ffffff',
} as const;

// Screen-sized centre connectors show every candidate, including overlaps.
// Solid accepted pairs and cyan hover stay distinct from faint alternatives.
export function drawPairConnectors(
  context: CanvasRenderingContext2D,
  items: readonly SelectionItem[],
  pairs: readonly (readonly [string, string])[],
  scale: number,
  kind: 'selected' | 'candidate' | 'conflict' | 'hover' = 'selected',
) {
  if (!pairs.length) return;
  const lookup = new Map(items.map((item) => [item.id, item.centre]));
  const alpha = context.globalAlpha;
  context.globalAlpha = kind === 'candidate' ? 0.4 : kind === 'conflict' ? 0.65 : 0.85;
  context.setLineDash?.(kind === 'selected' ? [] : [3 / scale, 3 / scale]);
  context.beginPath();
  for (const [first, second] of pairs) {
    const a = lookup.get(first),
      b = lookup.get(second);
    if (!a || !b) continue;
    context.moveTo(a.x, a.y);
    context.lineTo(b.x, b.y);
  }
  // A narrow dark casing keeps the one-pixel line readable over bright artwork.
  context.lineWidth = 2.5 / scale;
  context.strokeStyle = highlightColours.contrast;
  context.stroke();
  context.lineWidth = 1 / scale;
  context.strokeStyle =
    kind === 'hover'
      ? highlightColours.hover
      : kind === 'conflict'
        ? highlightColours.source
        : kind === 'candidate'
          ? highlightColours.matchOutline
          : highlightColours.selected;
  context.stroke();
  context.globalAlpha = alpha;
  context.setLineDash?.([]);
}

/** Screen-sized corner brackets identify selection without altering the pad outline. */
export function drawSelectionCorners(
  context: CanvasRenderingContext2D,
  bounds: BoundsMm,
  scale: number,
) {
  const inset = 3 / scale,
    length = 5 / scale;
  context.setLineDash?.([]);
  context.beginPath();
  for (const [x, horizontal] of [
    [bounds.min.x - inset, 1],
    [bounds.max.x + inset, -1],
  ] as const)
    for (const [y, vertical] of [
      [bounds.min.y - inset, 1],
      [bounds.max.y + inset, -1],
    ] as const) {
      context.moveTo(x + horizontal * length, y);
      context.lineTo(x, y);
      context.lineTo(x, y + vertical * length);
    }
  context.lineWidth = 3 / scale;
  context.strokeStyle = highlightColours.contrast;
  context.stroke();
  context.lineWidth = 1.5 / scale;
  context.strokeStyle = highlightColours.light;
  context.stroke();
}
