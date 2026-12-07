import { dxfArtworkAppId, dxfLimits } from '@gerber-studio/exporter-dxf';
import {
  type BoundaryEdge,
  boundaryEdges,
  boundsQuery,
  type Contour,
  contourArea,
  contourBounds,
  contourContains,
  distanceToEdge,
  edgePoint,
  freezeGeometry,
  type GeometryDocument,
  resolveExposures,
  reverseVertices,
  scaledCoordinate,
  unionBounds,
} from '@gerber-studio/geometry';
import type { GerberDiagnostic } from '@gerber-studio/gerber-parser';
import type { PointMm } from '@gerber-studio/shared';
import { closestEdges } from '../viewer/clearance';
import { onArc } from '../viewer/measurements';
import type { Affine } from './dxf/coordinates';
import {
  approximateEllipse,
  DXF_CURVE_TOLERANCE_MM,
  ellipseClosed,
  readEllipse,
} from './dxf/ellipse';
import { type DxfBlock, expandDxf } from './dxf/expand';
import { hatchContours } from './dxf/hatch';
import { legacyPolyline } from './dxf/legacy';
import { hasPolylineWidth, readPlacedPolyline } from './dxf/polyline';
import { approximateSpline, readSpline } from './dxf/spline';
import { type DxfHeaderUnit, type DxfInputUnits, dxfHeaderUnit, dxfUnitFactor } from './dxf/units';
import { combineArtwork } from './replacement';

// Retain source-unit tags; stored block expansion precedes confirmed physical-unit/material admission.
export type DxfTag = readonly [number, string];
type Tag = DxfTag;
export interface DxfEntity {
  // Expanded instance identity is deterministic for a source, including repeated references.
  readonly sourceId?: string;
  readonly layer: string;
  readonly type: string;
  readonly tags: readonly Tag[];
  readonly source?: {
    readonly type: string;
    readonly layer: string;
    readonly handle: string | undefined;
    readonly line: number;
  };
  readonly issue?: string;
  readonly hatchPlacement?: Affine;
  readonly polylinePlacement?: Affine;
}

export function assertDxfEntity(entity: DxfEntity): void {
  if (!entity.issue) return;
  const { source, layer, type } = entity;
  const identity = source?.handle ? ` #${source.handle}` : '';
  throw new Error(`${source?.type ?? type}${identity} on layer "${layer}": ${entity.issue}`);
}
export interface DxfPattern {
  // Other vector sources already declare their physical units and carry resolved, immutable artwork.
  readonly geometry?: GeometryDocument;
  // Source compatibility/approximation warnings remain visible before replacement placement.
  readonly diagnostics?: readonly GerberDiagnostic[];
  readonly entities: readonly DxfEntity[];
  readonly layers: readonly string[];
  // Header units are a hint; the editor still requires an explicit unit confirmation.
  readonly units: DxfInputUnits | null;
  readonly headerUnit?: DxfHeaderUnit;
}
// Absence retains historical strict nesting. Explicit choices must survive saved replacement adjustment.
export interface DxfImportSettings {
  readonly mode: 'nested' | 'openings';
  readonly types: readonly string[];
  readonly indices?: readonly number[];
}
// Analytic admission epsilon, independent of clipping tolerance; it never repairs or closes a path.
const EPS = 1e-8;
const distance = (a: PointMm, b: PointMm) => Math.hypot(a.x - b.x, a.y - b.y);

