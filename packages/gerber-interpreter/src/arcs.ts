import type { PointMm } from '@gerber-studio/shared';
import type { ArcMove } from './legacy.js';

const TAU = 2 * Math.PI;
export const DEFAULT_MAX_ARC_DEVIATION_MM = 0.005;

export interface ResolvedArc extends ArcMove {
  readonly start: PointMm;
  readonly end: PointMm;
}

export function directedSweep(start: number, end: number, direction: 1 | -1): number {
  const sweep = (direction * (end - start)) % TAU;
  return sweep < 0 ? sweep + TAU : sweep;
}

/** Ucamco's fuzzy arc band permits different radii, but still requires exact
 * endpoints and monotone traversal. Quadrant-sized endpoint circles avoid the
 * unstable centre corrections of a nearly complete circle.
 */
export function reconstructArc(
  start: PointMm,
  end: PointMm,
  centre: PointMm,
  sweep: number,
): readonly ResolvedArc[] {
  const radius = Math.hypot(start.x - centre.x, start.y - centre.y);
  const endRadius = Math.hypot(end.x - centre.x, end.y - centre.y);
  const startAngle = Math.atan2(start.y - centre.y, start.x - centre.x);
  const epsilon = Math.max(
    1e-10,
    Number.EPSILON * 64 * Math.max(radius, Math.abs(centre.x), Math.abs(centre.y)),
  );
  if (Math.abs(endRadius - radius) <= Number.EPSILON * radius * 8)
    return [{ start, end, centre, radius, startAngle, sweep }];
  const chordX = end.x - start.x;
  const chordY = end.y - start.y;
  const chord = Math.hypot(chordX, chordY);
  const centreX = centre.x - start.x;
  const centreY = centre.y - start.y;
  const alongChord = (centreX * chordX + centreY * chordY) / chord;
  const fromLine = Math.abs(centreX * chordY - centreY * chordX) / chord;
  // An exterior centre within the source deviation of the chord line has
  // no stable choice between a near-zero and a near-full sweep.
  if (
    chord === 0 ||
    ((alongChord <= 0 || alongChord >= chord) && fromLine <= Math.abs(endRadius - radius) + epsilon)
  )
    throw new Error('Rounded arc centre is too close to the chord line outside its endpoints.');
  const count = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2)));
  const result: ResolvedArc[] = [];
  let a = start;
  for (let n = 1; n <= count; n++) {
    const angle = startAngle + (sweep * n) / count;
    const r = radius + ((endRadius - radius) * n) / count;
    const b =
      n === count ? end : { x: centre.x + r * Math.cos(angle), y: centre.y + r * Math.sin(angle) };
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const chordSquared = dx * dx + dy * dy;
    if (chordSquared === 0) throw new Error('Rounded arc has coincident endpoints.');
    const ra = Math.hypot(a.x - centre.x, a.y - centre.y);
    const rb = Math.hypot(b.x - centre.x, b.y - centre.y);
    // Difference of squares avoids cancellation for large, almost equal radii.
    const correction = ((rb - ra) * (rb + ra)) / (2 * chordSquared);
    const fitted = { x: centre.x + correction * dx, y: centre.y + correction * dy };
    const fittedRadius = Math.hypot(a.x - fitted.x, a.y - fitted.y);
    const offset = Math.hypot(fitted.x - centre.x, fitted.y - centre.y);
    if (!Number.isFinite(fittedRadius) || fittedRadius <= offset + epsilon)
      throw new Error('Rounded arc centre is unstable or lies on/outside the endpoint chord.');
    const from = Math.atan2(a.y - fitted.y, a.x - fitted.x);
    const to = Math.atan2(b.y - fitted.y, b.x - fitted.x);
    const direction = sweep > 0 ? 1 : -1;
    const fittedSweep = directedSweep(from, to, direction);
    if (fittedSweep > Math.PI + 1e-9)
      throw new Error('Rounded arc reconstruction reverses its intended traversal.');
    const distances = [ra, rb];
    const critical = Math.atan2(fitted.y - centre.y, fitted.x - centre.x);
    for (const theta of [critical, critical + Math.PI])
      if (directedSweep(from, theta, direction) <= fittedSweep)
        distances.push(
          Math.hypot(
            fitted.x - centre.x + fittedRadius * Math.cos(theta),
            fitted.y - centre.y + fittedRadius * Math.sin(theta),
          ),
        );
    if (
      Math.min(...distances) < Math.min(ra, rb) - epsilon ||
      Math.max(...distances) > Math.max(ra, rb) + epsilon
    )
      throw new Error('Rounded arc reconstruction leaves its source radial band.');
    result.push({
      start: a,
      end: b,
      centre: fitted,
      radius: fittedRadius,
      startAngle: from,
      sweep: direction * fittedSweep,
    });
    a = b;
  }
  return result;
}
