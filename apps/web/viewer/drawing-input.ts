import type { DrawingPrimitive, PointMm } from '@gerber-studio/shared';
import { drawingPointLimit } from '../artwork/drawing';
import { type CoordinateFrame, toLocal, toWorld } from './coordinates';

export type DrawingKind = DrawingPrimitive['kind'];
// Tools are enabled at separate verified checkpoints; the shared prompt contract also supports dimensions.
export const drawingTools: readonly DrawingKind[] = ['line', 'polyline', 'rectangle', 'circle'];
export interface DrawingInput {
  readonly kind: DrawingKind;
  readonly points: readonly PointMm[];
  readonly width: number;
  readonly sides: number;
  readonly frame: CoordinateFrame;
}
export function drawingPrompt(input: DrawingInput): string {
  if (input.kind === 'circle')
    return `CIRCLE: ${input.points.length ? 'radius (mm) or point on circumference' : 'centre point'}`;
  if (input.kind === 'rectangle')
    return `RECTANGLE: ${input.points.length ? 'opposite corner' : 'first corner'}`;
  if (!input.points.length) return `${input.kind.toUpperCase()}: first point`;
  return `${input.kind.toUpperCase()}: next point${input.kind === 'polyline' ? ' / Close / Enter to finish' : ''}`;
}
// Typed coordinates and mouse picks share this reducer; owners/cancellation remain with the viewer.
export function drawingPoint(
  input: DrawingInput,
  point: PointMm,
): { input?: DrawingInput; primitive?: DrawingPrimitive } {
  if (input.points.length >= drawingPointLimit) throw new Error('Drawing point limit reached.');
  const points = [...input.points, point];
  const previous = input.points.at(-1);
  if (previous && Math.hypot(point.x - previous.x, point.y - previous.y) < 0.000001)
    throw new Error('Choose a distinct next point.');
  if (input.kind === 'line' && points.length === 2)
    return { primitive: { kind: 'line', points, width: input.width, closed: false } };
  if (input.kind === 'circle' && previous)
    return {
      primitive: {
        kind: 'circle',
        centre: previous,
        radius: Math.hypot(point.x - previous.x, point.y - previous.y),
      },
    };
  if (input.kind === 'rectangle' && previous) {
    const frame = { ...input.frame, origin: previous },
      local = toLocal(point, frame);
    if (Math.abs(local.x) < 0.000001 || Math.abs(local.y) < 0.000001)
      throw new Error('Rectangle needs non-zero width and height.');
    return {
      primitive: {
        kind: 'rectangle',
        origin: toWorld({ x: Math.min(0, local.x), y: Math.min(0, local.y) }, frame),
        width: Math.abs(local.x),
        height: Math.abs(local.y),
        angle: input.frame.angle,
      },
    };
  }
  return { input: { ...input, points } };
}
export function finishPolyline(input: DrawingInput, closed: boolean): DrawingPrimitive {
  if (input.kind !== 'polyline' || input.points.length < (closed ? 3 : 2))
    throw new Error('Pick at least two points (three to close).');
  return { kind: 'polyline', points: input.points, width: input.width, closed };
}

// Numeric radius is physical, irrespective of zoom/UCS. Reject bad input before discarding a live prompt.
export function drawingDimension(input: DrawingInput, text: string): DrawingPrimitive {
  const centre = input.points[0],
    radius = Number(text);
  if (
    input.kind !== 'circle' ||
    !centre ||
    !text.trim() ||
    !Number.isFinite(radius) ||
    radius <= 0 ||
    radius > 1_000_000
  )
    throw new Error('Specify a positive radius in mm after the centre.');
  return { kind: 'circle', centre, radius };
}
