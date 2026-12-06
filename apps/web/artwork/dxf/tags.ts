import type { DxfTag } from '../dxf';

export function dxfNumber(tags: readonly DxfTag[], code: number, fallback?: number): number {
  const found = tags.filter(([key]) => key === code);
  if (found.length > 1) throw new Error(`Duplicate DXF group ${code}.`);
  const raw = found[0]?.[1];
  const value = raw === undefined ? fallback : raw === '' ? NaN : Number(raw);
  if (value === undefined || !Number.isFinite(value)) throw new Error(`Invalid DXF group ${code}.`);
  return value;
}
