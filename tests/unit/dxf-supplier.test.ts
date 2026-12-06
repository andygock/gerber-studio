import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { containsPoint } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';
import { readDxf, resolveDxf } from '../../apps/web/artwork/dxf';
import { dxfToGerber } from '../../apps/web/artwork/dxf/gerber';
import { dxfLinework, writeDxfLinework } from '../../apps/web/artwork/dxf/linework';
import { approximateSpline } from '../../apps/web/artwork/dxf/spline';
import { dxfNumber } from '../../apps/web/artwork/dxf/tags';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

const fixture = () => readFileSync('tests/fixtures/dxf-supplier/annotated-mm.dxf');

it('preserves affine bulges as native ellipse segments and affine widths as physical boundaries', () => {
  const bytes = readFileSync('tests/fixtures/dxf-supplier/affine-polyline-mm.dxf');
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(
    '346cd9e4f7e6dc87ec8bc4c524833c607401b5ed683daebc95497912bcc57212',
  );
  const pattern = readDxf(bytes.toString());
  const drawing = dxfLinework(pattern, 'mm', pattern.layers, ['LWPOLYLINE']);
  expect(drawing.entities[0]?.output?.map(({ type }) => type)).toEqual(['ELLIPSE', 'LINE']);
  const [trace] = drawing.entities.filter(({ layer }) => layer === 'Trace');
  expect(trace?.material?.areaMm2).toBeCloseTo(72, 9);
  expect(trace?.material?.boundsMm).toEqual({ min: { x: 10, y: -11 }, max: { x: 18, y: 1 } });
  const halfEllipse = resolveDxf(pattern, 'mm', ['Bounds']);
  expect(halfEllipse.toleranceMm).toBe(0.005);
  expect(halfEllipse.approximated).toBe(true);
  expect(Math.abs(halfEllipse.areaMm2 - 12 * Math.PI)).toBeLessThan(0.15);
  expect(halfEllipse.boundsMm?.min.y).toBeCloseTo(14, 2);
  const output = readDxf(writeDxfLinework(drawing, 'mm'));
  expect(output.entities.map(({ type }) => type)).toEqual(['ELLIPSE', 'LINE', 'LWPOLYLINE']);
});

it('keeps closed cutting paths as independent linework when requested', () => {
  const pattern = readDxf(fixture().toString());
  const preview = executeReplacementJob({
    kind: 'simplifyDxf',
    pattern,
    units: 'mm',
    layers: ['Marks'],
    types: ['CIRCLE'],
    unique: false,
    review: true,
    materialMode: 'nested',
    closedAsLinework: true,
  });
  expect(preview.review.map(({ role }) => role)).toEqual(['linework']);
  expect(preview.material).toBeNull();
  expect(preview.text).toContain('CIRCLE');
  const output = dxfToGerber(
    pattern,
    'mm',
    ['Marks'],
    { mode: 'nested', types: ['CIRCLE'] },
    true,
    0.05,
    true,
  );
  expect(output.files.map(({ suffix }) => suffix)).toEqual(['outline']);
  const geometry = interpretGerber(output.files[0]?.text ?? '').geometry;
  expect(geometry?.holes).toBe(1);
  expect(geometry?.areaMm2).toBeCloseTo(0.1 * Math.PI, 8);
});

it('applies centimetre header units to material and linework without moving the origin', () => {
  const bytes = readFileSync('tests/fixtures/dxf-supplier/units-cm.dxf');
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(
    '2c00e32a8338196e58802e46a5af60fd730f36011bfc767a501609bd59619b8b',
  );
  const source = bytes.toString();
  const pattern = readDxf(source);
  expect(pattern.units).toBe('header');
  expect(pattern.headerUnit).toEqual(['Centimetres', 10]);
  const material = resolveDxf(pattern, 'header', ['0']);
  expect(material.boundsMm).toEqual({ min: { x: 22, y: -15 }, max: { x: 28, y: -9 } });
  expect(material.areaMm2).toBeCloseTo(9 * Math.PI, 9);
  const linework = dxfLinework(pattern, 'header', ['0'], ['CIRCLE']);
  expect(linework.entities[0]?.primitive).toEqual({ type: 'CIRCLE', centre: [25, -12], radius: 3 });
  const conflicting = source.replace(
    '$INSUNITS\n 70\n5\n',
    '$INSUNITS\n 70\n5\n  9\n$INSUNITS\n 70\n1\n',
  );
  expect(readDxf(conflicting).units).toBeNull();
});

