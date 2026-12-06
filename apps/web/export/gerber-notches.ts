import { boundsQuery, type Vertex } from '@gerber-studio/geometry';
import { defaultInterpretationLimits } from '@gerber-studio/gerber-interpreter';

type GridPoint = readonly [number, number];
type GridRectangle = { readonly min: GridPoint; readonly max: GridPoint };

// Coordinates are relative FS66 words. Macro centres can use half words.
export function gerberNotchedRectangle(
  vertices: readonly Vertex[],
  grid: (value: number) => number,
  gridMm: number,
): readonly GridRectangle[] | undefined {
  if (vertices.length < 8 || vertices.some((vertex) => vertex[2])) return;
  const points = vertices.map(([x, y]): GridPoint => [grid(x), grid(y)]);
  const boundary = points.filter((point, index) => {
    const prev = points[(index + points.length - 1) % points.length] as GridPoint;
    const next = points[(index + 1) % points.length] as GridPoint;
    return (
      !(
        prev[0] === point[0] &&
        point[0] === next[0] &&
        (point[1] - prev[1]) * (next[1] - point[1]) > 0
      ) &&
      !(
        prev[1] === point[1] &&
        point[1] === next[1] &&
        (point[0] - prev[0]) * (next[0] - point[0]) > 0
      )
    );
  });
  if (
    boundary.length < 8 ||
    boundary.length % 4 !== 0 ||
    boundary.length / 4 > defaultInterpretationLimits.maxMacroPrimitives
  )
    return;
  let left = Infinity,
    bottom = Infinity,
    right = -Infinity,
    top = -Infinity;
  for (const [x, y] of boundary) {
    left = Math.min(left, x);
    bottom = Math.min(bottom, y);
    right = Math.max(right, x);
    top = Math.max(top, y);
  }
  const origin = boundary.findIndex(([x, y]) => x === left && y === bottom);
  if (origin < 0) return;
  const direction = boundary[(origin + 1) % boundary.length]?.[1] === bottom ? 1 : -1;
  const at = (i: number) => boundary[(origin + direction * i + boundary.length) % boundary.length];
  // A perturbed rectangle side can move by 0.75 µm (centre plus half size).
  // Leave at least 2 µm to unrelated edges and extend every cut outside its face.
  const margin = Math.ceil(0.002 / gridMm);
  const features = [
    { axis: 0, side: bottom, opposite: top, start: left, end: right },
    { axis: 1, side: right, opposite: left, start: bottom, end: top },
    { axis: 0, side: top, opposite: bottom, start: right, end: left },
    { axis: 1, side: left, opposite: right, start: top, end: bottom },
  ] as const;
  const cuts: GridRectangle[] = [];
  let narrow = false;
  let cursor = 1;
  for (const { axis, side, opposite, start, end } of features) {
    const across = axis === 0 ? 1 : 0;
    const station = Math.sign(end - start);
    const inward = Math.sign(opposite - side);
    let previous = start;
    while (cursor <= boundary.length) {
      const entry = at(cursor++);
      if (!entry || entry[across] !== side) return;
      const from = entry[axis];
      if ((from - previous) * station < margin) return;
      if (from === end) break;
      if (cursor + 2 >= boundary.length) return;
      const a = at(cursor++);
      const b = at(cursor++);
      const exit = at(cursor++);
      if (!a || !b || !exit) return;
      const floor = a[across];
      const to = exit[axis];
      const widthMm = (to - from) * station * gridMm;
      if (
        a[axis] !== from ||
        b[axis] !== to ||
        b[across] !== floor ||
        exit[across] !== side ||
        widthMm <= 0.0005 ||
        (floor - side) * inward < margin ||
        (opposite - floor) * inward < margin ||
        (end - to) * station < margin
      )
        return;
      const alongMin = Math.min(from, to);
      const alongMax = Math.max(from, to);
      const outside = side - inward * margin;
      const acrossMin = Math.min(floor, outside);
      const acrossMax = Math.max(floor, outside);
      cuts.push(
        axis === 0
          ? { min: [alongMin, acrossMin], max: [alongMax, acrossMax] }
          : { min: [acrossMin, alongMin], max: [acrossMax, alongMax] },
      );
      narrow ||= widthMm < 0.001;
      previous = to;
    }
  }
  if (!narrow || cursor !== boundary.length + 1) return;
  const bounds = cuts.map(({ min, max }) => ({
    min: { x: min[0], y: min[1] },
    max: { x: max[0], y: max[1] },
  }));
  const nearby = boundsQuery(bounds, margin);
  if (bounds.some((box, index) => nearby(box, index, () => true))) return;
  return [{ min: [left, bottom], max: [right, top] }, ...cuts];
}
