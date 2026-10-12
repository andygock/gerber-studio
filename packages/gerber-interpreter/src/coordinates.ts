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
  return { numerator: inch ? numerator * 254n : numerator, places: places + (inch ? 1 : 0) };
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