it('round trips a native rational spline and bounds its manufacturing approximation', () => {
  const pattern = readDxf(fixture().toString());
  const drawing = dxfLinework(pattern, 'mm', ['Cut'], ['SPLINE']);
  const spline = drawing.entities[0]?.primitive;
  if (spline?.type !== 'SPLINE') throw new Error('Missing rational spline.');
  expect(spline.weights).toEqual([1, Math.sqrt(0.5), 1]);
  const vertices = approximateSpline(spline);
  expect(vertices[0]).toEqual([62, 0, 0]);
  expect(vertices.at(-1)).toEqual([60, 2, 0]);
  for (const [i, [x, y]] of vertices.entries()) {
    expect(Math.hypot(x - 60, y)).toBeCloseTo(2, 10);
    const next = vertices[i + 1];
    if (next) expect(2 - Math.hypot((x + next[0]) / 2 - 60, (y + next[1]) / 2)).toBeLessThan(0.005);
  }
  const restored = readDxf(writeDxfLinework(drawing, 'in'));
  expect(dxfLinework(restored, 'in', ['Cut'], ['SPLINE']).entities[0]?.primitive.type).toBe(
    'SPLINE',
  );
  const conversion = dxfToGerber(
    pattern,
    'mm',
    ['Cut'],
    {
      mode: 'nested',
      types: ['SPLINE'],
    },
    false,
    0.05,
  );
  expect(conversion.files.map(({ suffix }) => suffix)).toEqual(['outline']);
  expect(conversion.summary).toContain('0.005 mm');
});

it('imports a legacy bulged polyline at its original offset with the parent handle', () => {
  const bytes = fixture();
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(
    '391a446409b449cdc105a234101d7909d614d3866ecfc8ef1fa30774b443036c',
  );
  const pattern = readDxf(bytes.toString());
  const polyline = pattern.entities.find((entity) => entity.source?.handle === '35');
  expect(polyline?.source).toMatchObject({ type: 'POLYLINE', handle: '35', layer: 'Board' });
  expect(pattern.entities.some(({ type }) => type === 'VERTEX' || type === 'SEQEND')).toBe(false);
  const geometry = resolveDxf(pattern, 'mm', ['Board'], { mode: 'nested', types: ['LWPOLYLINE'] });
  expect(geometry.boundsMm).toEqual({ min: { x: 10, y: -8 }, max: { x: 14, y: -6 } });
  expect(geometry.areaMm2).toBeCloseTo(2 * Math.PI, 9);
  const wide = pattern.entities.find((entity) => entity.source?.handle === '39');
  expect(wide?.tags.filter(([code]) => code === 40 || code === 41)).toEqual([
    [40, '2'],
    [41, '4'],
    [40, '0'],
    [41, '0'],
  ]);
  const width = dxfLinework(pattern, 'mm', ['Stencil'], ['LWPOLYLINE']);
  expect(width.bounds).toEqual({ min: { x: 20, y: -8 }, max: { x: 24, y: -4 } });
  expect(width.entities[0]?.material?.areaMm2).toBeCloseTo(12, 9);
  const restored = readDxf(writeDxfLinework(width, 'in'));
  expect(
    dxfLinework(restored, 'in', ['Stencil'], ['LWPOLYLINE']).entities[0]?.material?.areaMm2,
  ).toBeCloseTo(12, 9);
});

