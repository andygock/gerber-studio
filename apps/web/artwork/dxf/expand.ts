import { dxfLimits } from '@gerber-studio/exporter-dxf';
import type { DxfEntity, DxfTag } from '../dxf';
import {
  type Affine,
  boardAxes,
  boardPoint,
  compose,
  cross,
  identity,
  objectCoordinates,
  point,
  scale,
  type Vector,
  vector,
} from './coordinates';
import { affineEllipse } from './ellipse';
import { readSpline } from './spline';
import { dxfNumber } from './tags';

export { dxfNumber } from './tags';

export interface DxfBlock {
  readonly name: string;
  readonly tags: readonly DxfTag[];
  readonly entities: readonly DxfEntity[];
}

const tau = 2 * Math.PI;
const radians = (degrees: number) => (degrees * Math.PI) / 180;
const positiveAngle = (angle: number) => (angle < 0 ? angle + tau : angle);

function readPoint(tags: readonly DxfTag[], code: number, fallback?: number): Vector {
  return [
    dxfNumber(tags, code, fallback),
    dxfNumber(tags, code + 10, fallback),
    dxfNumber(tags, code + 20, 0),
  ];
}

function pointTags(code: number, coordinates: readonly [number, number]): DxfTag[] {
  return [
    [code, String(coordinates[0])],
    [code + 10, String(coordinates[1])],
  ];
}

function transformedEllipse(
  entity: DxfEntity,
  m: Affine,
  centre: readonly [number, number],
  radius: number,
  start: number,
  end: number,
): DxfEntity {
  const ellipse = affineEllipse(m, centre, radius, start, end);
  return {
    ...entity,
    type: 'ELLIPSE',
    tags: [
      ...entity.tags.filter(([code]) => [5, 8, 60].includes(code)),
      ...pointTags(10, centre),
      ...pointTags(11, ellipse.major),
      [40, String(ellipse.ratio)],
      [41, String(ellipse.start)],
      [42, String(ellipse.end)],
    ],
  };
}

