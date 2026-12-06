import { type Contour, scaledCoordinate, type Vertex } from '@gerber-studio/geometry';
import type { DxfEntity } from '../dxf';
import { dxfNumber } from './expand';

// Boundary and seed coordinates reuse group codes. Consume the boundary section in record order.
export function hatchContours({ tags }: DxfEntity, factor: number): Contour[] {
  const start = tags.findIndex(([code]) => code === 91);
  if (start < 0) throw new Error('Missing HATCH boundary count.');
  const header = tags.slice(0, start);
  if (dxfNumber(header, 70) !== 1) throw new Error('Only solid HATCH fills are supported.');
  for (const code of [10, 20, 30, 60, 210, 220, 230]) {
    const expected = code === 230 ? 1 : 0;
    if (dxfNumber(header, code, expected) !== expected)
      throw new Error('HATCH requires visible artwork at zero elevation with normal +Z extrusion.');
  }
  let index = start;
  const read = (code: number) => {
    const tag = tags[index];
    if (tag?.[0] !== code) throw new Error(`Expected HATCH group ${code}.`);
    index++;
    return dxfNumber([tag], code);
  };
  const count = (code: number, minimum: number, maximum: number) => {
    const value = read(code);
    if (!Number.isInteger(value) || value < minimum || value > maximum)
      throw new Error(`Invalid HATCH group ${code} count.`);
    return value;
  };
  const loops = count(91, 1, 5000);
  const contours: Contour[] = [];
  let vertexCount = 0;
  for (let i = 0; i < loops; i++) {
    const flags = read(92);
    if (!Number.isInteger(flags) || flags < 0 || flags > 31 || !(flags & 2))
      throw new Error('HATCH requires polyline boundary paths.');
    const bulges = read(72);
    if (![0, 1].includes(bulges) || read(73) !== 1)
      throw new Error('Invalid HATCH bulge flag or open boundary path.');
    const length = count(93, 2, 10000 - vertexCount);
    vertexCount += length;
    const vertices: Vertex[] = [];
    for (let j = 0; j < length; j++) {
      const x = read(10) * factor;
      const y = read(20) * factor;
      const bulge = tags[index]?.[0] === 42 ? read(42) : 0;
      scaledCoordinate(x);
      scaledCoordinate(y);
      if (!bulges && bulge) throw new Error('HATCH bulge conflicts with its boundary flag.');
      vertices.push([x, y, bulge]);
    }
    if (
      vertices.some(([x, y], j) => {
        const next = vertices[(j + 1) % length];
        return next?.[0] === x && next[1] === y;
      })
    )
      throw new Error('HATCH has a zero-length edge.');
    const references = count(97, 0, 10000);
    for (let j = 0; j < references; j++) {
      if (tags[index++]?.[0] !== 330) throw new Error('Missing HATCH boundary reference.');
    }
    contours.push({ kind: 'path', vertices, depth: 0 });
  }
  const footer = tags.slice(index);
  if (tags[index]?.[0] !== 75 || dxfNumber(footer, 75) !== 0)
    throw new Error('Only normal (odd-parity) HATCH style is supported.');
  if (dxfNumber(footer, 450, 0) !== 0) throw new Error('Gradient HATCH fills are unsupported.');
  if (footer.some(([code]) => [91, 92, 93].includes(code)))
    throw new Error('Unexpected HATCH path data.');
  return contours;
}