// Read ASCII model-space drawings and expand stored blocks; unknown selected geometry never disappears.
export function readDxf(text: string): DxfPattern {
  if (text.length > dxfLimits.bytes || new TextEncoder().encode(text).length > dxfLimits.bytes)
    throw new Error(`DXF exceeds ${dxfLimits.bytes} bytes.`);
  const lines = text
    .replace(/^\uFEFF/, '')
    .trimEnd()
    .split(/\r?\n/);
  if (lines.length % 2) throw new Error('DXF requires complete group-code/value pairs.');
  const tags: Tag[] = [];
  for (let i = 0; i < lines.length; i += 2) {
    const code = Number(lines[i]?.trim());
    if (!/^\d+$/.test(lines[i]?.trim() ?? '') || !Number.isInteger(code) || code > 1071)
      throw new Error('Invalid ASCII DXF group code.');
    tags.push([code, lines[i + 1]?.trim() ?? '']);
  }
  let section = '',
    unitCode: string | null = null,
    conflictingUnits = false,
    eof = false;
  let paperSpaceCount = 0;
  const entities: DxfEntity[] = [];
  const blocks: DxfBlock[] = [];
  let block: { name: string; tags: Tag[]; entities: DxfEntity[] } | null = null;
  for (let i = 0; i < tags.length; i++) {
    const tag = tags[i];
    if (!tag) continue;
    if (tag[0] === 0 && tag[1] === 'SECTION') {
      if (section || tags[i + 1]?.[0] !== 2) throw new Error('Malformed DXF section.');
      section = tags[++i]?.[1] ?? '';
    } else if (tag[0] === 0 && tag[1] === 'ENDSEC') {
      if (block) throw new Error('Unterminated DXF block.');
      section = '';
    } else if (tag[0] === 0 && tag[1] === 'EOF') {
      if (section || i !== tags.length - 1) throw new Error('Malformed DXF EOF.');
      eof = true;
    } else if (section === 'HEADER' && tag[0] === 9 && tag[1] === '$INSUNITS') {
      const value = tags[i + 1];
      if (value?.[0] !== 70) throw new Error('Invalid DXF units header.');
      if (unitCode !== null && unitCode !== value[1]) conflictingUnits = true;
      unitCode = value[1];
    } else if ((section === 'ENTITIES' || section === 'BLOCKS') && tag[0] === 0) {
      const line = i * 2 + 1;
      const readBody = () => {
        const body: Tag[] = [];
        while (tags[i + 1] && tags[i + 1]?.[0] !== 0) body.push(tags[++i] as Tag);
        return body;
      };
      const body = readBody();
      if (section === 'BLOCKS' && tag[1] === 'BLOCK') {
        if (block || blocks.length >= 2000) throw new Error('Invalid or excessive DXF blocks.');
        const name = body.find(([code]) => code === 2)?.[1];
        if (!name) throw new Error('DXF block requires a name.');
        block = { name, tags: body, entities: [] };
        blocks.push(block);
        continue;
      }
      if (section === 'BLOCKS' && tag[1] === 'ENDBLK') {
        if (!block) throw new Error('Unexpected DXF ENDBLK.');
        block = null;
        continue;
      }
      if (section === 'BLOCKS' && !block) throw new Error('DXF entity outside block.');
      if (
        section === 'ENTITIES' &&
        body.some(([code, value]) => code === 67 && (!value || ![0, 1].includes(Number(value))))
      )
        throw new Error('Invalid DXF entity space flag.');
      const paperSpace =
        section === 'ENTITIES' &&
        body.some(([code, value]) =>
          code === 67 ? Number(value) === 1 : code === 410 && value.toLowerCase() !== 'model',
        );
      if (section === 'ENTITIES' && entities.length + paperSpaceCount >= dxfLimits.entities)
        throw new Error(`DXF exceeds ${dxfLimits.entities} entities.`);
      const layer = body.find(([code]) => code === 8)?.[1] ?? '0';
      const entity: DxfEntity = {
        layer,
        type: tag[1],
        tags: body,
        source: { type: tag[1], layer, handle: body.find(([code]) => code === 5)?.[1], line },
      };
      const target = block?.entities ?? entities;
      if (paperSpace) {
        paperSpaceCount++;
        // Legacy compound entities can have unflagged children that belong to the paper-space parent.
        const child =
          entity.type === 'POLYLINE' ? 'VERTEX' : entity.type === 'INSERT' ? 'ATTRIB' : null;
        if (child) {
          while (tags[i + 1]?.[1] === child) {
            i++;
            readBody();
          }
          if (tags[i + 1]?.[1] === 'SEQEND') {
            i++;
            readBody();
          }
        }
        continue;
      }
      if (entity.type === 'POLYLINE') {
        const vertices: Tag[][] = [];
        while (tags[i + 1]?.[1] === 'VERTEX') {
          i++;
          vertices.push(readBody());
        }
        if (tags[i + 1]?.[1] === 'SEQEND') {
          i++;
          readBody();
          target.push(legacyPolyline(entity, vertices));
        } else {
          target.push({ ...entity, issue: 'POLYLINE is missing its SEQEND record.' });
        }
      } else target.push(entity);
    }
  }
  if (eof && !entities.length && paperSpaceCount)
    throw new Error('DXF contains only paper-space entities. Export the artwork from model space.');
  if (!eof || !entities.length) throw new Error('DXF has no complete model-space entities.');
  const expanded = expandDxf(entities, blocks);
  if (!expanded.length) throw new Error('DXF has no expanded model-space entities.');
  const headerUnit = dxfHeaderUnit(conflictingUnits ? null : unitCode);
  const units = conflictingUnits
    ? null
    : unitCode === '4'
      ? 'mm'
      : unitCode === '1'
        ? 'in'
        : headerUnit
          ? 'header'
          : null;
  return {
    entities: expanded,
    units,
    ...(headerUnit ? { headerUnit } : {}),
    ...(paperSpaceCount
      ? {
          diagnostics: [
            {
              severity: 'warning',
              code: 'DXF_PAPER_SPACE',
              message: `Excluded ${paperSpaceCount} paper-space ${paperSpaceCount === 1 ? 'entity' : 'entities'}. The review shows model space.`,
            },
          ],
        }
      : {}),
    layers: [...new Set(expanded.map((entity) => entity.layer))],
  };
}

