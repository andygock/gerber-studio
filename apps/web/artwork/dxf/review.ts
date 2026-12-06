import { type Contour, scaledCoordinate } from '@gerber-studio/geometry';
import type { PointMm } from '@gerber-studio/shared';
import type { DxfEntity, DxfTag } from '../dxf';
import { boardPoint, identity, objectCoordinates, point } from './coordinates';
import { hatchContours } from './hatch';
import { hasPolylineWidth } from './polyline';
import { dxfNumber } from './tags';

export type DxfReviewRole = 'material' | 'linework' | 'reference' | 'unsupported';
export interface DxfReviewItem {
  readonly index: number;
  readonly role: DxfReviewRole;
  readonly reason?: string;
}
export interface DxfReference {
  readonly index: number;
  readonly anchor?: PointMm;
  readonly end?: PointMm;
  readonly label?: string;
  readonly contours?: readonly Contour[];
}

export function dxfReviewRole(
  entity: DxfEntity,
  closedAsLinework = false,
): Omit<DxfReviewItem, 'index'> {
  const { tags, type, issue } = entity;
  if (issue) return { role: 'unsupported', reason: issue };
  try {
    if (dxfNumber(tags, 60, 0) !== 0) return { role: 'unsupported', reason: 'Hidden entity.' };
    if (type === 'HATCH') {
      const boundary = tags.findIndex(([code]) => code === 91);
      if (boundary < 0) return { role: 'unsupported', reason: 'Missing hatch boundaries.' };
      const solid = dxfNumber(tags.slice(0, boundary), 70);
      if (solid === 0) return { role: 'reference', reason: 'Patterned hatch.' };
      if (solid !== 1 || dxfNumber(tags, 75, -1) !== 0 || dxfNumber(tags, 450, 0) !== 0)
        return { role: 'unsupported', reason: 'Unsupported solid hatch style or gradient.' };
      if (tags.some(([code, flag]) => code === 92 && !(Number(flag) & 2)))
        return { role: 'unsupported', reason: 'Hatch requires polyline boundary paths.' };
      return { role: 'material' };
    }
    if (['POINT', 'TEXT', 'MTEXT', 'DIMENSION'].includes(type)) return { role: 'reference' };
    if (hasPolylineWidth(entity)) return { role: 'material' };
    if (type === 'CIRCLE') return { role: closedAsLinework ? 'linework' : 'material' };
    if (['LWPOLYLINE', 'SPLINE'].includes(type))
      return { role: !closedAsLinework && dxfNumber(tags, 70, 0) & 1 ? 'material' : 'linework' };
    if (type === 'ELLIPSE') {
      const sweep = Math.abs(dxfNumber(tags, 42, 2 * Math.PI) - dxfNumber(tags, 41, 0));
      return { role: !closedAsLinework && sweep === 2 * Math.PI ? 'material' : 'linework' };
    }
    if (type === 'ARC' || type === 'LINE') return { role: 'linework' };
    return { role: 'unsupported', reason: 'Unsupported entity type.' };
  } catch (error) {
    return { role: 'unsupported', reason: error instanceof Error ? error.message : String(error) };
  }
}

export function dxfReference(entity: DxfEntity, index: number, factor: number): DxfReference {
  const { tags, type } = entity;
  if (type === 'HATCH') return { index, contours: hatchContours(entity, factor, true).contours };
  const coordinates = type === 'TEXT' ? objectCoordinates(tags) : identity;
  const location = (code: number): PointMm => {
    const [x, y] = boardPoint(
      point(coordinates, [
        dxfNumber(tags, code),
        dxfNumber(tags, code + 10),
        dxfNumber(tags, code + 20, 0),
      ]),
    );
    scaledCoordinate(x * factor);
    scaledCoordinate(y * factor);
    return { x: x * factor, y: y * factor };
  };
  const label = (records: readonly DxfTag[]) =>
    records
      .filter(([code]) => code === 3 || code === 1)
      .map(([, value]) => value)
      .join('')
      .slice(0, 160);
  if (type === 'DIMENSION') {
    if (tags.some(([code]) => code === 13) && tags.some(([code]) => code === 14))
      return { index, anchor: location(13), end: location(14), label: label(tags) || 'Dimension' };
    return { index, anchor: location(10), label: label(tags) || 'Dimension' };
  }
  return { index, anchor: location(10), ...(type === 'POINT' ? {} : { label: label(tags) }) };
}
