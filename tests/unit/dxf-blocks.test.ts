import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readDxf, resolveDxf } from '../../apps/web/artwork/dxf';
import { dxfNumber } from '../../apps/web/artwork/dxf/expand';
import manifest from '../fixtures/dxf-simplification/manifest.json';

// Inputs and numerical truth were authored with unrelated ezdxf before the production expansion.
describe('bounded DXF block expansion', () => {
  it('retains approved source hashes and base-point transforms in mm/in', () => {
    for (const source of manifest.sources) {
      const bytes = readFileSync(source.source);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(source.sha256);
      const pattern = readDxf(bytes.toString());
      if (!source.source.includes('nested-')) continue;
      expect(pattern.entities.map((e) => e.type)).toEqual(['CIRCLE', 'LWPOLYLINE']);
      const circle = pattern.entities[0];
      expect(dxfNumber(circle?.tags ?? [], 10)).toBeCloseTo(10);
      expect(dxfNumber(circle?.tags ?? [], 20)).toBeCloseTo(22);
      const geometry = resolveDxf(
        { ...pattern, entities: pattern.entities.slice(0, 1) },
        pattern.units ?? 'mm',
        pattern.layers,
      );
      expect(geometry.areaMm2).toBeCloseTo(Math.PI * (pattern.units === 'in' ? 25.4 : 1) ** 2, 8);
    }
  });
  const document = (blockBody: string, insert: string) =>
    `0\nSECTION\n2\nBLOCKS\n0\nBLOCK\n2\nA\n10\n0\n20\n0\n${blockBody}0\nENDBLK\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${insert}0\nENDSEC\n0\nEOF\n`;
  const circle = '0\nCIRCLE\n8\n0\n10\n1\n20\n0\n40\n0.5\n';
  const insert = '0\nINSERT\n2\nA\n8\nPads\n10\n10\n20\n20\n';
  it('reflects circles, inherits layer 0 and rotates unscaled array spacing', () => {
    const pattern = readDxf(
      document(circle, `${insert}41\n-2\n42\n2\n50\n90\n70\n2\n71\n3\n44\n5\n45\n7\n`),
    );
    expect(pattern.layers).toEqual(['Pads']);
    expect(pattern.entities).toHaveLength(6);
    const centres = pattern.entities.map((e) => [dxfNumber(e.tags, 10), dxfNumber(e.tags, 20)]);
    for (const [i, p] of [
      [10, 18],
      [10, 23],
      [3, 18],
      [3, 23],
      [-4, 18],
      [-4, 23],
    ].entries()) {
      expect(centres[i]?.[0]).toBeCloseTo(p[0] ?? 0);
      expect(centres[i]?.[1]).toBeCloseTo(p[1] ?? 0);
    }
  });
  it('fails cycles, missing definitions, hidden inserts and expansion overflow', () => {
    expect(() => readDxf(document(insert, insert))).toThrow('cycle');
    expect(() => readDxf(document(circle, insert.replace('2\nA', '2\nMISSING')))).toThrow(
      'Missing',
    );
    expect(() => readDxf(document(circle, `${insert}70\n10000\n71\n2\n`))).toThrow('limit');
    expect(() => readDxf(document(circle, `${insert}60\n1\n`))).toThrow('Hidden');
  });
  it('checks the board plane after applying block base and insertion elevations', () => {
    const raised = `${insert}30\n1\n`;
    const rejected = readDxf(document(circle, raised));
    expect(rejected.entities[0]?.issue).toContain('zero Z');
    const cancelled = readDxf(document(`${circle}30\n-1\n`, raised));
    expect(cancelled.entities[0]?.issue).toBeUndefined();
    expect(resolveDxf(cancelled, 'mm', ['Pads']).areaMm2).toBeCloseTo(Math.PI / 4, 10);
  });
  it('reverses analytic ARC orientation and signed bulges under reflection', () => {
    const arc = '0\nARC\n10\n0\n20\n0\n40\n1\n50\n0\n51\n90\n';
    const poly = '0\nLWPOLYLINE\n90\n2\n70\n0\n10\n1\n20\n0\n42\n1\n10\n-1\n20\n0\n';
    const p = readDxf(document(arc + poly, `${insert}41\n-1\n42\n1\n50\n90\n`));
    const curve = p.entities[0],
      path = p.entities[1];
    expect(dxfNumber(curve?.tags ?? [], 50)).toBeCloseTo(180, 10);
    expect(dxfNumber(curve?.tags ?? [], 51)).toBeCloseTo(270, 10);
    expect(dxfNumber(path?.tags ?? [], 42)).toBe(-1);
  });
});