// Scalar duplicates are ambiguous; repeated vertex fields are separated before using this reader.
function number(tags: readonly Tag[], code: number, fallback?: number): number {
  const values = tags.filter(([key]) => key === code);
  if (values.length > 1) throw new Error(`Duplicate DXF group ${code}.`);
  const raw = values[0]?.[1];
  const value = raw === undefined ? fallback : raw === '' ? NaN : Number(raw);
  if (value === undefined || !Number.isFinite(value)) throw new Error(`Invalid DXF group ${code}.`);
  return value;
}

/** All finite line/circular-arc intersections; adjacent edges may meet only at their common endpoint. */
function intersections(a: BoundaryEdge, b: BoundaryEdge): PointMm[] {
  const points: PointMm[] = [];
  const add = (p: PointMm) => {
    if (
      distanceToEdge(p, a) <= EPS &&
      distanceToEdge(p, b) <= EPS &&
      !points.some((q) => distance(p, q) <= EPS)
    )
      points.push(p);
  };
  for (const p of [a.start, a.end, b.start, b.end]) add(p);
  if (a.arc && b.arc) {
    const l = a.arc,
      r = b.arc,
      dx = r.centre.x - l.centre.x,
      dy = r.centre.y - l.centre.y,
      d = Math.hypot(dx, dy);
    if (d <= EPS && Math.abs(l.radius - r.radius) <= EPS) {
      for (const edge of [a, b]) add(edgePoint(edge, 0.5));
    } else if (
      d > EPS &&
      d <= l.radius + r.radius + EPS &&
      d >= Math.abs(l.radius - r.radius) - EPS
    ) {
      const x = (l.radius * l.radius - r.radius * r.radius + d * d) / (2 * d),
        h = Math.sqrt(Math.max(0, l.radius * l.radius - x * x));
      for (const sign of [-1, 1])
        add({
          x: l.centre.x + (dx * x) / d - (sign * dy * h) / d,
          y: l.centre.y + (dy * x) / d + (sign * dx * h) / d,
        });
    }
  } else if (a.arc || b.arc) {
    const line = a.arc ? b : a,
      curve = a.arc ? a : b,
      arc = curve.arc;
    if (!arc) return points;
    const dx = line.end.x - line.start.x,
      dy = line.end.y - line.start.y,
      vx = line.start.x - arc.centre.x,
      vy = line.start.y - arc.centre.y;
    const length = dx * dx + dy * dy,
      dot = vx * dx + vy * dy,
      disc = dot * dot - length * (vx * vx + vy * vy - arc.radius * arc.radius);
    if (length && disc >= -EPS * length)
      for (const sign of [-1, 1]) {
        const t = (-dot + sign * Math.sqrt(Math.max(0, disc))) / length;
        if (t >= 0 && t <= 1) {
          const p = { x: line.start.x + t * dx, y: line.start.y + t * dy };
          if (onArc(curve, p)) add(p);
        }
      }
  } else {
    const ux = a.end.x - a.start.x,
      uy = a.end.y - a.start.y,
      vx = b.end.x - b.start.x,
      vy = b.end.y - b.start.y,
      den = ux * vy - uy * vx;
    if (den) {
      const wx = b.start.x - a.start.x,
        wy = b.start.y - a.start.y,
        t = (wx * vy - wy * vx) / den,
        s = (wx * uy - wy * ux) / den;
      if (t >= 0 && t <= 1 && s >= 0 && s <= 1)
        add({ x: a.start.x + t * ux, y: a.start.y + t * uy });
    } else {
      add(edgePoint(a, 0.5));
      add(edgePoint(b, 0.5));
    }
  }
  return points;
}

