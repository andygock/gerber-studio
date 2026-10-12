/** Decimal source coordinates stay exact through incremental moves and inch conversion. */
export interface ExactCoordinate {
  readonly numerator: bigint;
  readonly places: number;
}
export interface ExactPoint {
  readonly x: ExactCoordinate;
  readonly y: ExactCoordinate;
}
export const exactZero: ExactCoordinate = { numerator: 0n, places: 0 };

export function exactCoordinate(digits: string, places: number, inch: boolean): ExactCoordinate {
  if (digits.length > 1024 || places > 1024)
    throw new Error('Coordinate precision exceeds 1024 digits.');
  const numerator = BigInt(digits);
  // Represent 25.4 mm/in as 254 with one extra decimal place, avoiding floating-point rounding.
  return { numerator: inch ? numerator * 254n : numerator, places: places + (inch ? 1 : 0) };
}
export function exactFromNumber(value: number): ExactCoordinate {
  const [coefficient = '0', exponent = '0'] = value.toString().split('e');
  const [whole = '0', fraction = ''] = coefficient.split('.');
  const places = fraction.length - Number(exponent);
  return exactCoordinate(
    `${whole}${fraction}${places < 0 ? '0'.repeat(-places) : ''}`,
    Math.max(0, places),
    false,
  );
}
const aligned = (value: ExactCoordinate, places: number) =>
  value.numerator * 10n ** BigInt(places - value.places);
export function addExact(a: ExactCoordinate, b: ExactCoordinate): ExactCoordinate {
  const places = Math.max(a.places, b.places);
  return { numerator: aligned(a, places) + aligned(b, places), places };
}
export const subtractExact = (a: ExactCoordinate, b: ExactCoordinate) =>
  addExact(a, { ...b, numerator: -b.numerator });
export const exactNumber = (value: ExactCoordinate) =>
  Number(`${value.numerator}e-${value.places}`);
export function sameExact(a: ExactCoordinate, b: ExactCoordinate): boolean {
  const places = Math.max(a.places, b.places);
  return aligned(a, places) === aligned(b, places);
}
export const sameExactPoint = (a: ExactPoint, b: ExactPoint) =>
  sameExact(a.x, b.x) && sameExact(a.y, b.y);

export function exactPointKey(point: ExactPoint): string {
  const key = (coordinate: ExactCoordinate) => {
    let { numerator, places } = coordinate;
    while (places > 0 && numerator % 10n === 0n) {
      numerator /= 10n;
      places--;
    }
    return `${numerator}/${places}`;
  };
  return `${key(point.x)}|${key(point.y)}`;
}

// Use a fast floating determinant when decisive, then exact decimal arithmetic near collinearity.
export function orientation(a: ExactPoint, b: ExactPoint, c: ExactPoint): number {
  const dx = subtractExact(b.x, a.x),
    dy = subtractExact(b.y, a.y),
    ex = subtractExact(c.x, a.x),
    ey = subtractExact(c.y, a.y);
  const left = exactNumber(dx) * exactNumber(ey),
    right = exactNumber(dy) * exactNumber(ex);
  const cross = left - right;
  if (Math.abs(cross) > Number.EPSILON * 16 * (Math.abs(left) + Math.abs(right)))
    return Math.sign(cross);
  const places = Math.max(dx.places, dy.places, ex.places, ey.places);
  const exact =
    aligned(dx, places) * aligned(ey, places) - aligned(dy, places) * aligned(ex, places);
  return exact < 0n ? -1 : exact > 0n ? 1 : 0;
}

export function equalArcRadii(displacement: ExactPoint, offset: ExactPoint): boolean {
  const places = Math.max(
    displacement.x.places,
    displacement.y.places,
    offset.x.places,
    offset.y.places,
  );
  const dx = aligned(displacement.x, places),
    dy = aligned(displacement.y, places),
    i = aligned(offset.x, places),
    j = aligned(offset.y, places);
  return dx * dx + dy * dy === 2n * (dx * i + dy * j);
}
