import type { DxfEntity } from '../dxf';

type Tag = readonly [number, string];
export interface DxfBlock {
  readonly name: string;
  readonly tags: readonly Tag[];
  readonly entities: readonly DxfEntity[];
}
// Similarities preserve analytic circles and bulges; general affine transforms need ellipse support.
type Matrix = readonly [number, number, number, number, number, number];
const identity: Matrix = [1, 0, 0, 1, 0, 0];
export function dxfNumber(tags: readonly Tag[], code: number, fallback?: number): number {
  const found = tags.filter(([key]) => key === code);
  if (found.length > 1) throw new Error(`Duplicate DXF group ${code}.`);
  const raw = found[0]?.[1];
  const value = raw === undefined ? fallback : raw === '' ? NaN : Number(raw);
  if (value === undefined || !Number.isFinite(value)) throw new Error(`Invalid DXF group ${code}.`);
  return value;
}
const point = (m: Matrix, x: number, y: number) =>
  [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] as const;
function compose(a: Matrix, b: Matrix): Matrix {
  const p = point(a, b[4], b[5]);
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    p[0],
    p[1],
  ];
}
function planar(tags: readonly Tag[]) {
  for (const code of [30, 31, 38, 39, 210, 220, 230])
    for (const [key, value] of tags)
      if (
        key === code &&
        (!Number.isFinite(Number(value)) || Number(value) !== (code === 230 ? 1 : 0))
      )
        throw new Error('DXF block expansion requires zero Z/thickness and normal +Z extrusion.');
}
// Source-space output deliberately leaves physical unit scaling to the existing confirmation boundary.
function transform(entity: DxfEntity, m: Matrix, layer: string): DxfEntity {
  planar(entity.tags);
  if (!['CIRCLE', 'ARC', 'LINE', 'LWPOLYLINE'].includes(entity.type))
    throw new Error(`Unsupported DXF block entity ${entity.type}.`);
  const determinant = m[0] * m[3] - m[1] * m[2],
    scale = Math.hypot(m[0], m[1]);
  const tags: Tag[] = [];
  // X/Y vertex fields are repeated in polylines; transform each pair without collapsing scalar tags.
  for (let i = 0; i < entity.tags.length; i++) {
    const tag = entity.tags[i];
    if (!tag) continue;
    const [code, value] = tag;
    if (code === 10 || (entity.type === 'LINE' && code === 11)) {
      let end = i + 1;
      while (end < entity.tags.length && entity.tags[end]?.[0] !== code) end++;
      const body = entity.tags.slice(i, end);
      const [x, y] = point(m, dxfNumber(body, code), dxfNumber(body, code + 10));
      if (![x, y].every(Number.isFinite)) throw new Error('DXF transformed coordinates overflow.');
      tags.push([code, String(x)], [code + 10, String(y)]);
    } else if (code === 20 || (entity.type === 'LINE' && code === 21)) continue;
    else if (code === 8) tags.push([8, layer]);
    else if (code === 42) tags.push([code, String(Number(value) * (determinant < 0 ? -1 : 1))]);
    else if (
      (code === 40 && ['CIRCLE', 'ARC'].includes(entity.type)) ||
      ([40, 41, 43].includes(code) && entity.type === 'LWPOLYLINE')
    )
      tags.push([code, String(Number(value) * scale)]);
    else if (entity.type === 'ARC' && (code === 50 || code === 51)) continue;
    else tags.push(tag);
  }
  if (entity.type === 'ARC') {
    const angle = (code: number) => {
      const a = (dxfNumber(entity.tags, code) * Math.PI) / 180;
      return (
        ((((Math.atan2(
          m[1] * Math.cos(a) + m[3] * Math.sin(a),
          m[0] * Math.cos(a) + m[2] * Math.sin(a),
        ) *
          180) /
          Math.PI) %
          360) +
          360) %
        360
      );
    };
    tags.push(
      [50, String(angle(determinant < 0 ? 51 : 50))],
      [51, String(angle(determinant < 0 ? 50 : 51))],
    );
  }
  return { ...entity, layer, tags };
}

