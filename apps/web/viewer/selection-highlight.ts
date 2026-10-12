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