// Interpret selected closed CAD outlines as nested material boundaries in physical millimetres.
// Closed DXF outlines do not declare Gerber polarity. Nesting supplies even/odd material and hole ownership.
// Crossing/touching outlines have no unambiguous nesting contract and therefore fail admission.
export function resolveDxf(
  pattern: DxfPattern,
  units: DxfInputUnits,
  layers: readonly string[],
  settings?: DxfImportSettings,
): GeometryDocument {
  if (settings) {
    if (!['nested', 'openings'].includes(settings.mode) || !settings.types.length)
      throw new Error('Choose DXF boundary types and interpretation.');
    if (
      settings.types.some((type) => !pattern.entities.some((e) => e.type === type)) ||
      settings.indices?.some(
        (index) => !Number.isInteger(index) || index < 0 || index >= pattern.entities.length,
      )
    )
      throw new Error('DXF source selection is unavailable.');
    const entities = pattern.entities.filter(
      (e, index) =>
        settings.types.includes(e.type) &&
        (!settings.indices || settings.indices.includes(index)) &&
        layers.includes(e.layer),
    );
    if (!entities.length || entities.length > 10000)
      throw new Error('No DXF boundaries selected or selection exceeds 10000 entities.');
    const selected = { ...pattern, entities };
    if (entities.some(hasExplicitMaterial))
      return resolveExplicitMaterial(selected, units, layers, settings.mode);
    // Openings are independent positive operands. Nesting is meaningful only within the legacy strict mode.
    if (settings.mode === 'openings')
      return combineArtwork(
        entities.map((entity) => ({
          geometry: resolveDxf({ ...selected, entities: [entity] }, units, layers),
          polarity: 'dark' as const,
        })),
      );
    return resolveDxf(selected, units, layers);
  }
  if (
    pattern.entities.some((entity) => hasExplicitMaterial(entity) && layers.includes(entity.layer))
  )
    return resolveExplicitMaterial(pattern, units, layers, 'nested');
  return resolveNestedDxf(pattern, units, layers).geometry;
}

export const hasExplicitMaterial = (entity: DxfEntity) =>
  entity.type === 'HATCH' || hasPolylineWidth(entity);

function isBoardArtwork({ tags }: DxfEntity): boolean {
  return tags.some(
    ([code, value], i) =>
      code === 1001 &&
      value === dxfArtworkAppId &&
      tags[i + 1]?.[0] === 1070 &&
      tags[i + 1]?.[1] === '1',
  );
}

// Each HATCH contributes its own odd-parity image, independently of the outline interpretation.
// A positive-width polyline similarly defines its material on either side of the centreline.
function resolveExplicitMaterial(
  pattern: DxfPattern,
  units: DxfInputUnits,
  layers: readonly string[],
  mode: DxfImportSettings['mode'],
  mergeTouchingOuter = false,
): GeometryDocument {
  if (!layers.length || layers.some((layer) => !pattern.layers.includes(layer)))
    throw new Error('Choose available DXF layers.');
  const entities = pattern.entities.filter((entity) => layers.includes(entity.layer));
  const outlines = entities.filter((entity) => !hasExplicitMaterial(entity));
  const factor = dxfUnitFactor(pattern, units);
  const material = resolveDxfHatches(entities, factor).map(({ geometry }) => geometry);
  for (const entity of entities.filter(hasPolylineWidth)) {
    assertDxfEntity(entity);
    const footprint = readPlacedPolyline(entity, factor).material;
    if (!footprint) throw new Error('DXF polyline has no positive-width footprint.');
    material.push(footprint);
  }
  if (outlines.length) {
    const source = { ...pattern, entities: outlines };
    material.push(
      mergeTouchingOuter
        ? resolveMergedDxf(source, units, layers)
        : resolveDxf(source, units, layers, {
            mode,
            types: [...new Set(outlines.map(({ type }) => type))],
          }),
    );
  }
  return combineArtwork(material.map((geometry) => ({ geometry, polarity: 'dark' })));
}

export function resolveDxfHatches(entities: readonly DxfEntity[], factor: number) {
  const tick = boundaryBudget();
  return entities
    .filter(({ type }) => type === 'HATCH')
    .map((entity) => {
      try {
        assertDxfEntity(entity);
        const { contours, approximated } = hatchContours(entity, factor);
        const geometry = nestContours(contours, tick, {
          explicitParity: true,
          preserveSeparated: isBoardArtwork(entity),
        }).geometry;
        return {
          id: entity.sourceId,
          geometry: approximated
            ? freezeGeometry({
                ...geometry,
                approximated: true,
                toleranceMm:
                  DXF_CURVE_TOLERANCE_MM + (geometry.approximated ? geometry.toleranceMm : 0),
              })
            : geometry,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`HATCH on layer "${entity.layer}": ${message}`);
      }
    });
}

