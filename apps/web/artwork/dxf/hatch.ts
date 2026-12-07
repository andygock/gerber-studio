import { dxfLimits } from '@gerber-studio/exporter-dxf';
import { type Contour, scaledCoordinate, type Vertex } from '@gerber-studio/geometry';
import type { DxfEntity } from '../dxf';
import { boardAxes, boardPoint, compose, identity, objectCoordinates, point } from './coordinates';
import { dxfNumber } from './expand';
import { placePolyline } from './polyline';

// Boundary and seed coordinates reuse group codes. Consume the boundary section in record order.
export function hatchContours(
  { tags, hatchPlacement }: DxfEntity,
  factor: number,
  reference = false,
) {
  const start = tags.findIndex(([code]) => code === 91);
  if (start < 0) throw new Error('Missing HATCH boundary count.');
  const header = tags.slice(0, start);
  if (!reference && dxfNumber(header, 70) !== 1)
    throw new Error('Only solid HATCH fills are supported.');
  for (const code of [10, 20, 60])
    if (dxfNumber(header, code, 0) !== 0)
      throw new Error('HATCH requires visible artwork with a valid elevation point.');
  const elevation = dxfNumber(header, 30, 0);
  const frame = compose(hatchPlacement ?? identity, objectCoordinates(header));
  boardAxes(frame);
  const [[a, b], [c, d]] = frame;
  const determinant = a * d - b * c;
  const sx = Math.hypot(a, b),
    sy = Math.hypot(c, d);
  const similar =
    Math.abs(sx - sy) <= Math.max(sx, sy) * 1e-12 && Math.abs(a * c + b * d) <= sx * sy * 1e-12;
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
  const loops = count(91, 1, dxfLimits.hatchVertices / 2);
  const contours: Contour[] = [];
  let approximated = false;
  let placedVertices = 0;
  let vertexCount = 0;
  for (let i = 0; i < loops; i++) {
    const flags = read(92);
    if (!Number.isInteger(flags) || flags < 0 || flags > 31 || !(flags & 2))
      throw new Error('HATCH requires polyline boundary paths.');
    const bulges = read(72);
    if (![0, 1].includes(bulges) || read(73) !== 1)
      throw new Error('Invalid HATCH bulge flag or open boundary path.');
    const length = count(93, 2, dxfLimits.hatchVertices - vertexCount);
    vertexCount += length;
    const vertices: Vertex[] = [];
    for (let j = 0; j < length; j++) {
      const x = read(10);
      const y = read(20);
      const bulge = tags[index]?.[0] === 42 ? read(42) : 0;
      scaledCoordinate(x * factor);
      scaledCoordinate(y * factor);
      if (!bulges && bulge) throw new Error('HATCH bulge conflicts with its boundary flag.');
      vertices.push([x * factor, y * factor, bulge]);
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
    const usesEllipse = !similar && vertices.some(([, , bulge]) => bulge);
    const placed = usesEllipse
      ? placePolyline(
          { type: 'LWPOLYLINE', closed: true, vertices },
          [frame[0], frame[1], frame[2], point(frame, [0, 0, elevation])],
          factor,
        ).primitive.vertices
      : vertices.map(([x, y, bulge]): Vertex => {
          const [px, py] = boardPoint(point(frame, [x / factor, y / factor, elevation]));
          return [px * factor, py * factor, bulge && determinant < 0 ? -bulge : bulge];
        });
    approximated ||= usesEllipse;
    placedVertices += placed.length;
    if (placedVertices > dxfLimits.hatchVertices)
      throw new Error(`HATCH exceeds ${dxfLimits.hatchVertices} placed vertices.`);
    contours.push({ kind: 'path', vertices: placed, depth: 0 });
  }
  const footer = tags.slice(index);
  if (!reference && (tags[index]?.[0] !== 75 || dxfNumber(footer, 75) !== 0))
    throw new Error('Only normal (odd-parity) HATCH style is supported.');
  if (dxfNumber(footer, 450, 0) !== 0) throw new Error('Gradient HATCH fills are unsupported.');
  if (footer.some(([code]) => [91, 92, 93].includes(code)))
    throw new Error('Unexpected HATCH path data.');
  return { contours, approximated };
}
