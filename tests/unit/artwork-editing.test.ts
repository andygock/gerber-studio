import { readFileSync } from 'node:fs';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { containsPoint, selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';
import { artworkSubset } from '../../apps/web/artwork/geometry.js';

function fixture(path: string) {
  const geometry = interpretGerber(readFileSync(path, 'utf8')).geometry;
  if (!geometry) throw new Error('Fixture failed.');
  return geometry;
}

describe('resolved artwork editing against approved mathematical references', () => {
  it('copies F004 with its exact hole and cuts to an empty layer', () => {
    const source = fixture('tests/fixtures/gerber/f004-clear-hole.gbr');
    const ids = selectionItems(source).map((item) => item.id);
    const copy = artworkSubset(source, [...ids, ...ids]);
    expect(copy.areaMm2).toBe(48);
    expect(copy.holes).toBe(1);
    expect(copy.contours).toEqual(source.contours);
    expect(copy.boundsMm).toEqual(source.boundsMm);
    expect(containsPoint(copy, { x: 5, y: 5 })).toBe(false);
    expect(Object.isFrozen(copy.contours)).toBe(true);
    expect(copy.sourceOperations).toBeUndefined();
    const empty = artworkSubset(source, []);
    expect(empty.areaMm2).toBe(0);
    expect(empty.boundsMm).toBeNull();
    expect(empty.contours).toEqual([]);
    expect(source.areaMm2).toBe(48);
    expect(exportSvg(copy)).toContain('svg');
    expect(exportDxf(copy)).toContain('LWPOLYLINE');
  });
  it('preserves F014 island material when its removed ancestors no longer exist', () => {
    const source = fixture('tests/fixtures/m03/f014.gbr');
    const items = selectionItems(source);
    const outer = items.find((item) => item.geometry.holes === 1);
    const island = items.find((item) => item.geometry.holes === 0);
    if (!outer || !island) throw new Error('Missing fixture items.');
    const ring = artworkSubset(source, [outer.id]);
    const centre = artworkSubset(source, [island.id]);
    expect(ring.areaMm2).toBe(64);
    expect(ring.holes).toBe(1);
    expect(centre.areaMm2).toBe(4);
    expect(centre.contourParents).toEqual([null]);
    expect(centre.contours[0]?.depth).toBe(0);
    expect(centre.boundsMm).toEqual(island.bounds);
    expect(ring.areaMm2 + centre.areaMm2).toBe(68);
    expect(
      artworkSubset(
        source,
        items.map((item) => item.id),
      ).contours,
    ).toEqual(source.contours);
  });
  it('rejects stale IDs and missing ownership without mutating the source', () => {
    const source = fixture('tests/fixtures/m03/f014.gbr');
    expect(() => artworkSubset(source, ['item-999'])).toThrow('no longer available');
    const { contourParents: _parents, ...legacy } = source;
    expect(() => artworkSubset(legacy, [])).toThrow('ownership');
    expect(source.areaMm2).toBe(68);
  });
});