// SVG nonzero fills need the original winding for each boundary after parent-first ordering.
export function resolveNestedDxf(
  pattern: DxfPattern,
  units: DxfInputUnits,
  layers: readonly string[],
) {
  const factor = dxfUnitFactor(pattern, units);
  if (!layers.length || layers.some((layer) => !pattern.layers.includes(layer)))
    throw new Error('Choose available DXF layers.');
  let vertexCount = 0;
  let approximated = false;
  const entities = pattern.entities.filter((entity) => layers.includes(entity.layer));
  const contours = entities.map((entity): Contour => {
    assertDxfEntity(entity);
    const { type, tags } = entity;
    // Width/extrusion would change the filled footprint; group 40 is instead the radius for CIRCLE.
    for (const code of [30, 38, 39, 40, 41, 43, 210, 220, 230]) {
      if (
        (type === 'CIRCLE' && code === 40) ||
        (['ELLIPSE', 'SPLINE'].includes(type) && [40, 41].includes(code)) ||
        (type === 'SPLINE' && [210, 220, 230].includes(code))
      )
        continue;
      const expected = code === 230 ? 1 : 0;
      for (const [key, value] of tags)
        if (key === code && (!Number.isFinite(Number(value)) || Number(value) !== expected))
          throw new Error('DXF must have zero elevation/width/thickness and normal +Z extrusion.');
    }
    if (type === 'CIRCLE') {
      const radius = number(tags, 40) * factor,
        centre = { x: number(tags, 10) * factor, y: number(tags, 20) * factor };
      if (!(radius > 0)) throw new Error('DXF circle radius must be positive.');
      scaledCoordinate(centre.x - radius);
      scaledCoordinate(centre.x + radius);
      scaledCoordinate(centre.y - radius);
      scaledCoordinate(centre.y + radius);
      return { kind: 'circle', centre, radius, depth: 0 };
    }
    if (type === 'ELLIPSE' || type === 'SPLINE') {
      const curve = type === 'ELLIPSE' ? readEllipse(tags, factor) : readSpline(tags, factor);
      if (!(curve.type === 'ELLIPSE' ? ellipseClosed(curve) : curve.closed))
        throw new Error(`Open DXF ${type} can be used as linework.`);
      const vertices =
        curve.type === 'ELLIPSE' ? approximateEllipse(curve) : approximateSpline(curve);
      vertexCount += vertices.length;
      if (vertexCount > dxfLimits.vertices)
        throw new Error(`DXF exceeds ${dxfLimits.vertices} boundary vertices.`);
      approximated = true;
      return { kind: 'path', vertices, depth: 0 };
    }
    if (type !== 'LWPOLYLINE')
      throw new Error(
        `Unsupported DXF entity ${type}; use closed LWPOLYLINE or CIRCLE boundaries.`,
      );
    const {
      primitive: { closed, vertices },
      output,
    } = readPlacedPolyline(entity, factor);
    if (output?.some(({ type }) => type === 'ELLIPSE')) approximated = true;
    if (!closed) throw new Error('DXF polyline must be closed and un-fitted.');
    vertexCount += vertices.length;
    if (vertexCount > dxfLimits.vertices)
      throw new Error(`DXF exceeds ${dxfLimits.vertices} boundary vertices.`);
    if (
      vertices.some((v, i) => {
        const next = vertices[(i + 1) % vertices.length];
        return next && v[0] === next[0] && v[1] === next[1];
      })
    )
      throw new Error('DXF has a zero-length edge.');
    return { kind: 'path', vertices, depth: 0 };
  });
  if (!contours.length) throw new Error('No DXF opening boundaries selected.');
  const nested = nestContours(contours, boundaryBudget(), {
    preserveSeparated: layers.length === 1 && entities.every(isBoardArtwork),
  });
  return approximated
    ? {
        ...nested,
        geometry: freezeGeometry({
          ...nested.geometry,
          approximated: true,
          toleranceMm: DXF_CURVE_TOLERANCE_MM,
        }),
      }
    : nested;
}

const boundaryValidationLimit = 2_000_000;

function boundaryBudget() {
  let work = 0;
  return () => {
    if (++work > boundaryValidationLimit)
      throw new Error(`DXF validation exceeds ${boundaryValidationLimit} boundary checks.`);
  };
}

