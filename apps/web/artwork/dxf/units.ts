import type { DxfPattern } from '../dxf';

export type DxfInputUnits = 'mm' | 'in' | 'header';
export type DxfHeaderUnit = readonly [label: string, millimetres: number];

const surveyFoot = 1_200_000 / 3937;
const headerUnits = new Map<number, DxfHeaderUnit>([
  [2, ['Feet', 304.8]],
  [3, ['Miles', 1_609_344]],
  [5, ['Centimetres', 10]],
  [6, ['Metres', 1000]],
  [7, ['Kilometres', 1e6]],
  [8, ['Microinches', 25.4e-6]],
  [9, ['Mils', 0.0254]],
  [10, ['Yards', 914.4]],
  [11, ['Ångströms', 1e-7]],
  [12, ['Nanometres', 1e-6]],
  [13, ['Micrometres', 0.001]],
  [14, ['Decimetres', 100]],
  [15, ['Decametres', 1e4]],
  [16, ['Hectometres', 1e5]],
  [17, ['Gigametres', 1e12]],
  [18, ['Astronomical units', 149_597_870_700_000]],
  [19, ['Light-years', 9.4607304725808e18]],
  [20, ['Parsecs', (149_597_870_700_000 * 648_000) / Math.PI]],
  [21, ['US survey feet', surveyFoot]],
  [22, ['US survey inches', surveyFoot / 12]],
  [23, ['US survey yards', surveyFoot * 3]],
  [24, ['US survey miles', surveyFoot * 5280]],
]);

export const dxfHeaderUnit = (code: string | null) =>
  code !== null && /^\d+$/.test(code) ? headerUnits.get(Number(code)) : undefined;

export function dxfUnitFactor(pattern: DxfPattern, units: DxfInputUnits): number {
  if (units === 'mm') return 1;
  if (units === 'in') return 25.4;
  if (units === 'header' && pattern.headerUnit) return pattern.headerUnit[1];
  throw new Error('Choose available DXF units.');
}
