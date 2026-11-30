import { readFileSync } from 'node:fs';
import {
  resolveExposures,
  resolveShapes,
  type Shape,
  tessellate,
  type Vertex,
} from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { parseGerber } from '@gerber-studio/gerber-parser';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

const rectangle = (x: number, y: number, width: number, height: number): Shape => ({
  kind: 'rectangle',
  centre: { x, y },
  width,
  height,
});
describe('M08 independently frozen partition references', () => {
  for (const n of [42, 43, 44])
    it(`F${n} retains mathematical bounds, area and topology`, () => {
      const stem = `tests/fixtures/m08/f0${n}`;
      const facts = JSON.parse(readFileSync(`${stem}.json`, 'utf8'));
      const result = interpretGerber(readFileSync(`${stem}.gbr`, 'utf8'));
      expect(result.diagnostics).toEqual([]);
      const g = result.geometry;
      if (!g?.boundsMm) throw new Error('Missing geometry');
      expect(g.areaMm2).toBeCloseTo(facts.area_mm2, 8);
      expect(g.components).toBe(facts.components);
      expect(g.holes).toBe(facts.holes);
      [g.boundsMm.min.x, g.boundsMm.min.y, g.boundsMm.max.x, g.boundsMm.max.y].forEach((v, i) => {
        expect(v).toBeCloseTo(facts.bounds_mm[i], 10);
      });
      expect(g.approximated).toBe(false);
      expect(Object.isFrozen(g.contours)).toBe(true);
    });
  it('keeps grid-near corner contacts in one group with separate closed outlines', () => {
    const geometry = resolveShapes([rectangle(0, 0, 2, 2), rectangle(2.0000001, 2.0000001, 2, 2)]);
    expect(geometry.areaMm2).toBe(8);
    expect(geometry.components).toBe(2);
    expect(geometry.contours).toHaveLength(2);
  });
  it('retains clear-before-dark and nested hole semantics across independent groups', () => {
    const g = resolveExposures([
      { shape: rectangle(0, 0, 100, 100), polarity: 'clear' },
      { shape: rectangle(0, 0, 10, 10), polarity: 'dark' },
      { shape: rectangle(0, 0, 2, 2), polarity: 'clear' },
      { shape: rectangle(200, 0, 2, 2), polarity: 'dark' },
    ]);
    expect(g.areaMm2).toBe(100);
    expect(g.holes).toBe(1);
    expect(g.components).toBe(2);
  });
});
describe('deterministic property/resource regression seeds', () => {
  it('rejects oversized straight input before iterating or allocating its path', () => {
    const vertices = new Array<Vertex>(200001);
    Object.defineProperty(vertices, 'entries', {
      value: () => {
        throw new Error('Input was traversed before the limit check');
      },
    });
    const contour = { kind: 'path' as const, vertices, depth: 0 };
    expect(() => tessellate(contour)).toThrow(/200000/);
    expect(() => resolveShapes([{ kind: 'compound', contours: [contour] }])).toThrow(/200000/);
  });
  it('passes the remaining aggregate budget into the next contour before traversal', () => {
    const first: Vertex[] = Array.from({ length: 100001 }, (_, x) => [x / 10000, 0, 0]);
    first.push([10, 1, 0], [0, 1, 0]);
    const second = new Array<Vertex>(100000);
    Object.defineProperty(second, 'entries', {
      value: () => {
        throw new Error('Second contour was traversed before the aggregate check');
      },
    });
    expect(() => resolveShapes([{ kind: 'region', contours: [first, second] }])).toThrow(
      'Input contour has 100000 vertices and exceeds the available budget of 99997.',
    );
  });
  it('translation and ordered rectangle subtraction match independent intersection formulas', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -1000, max: 1000 }),
        fc.integer({ min: -1000, max: 1000 }),
        fc.integer({ min: -15, max: 15 }),
        fc.integer({ min: -15, max: 15 }),
        (tx, ty, x, y) => {
          const shapes = [
            { shape: rectangle(tx, ty, 20, 10), polarity: 'dark' as const },
            { shape: rectangle(tx + x, ty + y, 4, 4), polarity: 'clear' as const },
            { shape: rectangle(tx + 100, ty, 2, 2), polarity: 'dark' as const },
          ];
          const intersection =
            Math.max(0, Math.min(10, x + 2) - Math.max(-10, x - 2)) *
            Math.max(0, Math.min(5, y + 2) - Math.max(-5, y - 2));
          expect(resolveExposures(shapes).areaMm2).toBeCloseTo(204 - intersection, 8);
        },
      ),
      { seed: 20261012, numRuns: 300 },
    );
  });
  it('arbitrary parser text produces bounded source spans and deterministic diagnostics', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 2000 }), (source) => {
        const a = parseGerber(source),
          b = parseGerber(source);
        expect(a).toEqual(b);
        for (const c of a.commands) {
          expect(c.span.startOffset).toBeGreaterThanOrEqual(0);
          expect(c.span.endOffset).toBeLessThanOrEqual(source.length);
        }
      }),
      { seed: 20261013, numRuns: 1000 },
    );
  });
  it('bounds aggregate tessellation before retaining complex interaction groups', () => {
    const contours = Array.from({ length: 1000 }, (_, i) => ({
      kind: 'path' as const,
      depth: 0,
      vertices: [
        [i * 2, 0, 0],
        [i * 2 + 1, 0, 0],
        [i * 2 + 1, 1, 0],
        [i * 2, 1, 0],
      ] as const,
    }));
    const shape: Shape = { kind: 'compound', contours };
    expect(() => resolveShapes(Array.from({ length: 51 }, () => shape))).toThrow(
      /Input artwork has at least \d+ tessellated vertices and exceeds the limit of 200000/,
    );
  });
  it('separated repeated curved source retains approved area and topology', () => {
    const source = readFileSync('tests/fixtures/m03/f008.gbr', 'utf8');
    const facts = JSON.parse(readFileSync('tests/fixtures/m03/f008.json', 'utf8'));
    const repeated = source
      .replace(/(%ADD[^%]+%)/, '$1%SRX2Y1I100J0*%')
      .replace('M02*', '%SR*%M02*');
    const g = interpretGerber(repeated).geometry;
    if (!g) throw new Error('Repeated arc rejected');
    expect(g.areaMm2).toBeCloseTo(facts.area_mm2 * 2, 8);
    expect(g.components).toBe(facts.components * 2);
    expect(g.holes).toBe(facts.holes * 2);
  });
  it('exposure, command, macro/repeat and source limits explicitly fail', () => {
    expect(() => resolveShapes(Array.from({ length: 10001 }, () => rectangle(0, 0, 1, 1)))).toThrow(
      /10000/,
    );
    for (const source of [
      'x'.repeat(1_000_001),
      '%FSLAX36Y36*%%MOMM*%%SRX10001Y1I1J0*%%SR*%M02*',
    ]) {
      const result = interpretGerber(source);
      expect(result.geometry).toBeNull();
      expect(result.diagnostics.some((d) => d.severity === 'error')).toBe(true);
    }
  });
});