function indexBoundary(contour: Contour) {
  const edges = boundaryEdges(contour);
  const box = contourBounds(contour);
  const edgeBounds =
    contour.kind === 'circle'
      ? [box]
      : contour.vertices.map((start, i) => {
          const [x, y] = contour.vertices[i + 1] ?? contour.vertices[0] ?? start;
          return contourBounds({ kind: 'path', depth: 0, vertices: [start, [x, y, 0]] });
        });
  return { edges, box, edgeBounds, edgeCandidates: boundsQuery(edgeBounds, EPS) };
}

function boundariesTouch(
  a: ReturnType<typeof indexBoundary>,
  b: ReturnType<typeof indexBoundary>,
  tick: () => void,
): boolean {
  const [smaller, larger] = a.edges.length <= b.edges.length ? [a, b] : [b, a];
  return smaller.edgeBounds.some((box, i) => {
    tick();
    const first = smaller.edges[i];
    return (
      first !== undefined &&
      larger.edgeCandidates(box, larger.edges.length, (j) => {
        tick();
        const second = larger.edges[j];
        return second !== undefined && closestEdges(first, second).distance <= EPS;
      })
    );
  });
}

function boundsEnclose(
  outer: ReturnType<typeof contourBounds>,
  inner: ReturnType<typeof contourBounds>,
) {
  return (
    outer.min.x <= inner.min.x &&
    outer.min.y <= inner.min.y &&
    outer.max.x >= inner.max.x &&
    outer.max.y >= inner.max.y
  );
}

