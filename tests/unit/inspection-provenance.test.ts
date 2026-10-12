import { readFileSync } from 'node:fs';
import { shapeContours } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';

const header = '%FSLAX36Y36*%%MOMM*%%ADD10C,2*%D10*';
describe('explicit inspection provenance', () => {
  it('retains original D-code, definition and source span on approved F001', () => {
    const source = readFileSync('tests/fixtures/gerber/f001-circle-flash.gbr', 'utf8');
    const geometry = interpretGerber(source).geometry;
    const record = geometry?.sourceOperations?.[0];
    expect(record?.shape).toEqual({ kind: 'circle', centre: { x: 5, y: 4 }, radius: 1 });
    expect(record?.metadata.aperture).toBe(10);
    expect(record?.metadata.definition?.template).toBe('C');
    expect(record?.metadata.definition?.modifiers).toEqual(['2.000']);
    expect(
      source.slice(record?.metadata.span.startOffset, record?.metadata.span.endOffset),
    ).toContain('D03');
  });
  it('maps every repeat copy to its own physical shape and original command', () => {
    const geometry = interpretGerber(
      `${header}%SRX2Y2I5J6*%X1000000Y2000000D03*%SR*%M02*`,
    ).geometry;
    expect(geometry?.sourceOperations?.map((record) => shapeContours(record.shape)[0])).toEqual([
      { kind: 'circle', centre: { x: 1, y: 2 }, radius: 1, depth: 0 },
      { kind: 'circle', centre: { x: 1, y: 8 }, radius: 1, depth: 0 },
      { kind: 'circle', centre: { x: 6, y: 2 }, radius: 1, depth: 0 },
      { kind: 'circle', centre: { x: 6, y: 8 }, radius: 1, depth: 0 },
    ]);
    expect(
      new Set(geometry?.sourceOperations?.map((record) => record.metadata.span.startOffset)).size,
    ).toBe(1);
  });
  it('retains reassigned definitions as immutable snapshots', () => {
    const geometry = interpretGerber(`${header}X0Y0D03*%ADD10R,3X2*%X5000000Y0D03*M02*`).geometry;
    expect(
      geometry?.sourceOperations?.map((record) => record.metadata.definition?.template),
    ).toEqual(['C', 'R']);
    expect(Object.isFrozen(geometry?.sourceOperations?.[0]?.metadata.definition?.modifiers)).toBe(
      true,
    );
  });
  it('keeps clear operations and image transforms aligned without changing resolved truth', () => {
    const geometry = interpretGerber(
      `${header}%OFA3B4*%%IR90*%X0Y0D03*%LPC*%%ADD11C,1*%D11*X0Y0D03*M02*`,
    ).geometry;
    expect(geometry?.holes).toBe(1);
    expect(geometry?.areaMm2).toBeCloseTo((3 * Math.PI) / 4, 10);
    expect(geometry?.sourceOperations?.map((record) => record.metadata.polarity)).toEqual([
      'dark',
      'clear',
    ]);
    for (const record of geometry?.sourceOperations ?? []) {
      const contour = shapeContours(record.shape)[0];
      expect(contour?.kind).toBe('circle');
      if (contour?.kind === 'circle') {
        expect(contour.centre.x).toBeCloseTo(-4, 10);
        expect(contour.centre.y).toBeCloseTo(3, 10);
      }
    }
  });
  it('preserves macro/block/transform provenance for every approved advanced fixture', () => {
    for (let id = 20; id <= 41; id++) {
      const geometry = interpretGerber(
        readFileSync(`tests/fixtures/m06/f0${id}.gbr`, 'utf8'),
      ).geometry;
      expect(geometry, `F0${id}`).not.toBeNull();
      expect(geometry?.sourceOperations?.length).toBe(geometry?.shapes.length);
      expect(
        geometry?.sourceOperations?.every((record) => record.metadata.span && record.shape),
      ).toBe(true);
    }
  });
  it('labels negative-image provenance as original operands rather than synthetic background', () => {
    const geometry = interpretGerber(`${header}%IPNEG*%X0Y0D03*M02*`, {
      negativeImageBoundsMm: { min: { x: -5, y: -5 }, max: { x: 5, y: 5 } },
    }).geometry;
    expect(geometry?.negativeImage).toBe(true);
    expect(geometry?.sourceOperations).toHaveLength(1);
    expect(geometry?.areaMm2).toBeCloseTo(100 - Math.PI, 10);
  });
});
