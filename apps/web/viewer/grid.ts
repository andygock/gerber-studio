import type { Camera, Viewport } from './camera';

export interface GridOptions {
  enabled: boolean;
  spacingMm: number;
  majorEvery: number;
  style: 'lines' | 'dots';
  colour: string;
}
export const defaultGrid: GridOptions = {
  enabled: false,
  spacingMm: 1,
  majorEvery: 5,
  style: 'lines',
  colour: '#31464b',
};
export interface GridLine {
  readonly pixel: number;
  readonly major: boolean;
}
// Display coarser multiples at distant zooms, preserving the world-zero anchor and at least 8 CSS px
// between lines. This is a visual aid only: it never quantises geometry, coordinates or measurements.
export function gridPlan(camera: Camera, viewport: Viewport, grid: GridOptions) {
  if (
    !grid.enabled ||
    !Number.isFinite(grid.spacingMm) ||
    grid.spacingMm <= 0 ||
    !Number.isFinite(camera.pixelsPerMm) ||
    camera.pixelsPerMm <= 0
  )
    return null;
  const multiplier =
    10 ** Math.max(0, Math.ceil(Math.log10(8 / (grid.spacingMm * camera.pixelsPerMm))));
  const stepMm = grid.spacingMm * multiplier;
  const axis = (centre: number, length: number, reverse: boolean): GridLine[] => {
    const half = length / (2 * camera.pixelsPerMm);
    const first = Math.ceil((centre - half) / stepMm),
      last = Math.floor((centre + half) / stepMm);
    const result: GridLine[] = [];
    // Guard against pathological viewport sizes and loss of integer precision at extreme world offsets.
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || last - first > 1000)
      return result;
    for (let index = first; index <= last; index++)
      result.push({
        pixel: length / 2 + (index * stepMm - centre) * camera.pixelsPerMm * (reverse ? -1 : 1),
        major: index % grid.majorEvery === 0,
      });
    return result;
  };
  return {
    stepMm,
    x: axis(camera.centre.x, viewport.width, false),
    y: axis(camera.centre.y, viewport.height, true),
  };
}
export function drawGrid(
  context: CanvasRenderingContext2D,
  camera: Camera,
  viewport: Viewport,
  grid: GridOptions,
): void {
  const plan = gridPlan(camera, viewport, grid);
  if (!plan) return;
  context.strokeStyle = grid.colour;
  context.fillStyle = grid.colour;
  context.lineWidth = 1;
  if (grid.style === 'dots') {
    // Density and viewport bounds cap work; dot mode remains inexpensive on very large monitors.
    let count = 0;
    for (const x of plan.x)
      for (const y of plan.y) {
        if (++count > 30000) break;
        const size = x.major && y.major ? 2 : 1;
        context.fillRect(x.pixel, y.pixel, size, size);
      }
  } else
    for (const major of [false, true]) {
      context.globalAlpha = major ? 1 : 0.45;
      context.beginPath();
      for (const line of plan.x.filter((line) => line.major === major)) {
        context.moveTo(line.pixel, 0);
        context.lineTo(line.pixel, viewport.height);
      }
      for (const line of plan.y.filter((line) => line.major === major)) {
        context.moveTo(0, line.pixel);
        context.lineTo(viewport.width, line.pixel);
      }
      context.stroke();
    }
  context.globalAlpha = 1;
}