function nestContours(
  contours: readonly Contour[],
  tick: () => void,
  { explicitParity = false, preserveSeparated = false } = {},
) {
  const items = contours.map((contour) => ({
    contour,
    area: contourArea(contour),
    ...indexBoundary(contour),
  }));
  const candidates = boundsQuery(
    items.map(({ box }) => box),
    EPS,
  );
  let needsParityResolution = false;
  for (const [k, item] of items.entries()) {
    const { contour, edges, box, area, edgeBounds, edgeCandidates } = item;
    for (const p of [box.min, box.max]) {
      scaledCoordinate(p.x);
      scaledCoordinate(p.y);
    }
    if (!(area > 1e-12)) throw new Error('DXF has a degenerate boundary.');
    if (contour.kind === 'path') {
      for (const [j, edgeBox] of edgeBounds.entries())
        edgeCandidates(edgeBox, j, (i) => {
          tick();
          const a = edges[i],
            b = edges[j];
          if (!a || !b) throw new Error('Missing DXF boundary edge.');
          // A two-edge arc/chord loop shares both endpoints; larger loops may share only one adjacent vertex.
          const adjacent = j === i + 1 || (i === 0 && j === edges.length - 1);
          const allowed = j === i + 1 ? a.end : a.start;
          if (
            intersections(a, b).some(
              (p) =>
                !adjacent ||
                (distance(p, allowed) > EPS &&
                  !(edges.length === 2 && distance(p, a.start) <= EPS)),
            )
          )
            throw new Error('DXF boundary crosses, touches or overlaps itself.');
          return false;
        });
    }
    if (!needsParityResolution)
      needsParityResolution = candidates(box, k, (j) => {
        const other = items[j];
        if (!other) return false;
        // Exported contours can share a seam while remaining separate in the canonical board.
        // A separating axis proves their interiors disjoint without sampling either boundary.
        if (
          preserveSeparated &&
          (['x', 'y'] as const).some(
            (axis) => box.max[axis] <= other.box.min[axis] || other.box.max[axis] <= box.min[axis],
          )
        )
          return false;
        if (!boundariesTouch(item, other, tick)) return false;
        if (!explicitParity)
          throw new Error('DXF boundaries cross or touch; separate the openings.');
        return true;
      });
  }
  if (needsParityResolution) {
    // Explicit hatch parity determines the material even when strict containment is ambiguous.
    // The shared resolver reconstructs analytic boundaries where the Boolean result permits it.
    const geometry = resolveExposures([
      {
        polarity: 'dark',
        shape: {
          kind: 'region',
          contours: contours.map((contour) => {
            if (contour.kind !== 'path') throw new Error('Expected a HATCH polyline boundary.');
            return contour.vertices;
          }),
        },
      },
    ]);
    if (!geometry.boundsMm) throw new Error('HATCH defines no material.');
    return { geometry, sourceIndices: [] };
  }
  // Strict containment requires the entire inner bounds. A point on an admitted shared seam
  // cannot identify containment by itself.
  // Choose the smallest containing loop as the immediate parent, preserving islands inside holes.
  const parents = items.map(({ edges, box }, i) => {
    const point = edges[0]?.start;
    let parent: number | null = null;
    let parentArea = Infinity;
    if (!point) throw new Error('Empty DXF boundary.');
    candidates({ min: point, max: point }, contours.length, (j) => {
      if (j === i) return false;
      tick();
      const other = items[j];
      if (
        other &&
        (other.area < parentArea || (other.area === parentArea && parent !== null && j < parent)) &&
        boundsEnclose(other.box, box) &&
        contourContains(other.contour, point)
      ) {
        parent = j;
        parentArea = other.area;
      }
      return false;
    });
    return parent;
  });
  const resolved = contours.map((contour, i): Contour => {
    let depth = 0;
    for (let p = parents[i]; p !== null && p !== undefined; p = parents[p]) {
      if (++depth > contours.length) throw new Error('Invalid DXF containment.');
    }
    if (contour.kind === 'circle') return { ...contour, depth };
    let signed = 0;
    // A local origin avoids losing winding information when a small pattern is placed far from (0,0).
    const origin = contour.vertices[0] ?? [0, 0, 0];
    const ownEdges = boundaryEdges(contour);
    for (const [j, a] of contour.vertices.entries()) {
      const b = contour.vertices[(j + 1) % contour.vertices.length];
      if (!b) continue;
      signed +=
        ((a[0] - origin[0]) * (b[1] - origin[1]) - (b[0] - origin[0]) * (a[1] - origin[1])) / 2;
      if (a[2]) {
        const arc = ownEdges[j]?.arc;
        if (arc) signed += (arc.radius ** 2 * (arc.sweep - Math.sin(arc.sweep))) / 2;
      }
    }
    return {
      ...contour,
      depth,
      vertices:
        signed > 0 === (depth % 2 === 0) ? contour.vertices : reverseVertices(contour.vertices),
    };
  });
  const sourceIndices = resolved.map((_, index) => index);
  if (parents.some((parent, index) => parent !== null && parent > index))
    sourceIndices.sort((a, b) => (resolved[a]?.depth ?? 0) - (resolved[b]?.depth ?? 0));
  const orderedIndex = new Map(sourceIndices.map((source, index) => [source, index]));
  const geometry = freezeGeometry({
    shapes: [],
    contours: sourceIndices.map((source) => resolved[source] as Contour),
    contourParents: sourceIndices.map((source) => {
      const parent = parents[source];
      return parent == null ? null : (orderedIndex.get(parent) as number);
    }),
    boundsMm: unionBounds(resolved.map(contourBounds)),
    areaMm2: resolved.reduce((sum, c) => sum + (c.depth % 2 ? -1 : 1) * contourArea(c), 0),
    holes: resolved.filter((c) => c.depth % 2 === 1).length,
    components: resolved.filter((c) => c.depth % 2 === 0).length,
    toleranceMm: 0.000001,
    approximated: false,
  });
  return { geometry, sourceIndices };
}

