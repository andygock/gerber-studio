import type { DrawingPrimitive, PointMm } from '@gerber-studio/shared';
import { drawingPointLimit } from '../artwork/drawing';
import { type CoordinateFrame, toLocal, toWorld } from './coordinates';

export type DrawingKind = DrawingPrimitive['kind'];
// Tools are enabled at separate verified checkpoints; the shared prompt contract also supports dimensions.
export const drawingTools: readonly DrawingKind[] = [
  'line',
  'polyline',
  'rectangle',
  'circle',
  'polygon',
];
export interface DrawingInput {
  readonly kind: DrawingKind;
  readonly points: readonly PointMm[];
  readonly width: number;
  readonly sides: number;
  readonly frame: CoordinateFrame;
  readonly dimensionMode?: 'diameter' | 'rectangle';
}
export function drawingPrompt(input: DrawingInput): string {
  if (input.dimensionMode === 'rectangle') return 'RECTANGLE: width,height in mm';
  if (input.dimensionMode === 'diameter') return 'CIRCLE: diameter in mm';
  if (input.kind === 'polygon')
    return `POLYGON: ${!input.sides ? 'number of sides (3–256)' : input.points.length ? 'circumradius (mm) or vertex point' : 'centre point'}`;
  if (input.kind === 'circle')
    return `CIRCLE: ${input.points.length ? 'radius (mm) or point on circumference' : 'centre point'}`;
  if (input.kind === 'rectangle')
    return `RECTANGLE: ${input.points.length ? 'opposite corner / D Dimensions' : 'first corner'}`;
  if (!input.points.length) return `${input.kind.toUpperCase()}: first point`;
  return `${input.kind.toUpperCase()}: next point or length (mm)${input.kind === 'polyline' ? ' / Close / Enter to finish' : ''}`;
}
// Typed coordinates and mouse picks share this reducer; owners/cancellation remain with the viewer.
export function drawingPoint(
  input: DrawingInput,
  point: PointMm,
): { input?: DrawingInput; primitive?: DrawingPrimitive } {
  if (input.kind === 'polygon' && !input.sides)
    throw new Error('Specify the polygon side count first.');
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
  if (input.kind === 'polygon' && previous)
    return {
      primitive: {
        kind: 'polygon',
        centre: previous,
        radius: Math.hypot(point.x - previous.x, point.y - previous.y),
        sides: input.sides,
        angle: (Math.atan2(point.y - previous.y, point.x - previous.x) * 180) / Math.PI,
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
  if (input.kind === 'rectangle') {
    const origin = input.points[0],
      values = text
        .trim()
        .replace(/^D(?:IMENSIONS)?\s+/i, '')
        .split(',')
        .map(Number),
      width = values[0],
      height = values[1];
    if (
      !origin ||
      values.length !== 2 ||
      !width ||
      !height ||
      ![width, height].every((v) => Number.isFinite(v) && v > 0 && v <= 1_000_000)
    )
      throw new Error('Enter positive width,height in mm after the first corner.');
    return { kind: 'rectangle', origin, width, height, angle: input.frame.angle };
  }
  const centre = input.points[0],
    radius = Number(text);
  if (
    (input.kind !== 'circle' && input.kind !== 'polygon') ||
    !centre ||
    !text.trim() ||
    !Number.isFinite(radius) ||
    radius <= 0 ||
    radius > 1_000_000
  )
    throw new Error('Specify a positive radius in mm after the centre.');
  const physicalRadius = input.dimensionMode === 'diameter' ? radius / 2 : radius;
  return input.kind === 'polygon'
    ? { kind: 'polygon', centre, radius, sides: input.sides, angle: input.frame.angle }
    : { kind: 'circle', centre, radius: physicalRadius };
}

// Mouse constraints act in the captured UCS; exact typed coordinates and real object snaps take priority.
// Ortho projects to the dominant local axis. Polar preserves distance and rounds the local angle.
export function constrainDrawingPoint(
  point: PointMm,
  base: PointMm,
  frame: CoordinateFrame,
  ortho: boolean,
  increment: number,
): PointMm {
  const local = toLocal(point, { ...frame, origin: base });
  if (ortho)
    return toWorld(
      Math.abs(local.x) >= Math.abs(local.y) ? { x: local.x, y: 0 } : { x: 0, y: local.y },
      { ...frame, origin: base },
    );
  if (!(increment > 0)) return point;
  const distance = Math.hypot(local.x, local.y),
    angle =
      (Math.round((Math.atan2(local.y, local.x) * 180) / Math.PI / increment) *
        increment *
        Math.PI) /
      180;
  return toWorld(
    { x: distance * Math.cos(angle), y: distance * Math.sin(angle) },
    { ...frame, origin: base },
  );
}

// A distance-only answer follows the constrained cursor direction; zero direction defaults to UCS X.
export function drawingLengthPoint(input: DrawingInput, text: string, cursor: PointMm): PointMm {
  const base = input.points.at(-1),
    length = Number(text);
  if (!base || !text.trim() || !Number.isFinite(length) || length <= 0 || length > 1_000_000)
    throw new Error('Specify a positive length after the first point.');
  const dx = cursor.x - base.x,
    dy = cursor.y - base.y,
    distance = Math.hypot(dx, dy);
  return distance > 1e-12
    ? { x: base.x + (length * dx) / distance, y: base.y + (length * dy) / distance }
    : toWorld({ x: length, y: 0 }, { ...input.frame, origin: base });
}

// Partial/invalid drafts remain in the form; valid locks override mouse dimensions while blank axes follow it.
export function lockedDrawingPoint(
  input: DrawingInput,
  values: readonly string[],
  diameter: boolean,
  cursor: PointMm,
): PointMm | null {
  const base = input.points.at(-1);
  if (!base || !values.some((v) => v.trim())) return null;
  const local = toLocal(cursor, { ...input.frame, origin: base });
  const read = (index: number, live: number) =>
    values[index]?.trim() ? Number(values[index]) : live;
  let point: PointMm;
  if (input.kind === 'rectangle') {
    const x = read(0, Math.abs(local.x)),
      y = read(1, Math.abs(local.y));
    if (!(x > 0 && y > 0)) return null;
    point = { x: x * (local.x < 0 ? -1 : 1), y: y * (local.y < 0 ? -1 : 1) };
  } else {
    let length = read(0, Math.hypot(local.x, local.y));
    if (diameter && input.kind === 'circle') length /= 2;
    const angle =
      input.kind === 'line' || input.kind === 'polyline'
        ? (read(1, (Math.atan2(local.y, local.x) * 180) / Math.PI) * Math.PI) / 180
        : Math.atan2(local.y, local.x);
    if (!(length > 0)) return null;
    point = { x: length * Math.cos(angle), y: length * Math.sin(angle) };
  }
  if (![point.x, point.y].every(Number.isFinite)) return null;
  return toWorld(point, { ...input.frame, origin: base });
}
