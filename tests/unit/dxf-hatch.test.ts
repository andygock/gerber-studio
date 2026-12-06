import { readFileSync } from 'node:fs';
import { exportDxf, exportDxfLinework } from '@gerber-studio/exporter-dxf';
import { boundaryEdges, containsPoint } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

const fixture = (units: 'mm' | 'in') =>
  readFileSync(`tests/fixtures/dxf-hatch/nested-${units}.dxf`, 'utf8');
const read = (text: string) => executeReplacementJob({ kind: 'read', text });
const settings = { mode: 'nested', types: ['HATCH'] } as const;

describe.each(['mm', 'in'] as const)('DXF HATCH import in %s', (units) => {
  it('preserves entity selection, coordinates, arc direction and explicit hole ownership', () => {
    const pattern = read(fixture(units));
    expect(pattern.units).toBe(units);
    expect(pattern.layers).toEqual(['Stencil', 'Marks']);
    const job = { kind: 'import' as const, pattern, units, layers: ['Stencil'] };
    for (const mode of ['nested', 'openings'] as const) {
      const geometry = executeReplacementJob({
        ...job,
        dxfSettings: { ...settings, mode },
        mergeTouchingOuter: true,
      });
      expect(geometry.areaMm2).toBeCloseTo(320 - 21 * Math.PI, 9);
      expect(geometry.contourParents).toEqual([null, 0, 1]);
      expect(geometry.holes).toBe(1);
      expect(geometry.components).toBe(2);
      expect(geometry.approximated).toBe(false);
      expect(geometry.boundsMm?.min.x).toBeCloseTo(20, 9);
      expect(geometry.boundsMm?.min.y).toBeCloseTo(-10, 9);
      expect(geometry.boundsMm?.max.x).toBeCloseTo(40, 9);
      expect(geometry.boundsMm?.max.y).toBeCloseTo(6, 9);
      const [, hole, island] = geometry.contours;
      if (!hole || !island) throw new Error('Missing hatch contours.');
      expect(boundaryEdges(hole).map(({ arc }) => arc?.sweep)).toEqual([-Math.PI, -Math.PI]);
      expect(boundaryEdges(island).map(({ arc }) => arc?.sweep)).toEqual([Math.PI, Math.PI]);
      expect(containsPoint(geometry, { x: 32.5, y: -2 })).toBe(false);
      expect(containsPoint(geometry, { x: 29, y: -2 })).toBe(true);
    }
    const geometry = executeReplacementJob({
      ...job,
      layers: pattern.layers,
      dxfSettings: settings,
      mergeTouchingOuter: true,
    });
    expect(geometry.areaMm2).toBeCloseTo(320 - 20.75 * Math.PI, 9);
    expect(geometry.holes).toBe(1);
    expect(geometry.components).toBe(3);
    expect(containsPoint(geometry, { x: 32.5, y: -2 })).toBe(true);
    const marks = executeReplacementJob({
      ...job,
      layers: pattern.layers,
      dxfSettings: { ...settings, indices: [1] },
    });
    expect(marks.areaMm2).toBeCloseTo(Math.PI / 4, 9);
    const gerber = executeReplacementJob({
      kind: 'dxfGerber',
      pattern,
      units,
      layers: ['Stencil'],
      settings: { ...settings, mode: 'openings' },
      separateFrames: true,
      lineWidthMm: 0.05,
    });
    expect(gerber.files.map(({ suffix }) => suffix)).toEqual(['openings']);
    const interpreted = interpretGerber(gerber.files[0]?.text ?? '').geometry;
    expect(interpreted?.areaMm2).toBeCloseTo(320 - 21 * Math.PI, 5);
    expect(interpreted?.boundsMm).toEqual({ min: { x: 20, y: -10 }, max: { x: 40, y: 6 } });
    expect(interpreted?.holes).toBe(1);
    expect(interpreted?.components).toBe(2);
  });

  it('round trips production outline and solid DXF through the preview, import and Gerber jobs', () => {
    const source = interpretGerber(readFileSync('tests/fixtures/m03/f014.gbr', 'utf8')).geometry;
    if (!source) throw new Error('Missing F014 geometry.');
    for (const mode of ['outlines', 'filled'] as const) {
      const pattern = read(exportDxf(source, { units, mode }));
      expect(pattern.units).toBe(units);
      expect(pattern.layers).toEqual(['Artwork']);
      const types = mode === 'filled' ? ['HATCH'] : ['LWPOLYLINE'];
      const selection = { pattern, units, layers: pattern.layers };
      const preview = executeReplacementJob({
        kind: 'simplifyDxf',
        ...selection,
        types,
        unique: false,
      });
      expect(preview.hatches).toHaveLength(mode === 'filled' ? 1 : 0);
      expect(preview.bounds?.max.x).toBeCloseTo(10, 9);
      expect(preview.bounds?.max.y).toBeCloseTo(10, 9);
      const dxfSettings = { mode: 'nested', types } as const;
      const geometry = executeReplacementJob({
        kind: 'import',
        ...selection,
        dxfSettings,
        mergeTouchingOuter: true,
      });
      expect(geometry.areaMm2).toBeCloseTo(68, 9);
      expect(geometry.holes).toBe(1);
      expect(geometry.components).toBe(2);
      const gerber = executeReplacementJob({
        kind: 'dxfGerber',
        ...selection,
        settings: dxfSettings,
        separateFrames: false,
        lineWidthMm: 0.05,
      });
      const interpreted = interpretGerber(gerber.files[0]?.text ?? '').geometry;
      expect(interpreted?.areaMm2).toBeCloseTo(68, 5);
      expect(interpreted?.holes).toBe(1);
      expect(interpreted?.components).toBe(2);
    }
  });

  it('round trips linework without changing sweep or inferring material', () => {
    const pattern = read(
      exportDxfLinework(
        [
          {
            name: 'Cut',
            entities: [{ type: 'ARC', centre: [22, -2], radius: 2, start: 270, end: 0 }],
          },
          { name: 'Guide', entities: [{ type: 'LINE', start: [20, -2], end: [23, -2] }] },
        ],
        units,
      ),
    );
    const preview = executeReplacementJob({
      kind: 'simplifyDxf',
      pattern,
      units,
      layers: pattern.layers,
      types: ['ARC', 'LINE'],
      unique: false,
    });
    expect(pattern.units).toBe(units);
    expect(preview.hatches).toEqual([]);
    expect(preview.drawing.entities.map(({ layer }) => layer)).toEqual(['Cut', 'Guide']);
    const arc = preview.drawing.entities[0]?.primitive;
    if (arc?.type !== 'ARC') throw new Error('Missing arc.');
    expect([arc.start, arc.end]).toEqual([270, 0]);
    expect(arc.centre[0]).toBeCloseTo(22, 9);
    expect(arc.centre[1]).toBeCloseTo(-2, 9);
    expect(arc.radius).toBeCloseTo(2, 9);
    expect(preview.bounds?.min.x).toBeCloseTo(20, 9);
    expect(preview.bounds?.min.y).toBeCloseTo(-4, 9);
    expect(preview.bounds?.max.x).toBeCloseTo(24, 9);
    expect(preview.bounds?.max.y).toBeCloseTo(-2, 9);
  });
});

