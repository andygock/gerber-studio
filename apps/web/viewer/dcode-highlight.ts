import type { GeometryDocument } from '@gerber-studio/geometry';
import { strokeGeometry } from '@gerber-studio/renderer';

// Maximise separation from the nearest visible layer colour, rather than choosing a
// fixed accent that can coincide with user-configured artwork. The dark casing
// provides a second contrast cue when many layers exhaust the available palette.
export function dcodeHighlightColour(colours: readonly string[]): string {
  const rgb = (colour: string) => {
    const hex = colour.slice(1);
    return [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
  };
  const layers = colours.filter((colour) => /^#[\da-f]{6}$/i.test(colour)).map(rgb);
  const palette = ['#ffff00', '#ff00ff', '#00ffff', '#ff5000', '#80ff00', '#ffffff'];
  let chosen = palette[0] as string;
  let best = -1;
  for (const colour of palette) {
    const channels = rgb(colour);
    const separation = Math.min(
      ...layers.map((layer) =>
        channels.reduce((sum, channel, index) => sum + (channel - (layer[index] ?? 0)) ** 2, 0),
      ),
    );
    if (separation > best) {
      chosen = colour;
      best = separation;
    }
  }
  return chosen;
}

// Widths are CSS pixels converted to world mm, so zoom never makes the highlight
// hairline-thin. Two passes over all operands preserve the accent at shared edges.
export function drawDcodeHighlights(
  context: CanvasRenderingContext2D,
  geometries: readonly GeometryDocument[],
  pixelsPerMm: number,
  colour: string,
): void {
  if (!geometries.length) return;
  context.setLineDash([]);
  context.lineWidth = 7 / pixelsPerMm;
  for (const geometry of geometries) strokeGeometry(context, geometry, '#101518');
  context.lineWidth = 3 / pixelsPerMm;
  for (const geometry of geometries) strokeGeometry(context, geometry, colour);
}
