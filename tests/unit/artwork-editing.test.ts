import { readFileSync } from 'node:fs';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { containsPoint, selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';
import { artworkSubset, pasteArtwork } from '../../apps/web/artwork/geometry.js';
import { newArtworkLayer, transferToNewLayer } from '../../apps/web/artwork/layers.js';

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
  it('pastes exact F014 into an empty layer and unions it idempotently with itself', () => {
    const source = fixture('tests/fixtures/m03/f014.gbr');
    const copied = artworkSubset(
      source,
      selectionItems(source).map((item) => item.id),
    );
    const layer = newArtworkLayer('new', 'Layer 1');
    if (!layer.geometry) throw new Error('Missing new layer geometry.');
    const first = pasteArtwork(layer.geometry, copied);
    expect(first).toBe(copied);
    const second = pasteArtwork(
      first,
      artworkSubset(
        source,
        selectionItems(source).map((item) => item.id),
      ),
    );
    expect(second.areaMm2).toBe(68);
    expect(second.boundsMm).toEqual(source.boundsMm);
    expect(second.components).toBe(2);
    expect(second.holes).toBe(1);
    expect(second.sourceOperations).toBeUndefined();
    expect(layer.geometry.boundsMm).toBeNull();
    expect(layer.source).toBe('');
    expect(() => pasteArtwork(first, layer.geometry as typeof first)).toThrow('clipboard is empty');
  });
  it('retains the independently specified F019 0.001 mm gap across cut and paste', () => {
    const source = fixture('tests/fixtures/m03/f019.gbr');
    const items = selectionItems(source);
    const a = items[0],
      b = items[1];
    if (!a || !b) throw new Error('Missing gap items.');
    const left = artworkSubset(source, [a.id]);
    const right = artworkSubset(source, [b.id]);
    expect(left.areaMm2).toBe(4);
    expect(right.areaMm2).toBeCloseTo(4, 12);
    const restored = pasteArtwork(left, right);
    expect(restored.areaMm2).toBeCloseTo(8, 12);
    expect(restored.components).toBe(2);
    expect(restored.boundsMm).toEqual(source.boundsMm);
    expect(selectionItems(restored).map((item) => item.bounds)).toEqual(
      items.map((item) => item.bounds),
    );
  });
  it('copies or atomically moves the F014 ring while conserving the original island', () => {
    const source = fixture('tests/fixtures/m03/f014.gbr');
    const layer = newArtworkLayer('source', 'Original', source);
    const ring = selectionItems(source).find((item) => item.geometry.holes === 1);
    if (!ring) throw new Error('Missing ring.');
    const copied = transferToNewLayer(
      [layer],
      layer.id,
      source,
      [ring.id, ring.id],
      'copied',
      false,
    );
    expect(copied[0]).toBe(layer);
    expect(copied[1]?.geometry?.areaMm2).toBe(64);
    const moved = transferToNewLayer([layer], layer.id, source, [ring.id], 'moved', true);
    expect(moved[0]?.geometry?.areaMm2).toBe(4);
    expect(moved[0]?.geometry?.contourParents).toEqual([null]);
    expect(moved[1]?.geometry?.areaMm2).toBe(64);
    expect(moved[1]?.geometry?.holes).toBe(1);
    expect(moved[1]?.geometry?.boundsMm).toEqual(ring.bounds);
    expect(moved[1]?.source).toBe('');
    expect(source.areaMm2).toBe(68);
    expect(() => transferToNewLayer([layer], layer.id, source, [ring.id], 'full', true, 1)).toThrow(
      'layer limit',
    );
    expect(() =>
      transferToNewLayer([layer], layer.id, { ...source }, [ring.id], 'stale', true),
    ).toThrow('no longer');
    expect(layer.geometry).toBe(source);
  });
});
