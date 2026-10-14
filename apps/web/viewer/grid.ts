import type { Camera, Viewport } from './camera';
import { screenToWorld, worldToScreen } from './camera';
import { type CoordinateFrame, toLocal, toWorld, worldFrame } from './coordinates';

export interface GridOptions {
  enabled: boolean;
  units: 'mm' | 'in';
  // Geometry stays in world mm; UCS grid planning uses local mm. Units affect entry/display and presets.
  spacingMm: number;
  majorEvery: number;
  style: 'lines' | 'dots';
  colour: string;
}
export const defaultGrid: GridOptions = {
  enabled: false,
  units: 'mm',
  spacingMm: 1,
  majorEvery: 5,
  style: 'lines',
  colour: '#31464b',
};

// Decimal inch presets deliberately use ten 0.1-inch divisions per inch, never fractional rulers.
// Switching unit presets changes only this visual grid, not artwork or measurement coordinates.
export function gridUnitPreset(grid: GridOptions, units: GridOptions['units']): GridOptions {
  return {
    ...grid,
    units,
    spacingMm: units === 'in' ? 2.54 : 1,
    majorEvery: units === 'in' ? 10 : 5,
  };
}
export function cycleGrid(grid: GridOptions): GridOptions {
  if (!grid.enabled)
    return { ...(grid.units === 'mm' ? grid : gridUnitPreset(grid, 'mm')), enabled: true };
  return grid.units === 'mm' ? gridUnitPreset(grid, 'in') : { ...grid, enabled: false };
}
// Formatting removes binary conversion noise only; the physical spacing stays unrounded in the planner.
export function gridDisplaySpacing(spacingMm: number, units: GridOptions['units']): number {
  return Number((spacingMm / (units === 'in' ? 25.4 : 1)).toPrecision(12));
}
export interface GridLine {
  readonly pixel: number;
  readonly major: boolean;
}
// Display coarser multiples at distant zooms, preserving the planner's zero anchor and at least 8 CSS px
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
  frame: CoordinateFrame = worldFrame,
): void {
  if (frame.origin.x !== 0 || frame.origin.y !== 0 || frame.angle !== 0) {
    drawFrameGrid(context, camera, viewport, grid, frame);
    return;
  }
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

// Inverse-transform viewport corners to bound all visible local grid lines. The virtual axis-aligned
// viewport retains the existing spacing/integer/work guards; only drawing coordinates are transformed.
export function gridFramePlan(
  camera: Camera,
  viewport: Viewport,
  grid: GridOptions,
  frame: CoordinateFrame,
) {
  const corners = [0, viewport.width].flatMap((x) =>
    [0, viewport.height].map((y) => toLocal(screenToWorld({ x, y }, camera, viewport), frame)),
  );
  const min = { x: Math.min(...corners.map((p) => p.x)), y: Math.min(...corners.map((p) => p.y)) };
  const max = { x: Math.max(...corners.map((p) => p.x)), y: Math.max(...corners.map((p) => p.y)) };
  const localCamera = { ...camera, centre: { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 } };
  const virtual = {
    width: (max.x - min.x) * camera.pixelsPerMm,
    height: (max.y - min.y) * camera.pixelsPerMm,
  };
  const plan = gridPlan(localCamera, virtual, grid);
  if (!plan) return null;
  return {
    stepMm: plan.stepMm,
    min,
    max,
    x: plan.x.map((line) => ({
      value: localCamera.centre.x + (line.pixel - virtual.width / 2) / camera.pixelsPerMm,
      major: line.major,
    })),
    y: plan.y.map((line) => ({
      value: localCamera.centre.y + (virtual.height / 2 - line.pixel) / camera.pixelsPerMm,
      major: line.major,
    })),
  };
}
function drawFrameGrid(
  context: CanvasRenderingContext2D,
  camera: Camera,
  viewport: Viewport,
  grid: GridOptions,
  frame: CoordinateFrame,
) {
  const plan = gridFramePlan(camera, viewport, grid, frame);
  if (!plan) return;
  const screen = (x: number, y: number) =>
    worldToScreen(toWorld({ x, y }, frame), camera, viewport);
  context.strokeStyle = grid.colour;
  context.fillStyle = grid.colour;
  context.lineWidth = 1;
  if (grid.style === 'dots') {
    let count = 0;
    dots: for (const x of plan.x)
      for (const y of plan.y) {
        if (++count > 30000) break dots;
        const p = screen(x.value, y.value);
        if (p.x < 0 || p.y < 0 || p.x > viewport.width || p.y > viewport.height) continue;
        const size = x.major && y.major ? 2 : 1;
        context.fillRect(p.x, p.y, size, size);
      }
  } else
    for (const major of [false, true]) {
      context.globalAlpha = major ? 1 : 0.45;
      context.beginPath();
      for (const x of plan.x.filter((line) => line.major === major)) {
        const a = screen(x.value, plan.min.y),
          b = screen(x.value, plan.max.y);
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
      }
      for (const y of plan.y.filter((line) => line.major === major)) {
        const a = screen(plan.min.x, y.value),
          b = screen(plan.max.x, y.value);
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
      }
      context.stroke();
    }
  context.globalAlpha = 1;
}