// Workspace material admission first resolves each strict nesting tree, then unions its material with
// neighbouring trees. Subtracting every hole from a global union would erase unrelated solid artwork.
// SVG, replacement recipes and library imports retain resolveDxf's historical strict contract.
export function resolveMergedDxf(
  pattern: DxfPattern,
  units: DxfInputUnits,
  layers: readonly string[],
  settings?: DxfImportSettings,
): GeometryDocument {
  if (settings && settings.mode !== 'nested')
    throw new Error('Merged DXF material requires nested-boundary interpretation.');
  if (!layers.length || layers.some((layer) => !pattern.layers.includes(layer)))
    throw new Error('Choose available DXF layers.');
  if (
    settings?.types.some((type) => !pattern.entities.some((e) => e.type === type)) ||
    settings?.indices?.some(
      (index) => !Number.isInteger(index) || index < 0 || index >= pattern.entities.length,
    )
  )
    throw new Error('DXF source selection is unavailable.');
  const indices = settings?.indices ? new Set(settings.indices) : null;
  const entities = pattern.entities.filter(
    (entity, index) =>
      layers.includes(entity.layer) &&
      (!settings || settings.types.includes(entity.type)) &&
      (!indices || indices.has(index)),
  );
  if (!entities.length || entities.length > 10000)
    throw new Error('Choose 1–10000 closed DXF boundaries.');
  if (entities.some(hasExplicitMaterial))
    return resolveExplicitMaterial({ ...pattern, entities }, units, layers, 'nested', true);
  if (layers.length === 1 && entities.every(isBoardArtwork))
    return resolveNestedDxf({ ...pattern, entities }, units, layers).geometry;
  // Reuse all existing entity, self-intersection, coordinate-range and analytic-curve validation.
  const resolved = entities.map((entity) =>
    resolveDxf({ ...pattern, entities: [entity] }, units, layers),
  );
  const contours = resolved.map(({ contours: boundaries }) => {
    const contour = boundaries[0];
    if (!contour) throw new Error('Empty DXF boundary.');
    return contour;
  });
  const boundaries = contours.map(indexBoundary);
  const bounds = boundaries.map(({ box }) => box),
    areas = contours.map(contourArea);
  const candidates = contours.map(() => [] as number[]),
    contacts: [number, number][] = [];
  let work = 0;
  const tick = () => {
    if (++work > boundaryValidationLimit)
      throw new Error(`DXF merged nesting exceeds ${boundaryValidationLimit} validation steps.`);
  };
  const containsBounds = (a: number, b: number) => {
    const outer = bounds[a],
      inner = bounds[b];
    return (
      !!outer &&
      !!inner &&
      outer.min.x <= inner.min.x &&
      outer.min.y <= inner.min.y &&
      outer.max.x >= inner.max.x &&
      outer.max.y >= inner.max.y
    );
  };
  const query = boundsQuery(bounds, EPS);
  for (const [i, box] of bounds.entries())
    query(box, i, (j) => {
      tick();
      // Physical bounds are a broad phase only; all potential containment/contact uses analytic edges.
      const leftBoundary = boundaries[i],
        rightBoundary = boundaries[j];
      if (!leftBoundary || !rightBoundary) throw new Error('Missing DXF boundary.');
      if (boundariesTouch(leftBoundary, rightBoundary, tick)) {
        contacts.push([i, j]);
        return false;
      }
      const first = leftBoundary.edges[0]?.start,
        second = rightBoundary.edges[0]?.start;
      const left = contours[i],
        right = contours[j];
      if (!first || !second || !left || !right) throw new Error('Missing DXF boundary.');
      // Simple, non-intersecting loops have constant containment along their complete boundary.
      if (containsBounds(j, i) && contourContains(right, first)) candidates[i]?.push(j);
      if (containsBounds(i, j) && contourContains(left, second)) candidates[j]?.push(i);
      return false;
    });
  // Disjoint and strictly nested contours already define material. A Boolean union would
  // tessellate every analytic curve and could exhaust the clipping budget on a valid drawing.
  if (!contacts.length && resolved.every(({ approximated }) => !approximated))
    return nestContours(contours, boundaryBudget()).geometry;
  const parents = candidates.map(
    (list) => [...list].sort((a, b) => (areas[a] ?? 0) - (areas[b] ?? 0))[0] ?? null,
  );
  const ancestors = (index: number) => {
    const result: number[] = [];
    for (
      let parent = parents[index];
      parent !== null && parent !== undefined;
      parent = parents[parent]
    ) {
      tick();
      if (result.includes(parent)) throw new Error('Invalid DXF nesting cycle.');
      result.push(parent);
    }
    return result;
  };
  const ancestry = contours.map((_, index) => ancestors(index));
  for (const [index, list] of candidates.entries())
    if (list.some((parent) => !ancestry[index]?.includes(parent)))
      throw new Error(
        'DXF nested boundary has ambiguous ownership between overlapping outer shapes.',
      );
  for (const [a, b] of contacts) {
    // A touching inner loop could be a cutout or independent positive shape. Never promote it to
    // material merely because strict containment failed; require explicit source editing instead.
    if (parents[a] !== null || parents[b] !== null || containsBounds(a, b) || containsBounds(b, a))
      throw new Error(
        'DXF nested boundaries touch or overlap ambiguously; only independent outer shapes may merge.',
      );
  }
  const groups = new Map<number, DxfEntity[]>();
  for (const [index, entity] of entities.entries()) {
    const root = ancestry[index]?.at(-1) ?? index;
    const group = groups.get(root) ?? [];
    group.push(entity);
    groups.set(root, group);
  }
  return combineArtwork(
    [...groups.values()].map((group) => ({
      geometry: resolveDxf({ ...pattern, entities: group }, units, layers),
      polarity: 'dark' as const,
    })),
  );
}