// Expand only reachable definitions. Explicit depth/work/output bounds protect against cycles and arrays.
export function expandDxf(
  entities: readonly DxfEntity[],
  blocks: readonly DxfBlock[],
): DxfEntity[] {
  const definitions = new Map<string, DxfBlock>();
  for (const block of blocks) {
    const key = block.name.toUpperCase();
    if (definitions.has(key)) throw new Error('Duplicate DXF block definition.');
    definitions.set(key, block);
  }
  const output: DxfEntity[] = [];
  let work = 0,
    vertices = 0;
  const visit = (entity: DxfEntity, m: Matrix, inherited: string, path: readonly string[]) => {
    if (++work > 1_000_000) throw new Error('DXF expansion work limit exceeded.');
    const layer = entity.layer === '0' ? inherited : entity.layer;
    if (entity.type !== 'INSERT') {
      if (output.length >= 10_000) throw new Error('DXF exceeds 10000 expanded entities.');
      vertices += entity.tags.filter(([code]) => code === 10).length;
      if (vertices > 50_000) throw new Error('DXF exceeds 50000 expanded vertices.');
      output.push({
        ...(path.length ? transform(entity, m, layer) : entity),
        sourceId: `entity:${output.length}`,
      });
      return;
    }
    planar(entity.tags);
    if (dxfNumber(entity.tags, 60, 0) !== 0) throw new Error('Hidden DXF INSERTs are unsupported.');
    if (dxfNumber(entity.tags, 66, 0) !== 0)
      throw new Error('DXF attributed inserts are unsupported.');
    const name = entity.tags.find(([code]) => code === 2)?.[1]?.toUpperCase() ?? '';
    const block = definitions.get(name);
    if (!block) throw new Error(`Missing DXF block ${name}.`);
    if (path.includes(name) || path.length >= 32)
      throw new Error('DXF block cycle or depth limit exceeded.');
    if ((dxfNumber(block.tags, 70, 0) & 12) !== 0)
      throw new Error('External DXF block references are unsupported.');
    planar(block.tags);
    const sx = dxfNumber(entity.tags, 41, 1),
      sy = dxfNumber(entity.tags, 42, 1);
    if (!sx || !sy || Math.abs(sx) !== Math.abs(sy))
      throw new Error(
        'DXF INSERT requires non-zero uniform scale; non-uniform scale is unsupported.',
      );
    const radians = (dxfNumber(entity.tags, 50, 0) * Math.PI) / 180,
      c = Math.cos(radians),
      s = Math.sin(radians);
    const columns = dxfNumber(entity.tags, 70, 1),
      rows = dxfNumber(entity.tags, 71, 1);
    if (
      ![columns, rows].every((v) => Number.isInteger(v) && v > 0 && v <= 10_000) ||
      columns * rows > 10_000
    )
      throw new Error('DXF INSERT repetition limit exceeded.');
    const x = dxfNumber(entity.tags, 10),
      y = dxfNumber(entity.tags, 20),
      bx = dxfNumber(block.tags, 10, 0),
      by = dxfNumber(block.tags, 20, 0);
    // DXF MINSERT spacing is rotated with the insert, but is not multiplied by its scale.
    for (let row = 0; row < rows; row++)
      for (let column = 0; column < columns; column++) {
        if (++work > 1_000_000) throw new Error('DXF expansion work limit exceeded.');
        const dx = column * dxfNumber(entity.tags, 44, 0),
          dy = row * dxfNumber(entity.tags, 45, 0);
        const local: Matrix = [
          c * sx,
          s * sx,
          -s * sy,
          c * sy,
          x + c * dx - s * dy - c * sx * bx + s * sy * by,
          y + s * dx + c * dy - s * sx * bx - c * sy * by,
        ];
        const matrix = compose(m, local);
        for (const child of block.entities) visit(child, matrix, layer, [...path, name]);
      }
  };
  for (const entity of entities) visit(entity, identity, '0', []);
  return output;
}