// Source-space output deliberately leaves physical unit scaling to the existing confirmation boundary.
function transform(entity: DxfEntity, parent: Affine, expanded: boolean): DxfEntity {
  const { tags, type } = entity;
  if (entity.issue) return entity;
  if (type === 'HATCH') {
    const boundary = tags.findIndex(([code]) => code === 91);
    if (boundary >= 0) {
      const header = tags.slice(0, boundary);
      const m = compose(parent, objectCoordinates(header));
      boardAxes(m);
      boardPoint(point(m, [0, 0, dxfNumber(header, 30, 0)]));
    }
    return expanded ? { ...entity, hatchPlacement: parent } : entity;
  }
  if (!['CIRCLE', 'ARC', 'LINE', 'LWPOLYLINE', 'ELLIPSE', 'SPLINE'].includes(type)) {
    if (expanded) throw new Error(`Unsupported DXF block entity ${type}.`);
    return entity;
  }
  if (dxfNumber(tags, 39, 0) !== 0) throw new Error('DXF entity has non-zero thickness.');
  if (type === 'SPLINE') {
    const spline = readSpline(tags, 1, parent);
    if (!expanded) return entity;
    return {
      ...entity,
      tags: [
        ...tags.filter(([code]) => [5, 8, 60, 70, 71, 72, 73, 40, 41].includes(code)),
        ...spline.control.flatMap((p) => pointTags(10, p)),
      ],
    };
  }
  if (type === 'ELLIPSE') {
    const centre = boardPoint(point(parent, readPoint(tags, 10)));
    const major = readPoint(tags, 11);
    const ratio = dxfNumber(tags, 40);
    if (!(ratio > 0 && ratio <= 1) || !Math.hypot(...major))
      throw new Error('Invalid DXF ellipse axes.');
    const normal = objectCoordinates(tags)[2];
    const dot = normal[0] * major[0] + normal[1] * major[1] + normal[2] * major[2];
    if (Math.abs(dot) > 1e-12 * Math.hypot(...major))
      throw new Error('DXF ellipse major axis is outside its extrusion plane.');
    const x = vector(parent, major);
    const y = vector(parent, scale(cross(normal, major), ratio));
    const m: Affine = [x, y, normal, [0, 0, 0]];
    boardAxes(m);
    if (!expanded && normal[2] === 1) return entity;
    return transformedEllipse(
      entity,
      m,
      centre,
      1,
      dxfNumber(tags, 41, 0),
      dxfNumber(tags, 42, tau),
    );
  }
  if (type === 'LINE') {
    const start = boardPoint(point(parent, readPoint(tags, 10)));
    const end = boardPoint(point(parent, readPoint(tags, 11)));
    if (!expanded && !tags.some(([code]) => [210, 220, 230].includes(code))) return entity;
    return {
      ...entity,
      tags: [
        ...tags.filter(([code]) => ![10, 20, 30, 11, 21, 31, 210, 220, 230].includes(code)),
        ...pointTags(10, start),
        ...pointTags(11, end),
      ],
    };
  }
  const m = compose(parent, objectCoordinates(tags));
  boardAxes(m);
  const unchanged = !expanded && m[0][0] === 1 && m[1][1] === 1 && dxfNumber(tags, 230, 1) === 1;
  const [[a, b], [c, d]] = m;
  const det = a * d - b * c;
  const sx = Math.hypot(a, b),
    sy = Math.hypot(c, d);
  if (!det || !Number.isFinite(det)) throw new Error('DXF planar transform is singular.');
  const similar =
    Math.abs(sx - sy) <= Math.max(sx, sy) * 1e-12 && Math.abs(a * c + b * d) <= sx * sy * 1e-12;
  const metadata = tags.filter(([code]) => [5, 8, 60].includes(code));
  if (type === 'CIRCLE' || type === 'ARC') {
    const centre = boardPoint(point(m, readPoint(tags, 10)));
    const radius = dxfNumber(tags, 40);
    if (!(radius > 0)) throw new Error('DXF circle/arc radius must be positive.');
    if (unchanged) return entity;
    if (!similar)
      return transformedEllipse(
        entity,
        m,
        centre,
        radius,
        type === 'CIRCLE' ? 0 : radians(dxfNumber(tags, 50)),
        type === 'CIRCLE' ? tau : radians(dxfNumber(tags, 51)),
      );
    const result: DxfTag[] = [...metadata, ...pointTags(10, centre), [40, String(radius * sx)]];
    if (type === 'ARC') {
      const angle = (code: number) => {
        const t = radians(dxfNumber(tags, code));
        const [x, y] = vector(m, [Math.cos(t), Math.sin(t), 0]);
        return String((positiveAngle(Math.atan2(y, x)) * 180) / Math.PI);
      };
      result.push([50, angle(det < 0 ? 51 : 50)], [51, angle(det < 0 ? 50 : 51)]);
    }
    return { ...entity, tags: result };
  }
  const height = dxfNumber(tags, 38, 0);
  boardPoint(point(m, [0, 0, height]));
  if (unchanged) return entity;
  if (!similar && tags.some(([code, value]) => [40, 41, 42, 43].includes(code) && Number(value))) {
    const polylinePlacement: Affine = [m[0], m[1], m[2], point(m, [0, 0, height])];
    return {
      ...entity,
      polylinePlacement,
      tags: tags.filter(([code]) => ![38, 210, 220, 230].includes(code)),
    };
  }
  const result: DxfTag[] = [...metadata];
  // Repeated X/Y and width fields are local to each polyline vertex.
  for (let i = 0; i < tags.length; i++) {
    const tag = tags[i];
    if (!tag) continue;
    const [code, value] = tag;
    if (code === 10) {
      let end = i + 1;
      while (end < tags.length && tags[end]?.[0] !== 10) end++;
      const y = dxfNumber(tags.slice(i, end), 20);
      result.push(...pointTags(10, boardPoint(point(m, [dxfNumber([tag], 10), y, height]))));
    } else if (code === 42 || [40, 41, 43].includes(code)) {
      const dimension = dxfNumber([tag], code);
      result.push([code, String(dimension * (code === 42 ? Math.sign(det) : sx))]);
    } else if ([70, 90, 91].includes(code)) result.push([code, value]);
  }
  return { ...entity, tags: result };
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
  const emit = (entity: DxfEntity) => {
    if (output.length >= dxfLimits.entities)
      throw new Error(`DXF exceeds ${dxfLimits.entities} expanded entities.`);
    vertices += entity.tags.filter(([code]) => code === 10).length;
    if (vertices > dxfLimits.vertices)
      throw new Error(`DXF exceeds ${dxfLimits.vertices} expanded vertices.`);
    output.push({ ...entity, sourceId: `entity:${output.length}` });
  };
  const visit = (entity: DxfEntity, parent: Affine, inherited: string, path: readonly string[]) => {
    if (++work > 1_000_000) throw new Error('DXF expansion work limit exceeded.');
    const layer = entity.layer === '0' ? inherited : entity.layer;
    if (entity.type !== 'INSERT') {
      let resolved: DxfEntity;
      try {
        resolved = transform({ ...entity, layer }, parent, path.length > 0);
      } catch (error) {
        resolved = {
          ...entity,
          layer,
          issue: error instanceof Error ? error.message : String(error),
        };
      }
      emit(resolved);
      return;
    }
    const tags = entity.tags;
    if (dxfNumber(tags, 60, 0) !== 0) throw new Error('Hidden DXF INSERTs are unsupported.');
    if (dxfNumber(tags, 66, 0) !== 0) throw new Error('DXF attributed inserts are unsupported.');
    const name = tags.find(([code]) => code === 2)?.[1]?.toUpperCase() ?? '';
    const block = definitions.get(name);
    if (!block) throw new Error(`Missing DXF block ${name}.`);
    if (path.includes(name) || path.length >= 32)
      throw new Error('DXF block cycle or depth limit exceeded.');
    if ((dxfNumber(block.tags, 70, 0) & 12) !== 0)
      throw new Error('External DXF block references are unsupported.');
    const sx = dxfNumber(tags, 41, 1),
      sy = dxfNumber(tags, 42, 1),
      sz = dxfNumber(tags, 43, 1);
    if (!sx || !sy || !sz) throw new Error('DXF INSERT requires non-zero scale.');
    const rotation = radians(dxfNumber(tags, 50, 0));
    const c = Math.cos(rotation),
      s = Math.sin(rotation);
    const columns = dxfNumber(tags, 70, 1),
      rows = dxfNumber(tags, 71, 1);
    if (
      ![columns, rows].every((v) => Number.isInteger(v) && v > 0 && v <= 10_000) ||
      columns * rows > 10_000
    )
      throw new Error('DXF INSERT repetition limit exceeded.');
    const [x, y, z] = readPoint(tags, 10);
    const [bx, by, bz] = readPoint(block.tags, 10, 0);
    const spacingX = dxfNumber(tags, 44, 0),
      spacingY = dxfNumber(tags, 45, 0);
    const placement = compose(parent, objectCoordinates(tags));
    // DXF MINSERT spacing is rotated with the insert, but is not multiplied by its scale.
    for (let row = 0; row < rows; row++)
      for (let column = 0; column < columns; column++) {
        if (++work > 1_000_000) throw new Error('DXF expansion work limit exceeded.');
        const dx = column * spacingX,
          dy = row * spacingY;
        const local: Affine = [
          scale([c, s, 0], sx),
          scale([-s, c, 0], sy),
          [0, 0, sz],
          [
            x + c * dx - s * dy - c * sx * bx + s * sy * by,
            y + s * dx + c * dy - s * sx * bx - c * sy * by,
            z - bz * sz,
          ],
        ];
        const matrix = compose(placement, local);
        for (const child of block.entities) visit(child, matrix, layer, [...path, name]);
      }
  };
  for (const entity of entities) visit(entity, identity, '0', []);
  return output;
}