it('round trips the approved F058 solid hatch with point-contact boundaries', () => {
  const source = interpretGerber(
    readFileSync('tests/fixtures/touching-holes/f058.gbr', 'utf8'),
  ).geometry;
  if (!source) throw new Error('Missing F058 geometry.');
  const pattern = read(exportDxf(source, { mode: 'filled' }));
  const geometry = executeReplacementJob({
    kind: 'import',
    pattern,
    units: 'mm',
    layers: pattern.layers,
    dxfSettings: settings,
  });
  expect(geometry.areaMm2).toBeCloseTo(30.5, 9);
  expect(geometry.holes).toBe(1);
  expect(geometry.components).toBe(2);
});

it('resolves a planar hatch with negative extrusion in world coordinates', () => {
  const source = read(fixture('mm'));
  const entities = source.entities.map((entity) => ({
    ...entity,
    tags: entity.tags.map(([code, value]) => [code, code === 230 ? '-1' : value] as const),
  }));
  const geometry = executeReplacementJob({
    kind: 'import',
    pattern: { ...source, entities },
    units: 'mm',
    layers: ['Stencil'],
  });
  expect(geometry.boundsMm).toEqual({ min: { x: -40, y: -10 }, max: { x: -20, y: 6 } });
  expect(geometry.areaMm2).toBeCloseTo(320 - 21 * Math.PI, 9);
  expect(geometry.holes).toBe(1);
  expect(geometry.components).toBe(2);
});

it.each([
  [70, '0', 'solid HATCH'],
  [73, '0', 'open boundary'],
  [75, '2', 'odd-parity'],
  [91, '4', 'group 92'],
  [92, '0', 'polyline'],
  [93, '1', 'count'],
  [220, '1', 'tilted'],
] as const)(
  'reports unsupported or malformed hatch group %d without importing it',
  (code, value, message) => {
    const pattern = read(fixture('mm'));
    const entity = pattern.entities[0];
    if (!entity) throw new Error('Missing fixture hatch.');
    const index = entity.tags.findIndex(([key]) => key === code);
    const tags = entity.tags.map((tag, i) => (i === index ? ([code, value] as const) : tag));
    expect(() =>
      executeReplacementJob({
        kind: 'import',
        pattern: { ...pattern, entities: [{ ...entity, tags }] },
        units: 'mm',
        layers: ['Stencil'],
        dxfSettings: settings,
      }),
    ).toThrow(`HATCH on layer "Stencil":`);
    expect(() =>
      executeReplacementJob({
        kind: 'simplifyDxf',
        pattern: { ...pattern, entities: [{ ...entity, tags }] },
        units: 'mm',
        layers: ['Stencil'],
        types: ['HATCH'],
        unique: false,
      }),
    ).toThrow(message);
  },
);
