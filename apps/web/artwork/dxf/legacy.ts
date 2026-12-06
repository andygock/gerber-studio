import type { DxfEntity, DxfTag } from '../dxf';
import { dxfNumber } from './expand';

// A 2D POLYLINE stores its elevation on the header and its geometry on VERTEX records.
export function legacyPolyline(
  entity: DxfEntity,
  vertices: readonly (readonly DxfTag[])[],
): DxfEntity {
  const { tags } = entity;
  try {
    const flags = dxfNumber(tags, 70, 0);
    if (![0, 1, 128, 129].includes(flags) || vertices.length < 2)
      throw new Error('Expected an unfitted 2D POLYLINE with at least two vertices.');
    const startWidth = dxfNumber(tags, 40, 0);
    const endWidth = dxfNumber(tags, 41, 0);
    const converted: DxfTag[] = [
      ...tags.filter(([code]) => [5, 8, 39, 60, 210, 220, 230].includes(code)),
      [38, String(dxfNumber(tags, 30, 0))],
      [70, String(flags)],
      [90, String(vertices.length)],
    ];
    for (const vertex of vertices) {
      if (dxfNumber(vertex, 70, 0) !== 0 || dxfNumber(vertex, 30, 0) !== 0)
        throw new Error('Fitted, mesh or non-planar POLYLINE vertices are unsupported.');
      converted.push(
        [10, String(dxfNumber(vertex, 10))],
        [20, String(dxfNumber(vertex, 20))],
        [40, String(dxfNumber(vertex, 40, startWidth))],
        [41, String(dxfNumber(vertex, 41, endWidth))],
        [42, String(dxfNumber(vertex, 42, 0))],
      );
    }
    return { ...entity, type: 'LWPOLYLINE', tags: converted };
  } catch (error) {
    return { ...entity, issue: error instanceof Error ? error.message : String(error) };
  }
}