it('applies reflected anisotropic insert arrays and retains source identity and layer', () => {
  const pattern = readDxf(fixture().toString());
  const linework = dxfLinework(pattern, 'mm', ['Board'], ['LINE']);
  expect(linework.entities).toHaveLength(2);
  for (const [i, { primitive }] of linework.entities.entries()) {
    if (primitive.type !== 'LINE') throw new Error('Expected a transformed line.');
    expect(primitive.start).toEqual([30, 5 + 8 * i]);
    expect(primitive.end[0]).toBeCloseTo(24, 9);
    expect(primitive.end[1]).toBeCloseTo(3 + 8 * i, 9);
  }
  const lines = pattern.entities.filter(({ type, layer }) => type === 'LINE' && layer === 'Board');
  expect(lines[0]?.source).toMatchObject({ type: 'LINE', layer: '0' });
  expect(lines[0]?.source).toEqual(lines[1]?.source);
  expect(lines[0]?.sourceId).not.toEqual(lines[1]?.sourceId);
  const arcs = pattern.entities.filter(
    ({ type, source }) => type === 'ELLIPSE' && source?.type === 'ARC',
  );
  expect(arcs).toHaveLength(2);
  for (const [i, { tags, layer }] of arcs.entries()) {
    expect(layer).toBe('Cut');
    expect(dxfNumber(tags, 10)).toBeCloseTo(30, 9);
    expect(dxfNumber(tags, 20)).toBeCloseTo(3 + 8 * i, 9);
    expect(dxfNumber(tags, 11)).toBeCloseTo(3, 9);
    expect(dxfNumber(tags, 21)).toBeCloseTo(0, 9);
    expect(dxfNumber(tags, 40)).toBeCloseTo(2 / 3, 9);
    expect(dxfNumber(tags, 41)).toBeCloseTo(Math.PI, 9);
    expect(dxfNumber(tags, 42)).toBeCloseTo(1.5 * Math.PI, 9);
  }
});

it('uses the OCS basis and rejects off-plane entities individually', () => {
  const pattern = readDxf(fixture().toString());
  const drawing = dxfLinework(pattern, 'mm', ['Marks'], ['CIRCLE']);
  expect(drawing.entities[0]?.primitive).toEqual({ type: 'CIRCLE', centre: [45, 2], radius: 1 });
  expect(() => dxfLinework(pattern, 'mm', ['Reject'], ['CIRCLE'])).toThrow(
    /CIRCLE #5D.*Reject.*tilted/,
  );
  expect(() => dxfLinework(pattern, 'mm', ['Reject'], ['LINE'])).toThrow(
    /LINE #5E.*Reject.*zero Z/,
  );
});

it('retains native ellipses and approximates closed manufacturing material within 5 µm', () => {
  const pattern = readDxf(fixture().toString());
  const drawing = dxfLinework(pattern, 'mm', ['Cut'], ['ELLIPSE']);
  expect(drawing.entities).toHaveLength(3);
  expect(drawing.bounds?.min.x).toBeCloseTo(27, 9);
  expect(drawing.bounds?.min.y).toBeCloseTo(1, 9);
  expect(drawing.bounds?.max.x).toBeCloseTo(54, 9);
  expect(drawing.bounds?.max.y).toBeCloseTo(11, 9);
  const inch = readDxf(writeDxfLinework(drawing, 'in'));
  expect(inch.units).toBe('in');
  const restored = dxfLinework(inch, 'in', ['Cut'], ['ELLIPSE']);
  expect(restored.entities.map(({ primitive }) => primitive.type)).toEqual([
    'ELLIPSE',
    'ELLIPSE',
    'ELLIPSE',
  ]);
  expect(restored.bounds?.max.x).toBeCloseTo(54, 9);
  const index = pattern.entities.findIndex(({ source }) => source?.handle === '45');
  const ellipse = resolveDxf(pattern, 'mm', ['Cut'], {
    mode: 'nested',
    types: ['ELLIPSE'],
    indices: [index],
  });
  expect(ellipse.approximated).toBe(true);
  expect(ellipse.toleranceMm).toBe(0.005);
  expect(Math.abs(ellipse.areaMm2 - 8 * Math.PI)).toBeLessThan(0.1);
  expect(containsPoint(ellipse, { x: 50, y: 5 })).toBe(true);
  expect(containsPoint(ellipse, { x: 54.001, y: 5 })).toBe(false);
});
