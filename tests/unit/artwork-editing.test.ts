import { readFileSync } from 'node:fs';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import { containsPoint, selectionItems } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { describe, expect, it } from 'vitest';
import { artworkSubset, pasteArtwork } from '../../apps/web/artwork/geometry.js';
import {
  emptyArtworkHistory,
  recordArtworkEdit,
  replayArtworkEdit,
} from '../../apps/web/artwork/history.js';
import {
  copySelectedLayers,
  newArtworkLayer,
  transferToNewLayer,
} from '../../apps/web/artwork/layers.js';
import { copyArtwork, moveArtwork } from '../../apps/web/artwork/move';

function fixture(path: string) {
  const geometry = interpretGerber(readFileSync(path, 'utf8')).geometry;
  if (!geometry) throw new Error('Fixture failed.');
  return geometry;
}

it('assigns unused layer colours through full board capacity, including hidden custom colours', () => {
  const layers = [{ ...newArtworkLayer('hidden', 'Hidden'), colour: '#8EE1BF', visible: false }];
  for (let index = 1; index < 32; index++)
    layers.push(newArtworkLayer(`layer-${index}`, `Layer ${index}`, undefined, layers));
  expect(new Set(layers.map(({ colour }) => colour.toLowerCase())).size).toBe(layers.length);
  expect(layers.every(({ colour }) => /^#[0-9a-f]{6}$/i.test(colour))).toBe(true);
});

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
      [{ layerId: layer.id, geometry: source, ids: [ring.id, ring.id] }],
      'copied',
      false,
    );
    expect(copied[0]).toBe(layer);
    expect(copied[1]?.colour).not.toBe(layer.colour);
    expect(copied[1]?.geometry?.areaMm2).toBe(64);
    const moved = transferToNewLayer(
      [layer],
      [{ layerId: layer.id, geometry: source, ids: [ring.id] }],
      'moved',
      true,
    );
    expect(moved[0]?.geometry?.areaMm2).toBe(4);
    expect(moved[0]?.geometry?.contourParents).toEqual([null]);
    expect(moved[1]?.geometry?.areaMm2).toBe(64);
    expect(moved[1]?.colour).not.toBe(layer.colour);
    expect(moved[1]?.geometry?.holes).toBe(1);
    expect(moved[1]?.geometry?.boundsMm).toEqual(ring.bounds);
    expect(moved[1]?.source).toBe('');
    expect(source.areaMm2).toBe(68);
    expect(() =>
      transferToNewLayer(
        [layer],
        [{ layerId: layer.id, geometry: source, ids: [ring.id] }],
        'full',
        true,
        1,
      ),
    ).toThrow('layer limit');
    expect(() =>
      transferToNewLayer(
        [layer],
        [{ layerId: layer.id, geometry: { ...source }, ids: [ring.id] }],
        'stale',
        true,
      ),
    ).toThrow('no longer');
    expect(layer.geometry).toBe(source);
  });
});

describe('artwork undo and redo transactions', () => {
  it('restores non-adjacent removed layers, selection and preceding import history', () => {
    const layers = ['a', 'b', 'c', 'd'].map((id) => newArtworkLayer(id, id));
    const imported = recordArtworkEdit(
      emptyArtworkHistory,
      'Import layers',
      layers.slice(0, 1),
      layers,
      'a',
      'd',
    );
    const remaining = layers.filter((layer) => !['b', 'd'].includes(layer.id));
    const removed = recordArtworkEdit(
      imported,
      'Remove layers',
      layers,
      remaining,
      'd',
      'c',
      ['b', 'd'],
      ['c'],
    );
    const restored = replayArtworkEdit(removed, remaining, 'undo');
    if (!restored) throw new Error('Missing restored layers.');
    expect(restored.layers).toEqual(layers);
    expect(restored.selection).toEqual(['b', 'd']);
    expect(restored.active).toBe('d');
    expect(replayArtworkEdit(restored.history, restored.layers, 'redo')?.layers).toEqual(remaining);
    expect(replayArtworkEdit(restored.history, restored.layers, 'undo')?.layers).toEqual(
      layers.slice(0, 1),
    );
  });

  it('restores immutable geometry without reverting later presentation changes', () => {
    const original = fixture('tests/fixtures/gerber/f004-clear-hole.gbr');
    const layer = newArtworkLayer('source', 'Original', original);
    const cut = { ...layer, geometry: artworkSubset(original, []), boundsMm: null };
    const history = recordArtworkEdit(
      emptyArtworkHistory,
      'Cut artwork',
      [layer],
      [cut],
      layer.id,
      layer.id,
    );
    const undo = replayArtworkEdit(
      history,
      [{ ...cut, displayName: 'Renamed', colour: '#ff0000' }],
      'undo',
    );
    if (!undo) throw new Error('Missing undo.');
    expect(undo.layers[0]?.geometry).toBe(original);
    expect(undo.layers[0]?.displayName).toBe('Renamed');
    expect(undo.layers[0]?.colour).toBe('#ff0000');
    expect(replayArtworkEdit(undo.history, undo.layers, 'redo')?.layers[0]?.geometry).toBe(
      cut.geometry,
    );
    expect(() => replayArtworkEdit(history, [layer], 'undo')).toThrow('history no longer matches');
  });
  it('undoes a move in one step and recreates the same destination on redo', () => {
    const original = fixture('tests/fixtures/m03/f014.gbr');
    const layer = newArtworkLayer('source', 'Original', original);
    const ring = selectionItems(original).find((item) => item.geometry.holes === 1);
    if (!ring) throw new Error('Missing ring.');
    const moved = transferToNewLayer(
      [layer],
      [{ layerId: layer.id, geometry: original, ids: [ring.id] }],
      'destination',
      true,
    );
    const history = recordArtworkEdit(
      emptyArtworkHistory,
      'Move to new layer',
      [layer],
      moved,
      layer.id,
      'destination',
    );
    const undo = replayArtworkEdit(
      history,
      moved.map((item) =>
        item.id === 'destination' ? { ...item, displayName: 'Renamed destination' } : item,
      ),
      'undo',
    );
    if (!undo) throw new Error('Missing undo.');
    expect(undo.layers).toHaveLength(1);
    expect(undo.layers[0]?.geometry).toBe(original);
    expect(undo.active).toBe(layer.id);
    const redo = replayArtworkEdit(undo.history, undo.layers, 'redo');
    expect(redo?.layers[0]?.geometry?.areaMm2).toBe(4);
    expect(redo?.layers[1]?.geometry?.areaMm2).toBe(64);
    expect(redo?.layers[1]?.id).toBe('destination');
    expect(redo?.layers[1]?.displayName).toBe('Renamed destination');
    expect(redo?.active).toBe('destination');
  });
  it('caps history and clears redo when a new geometry edit replaces its branch', () => {
    const layer = newArtworkLayer('source', 'Original');
    let layers = [layer],
      history = emptyArtworkHistory;
    for (let n = 0; n < 105; n++) {
      const next = [
        { ...layer, geometry: { ...(layer.geometry as NonNullable<typeof layer.geometry>) } },
      ];
      history = recordArtworkEdit(history, 'Paste artwork', layers, next, layer.id, layer.id);
      layers = next;
    }
    expect(history.past).toHaveLength(100);
    const undo = replayArtworkEdit(history, layers, 'undo');
    if (!undo) throw new Error('Missing undo.');
    expect(undo.history.future).toHaveLength(1);
    const branch = recordArtworkEdit(
      undo.history,
      'New paste',
      undo.layers,
      layers,
      layer.id,
      layer.id,
    );
    expect(branch.future).toEqual([]);
  });
});

// Independent reference maths: F004 is a 64 mm² frame minus a 16 mm² hole.
// F002 contributes 8 mm² wholly inside that hole, so their union is 56 mm².
describe('whole-layer copying and material union', () => {
  it('duplicates separately and merges copies without changing originals', () => {
    const ring = fixture('tests/fixtures/gerber/f004-clear-hole.gbr');
    const rectangle = fixture('tests/fixtures/gerber/f002-rect-flash.gbr');
    const layers = [
      newArtworkLayer('a', 'Ring', ring),
      newArtworkLayer('b', 'Rectangle', rectangle),
    ];
    let counter = 0;
    const id = () => `copy-${++counter}`;
    const copies = copySelectedLayers(layers, ['a', 'b'], false, id);
    expect(copies).toHaveLength(4);
    expect(copies[2]?.geometry).toBe(ring);
    expect(copies[3]?.geometry).toBe(rectangle);
    expect(copies[2]?.source).toBe('');
    expect(new Set(copies.map(({ colour }) => colour)).size).toBe(3);
    const merged = copySelectedLayers(layers, ['a', 'b'], true, id);
    expect(merged).toHaveLength(3);
    expect(merged.slice(0, 2)).toEqual(layers);
    expect(merged[2]?.colour).not.toBe(layers[0]?.colour);
    expect(merged[2]?.geometry?.areaMm2).toBe(56);
    expect(merged[2]?.geometry?.boundsMm).toEqual(ring.boundsMm);
    expect(containsPoint(merged[2]?.geometry as typeof ring, { x: 5, y: 5 })).toBe(true);
    const overlap = copySelectedLayers(
      [newArtworkLayer('a', 'Ring', ring), newArtworkLayer('c', 'Same ring', ring)],
      ['a', 'c'],
      true,
      id,
    );
    expect(overlap[2]?.geometry?.areaMm2).toBe(48);
    expect(overlap[2]?.geometry?.holes).toBe(1);
    expect(() => copySelectedLayers(layers, ['a', 'missing'], true, id)).toThrow('available');
    expect(() => copySelectedLayers(layers, ['a', 'b'], false, id, 3)).toThrow('limit');
    expect(() =>
      copySelectedLayers(
        [{ ...newArtworkLayer('a', 'Ring', ring), state: 'error' }],
        ['a'],
        false,
        id,
      ),
    ).toThrow('ready');
  });
});

it('copies per-layer preview style while merged layers use the filled default', () => {
  const source = {
    ...newArtworkLayer('source', 'Source', fixture('tests/fixtures/gerber/f004-clear-hole.gbr')),
    viewMode: 'outlines' as const,
  };
  const copied = copySelectedLayers([source], ['source'], false, () => 'copy');
  expect(copied.at(-1)?.viewMode).toBe('outlines');
  const merged = copySelectedLayers([source], ['source'], true, () => 'merged');
  expect(merged.at(-1)?.viewMode).toBe('filled');
});

it('reference translations preserve approved F004 area, holes and immutable originals', () => {
  const source = fixture('tests/fixtures/gerber/f004-clear-hole.gbr');
  const ids = selectionItems(source).map((item) => item.id);
  const moved = moveArtwork(source, ids, { x: 10, y: -2 });
  expect(moved.boundsMm).toEqual({ min: { x: 11, y: -1 }, max: { x: 19, y: 7 } });
  expect(moved.areaMm2).toBe(48);
  expect(moved.holes).toBe(1);
  const copied = copyArtwork(source, ids, { x: 20, y: 0 });
  expect(copied.areaMm2).toBe(96);
  expect(copied.holes).toBe(2);
  expect(source.boundsMm).toEqual({ min: { x: 1, y: 1 }, max: { x: 9, y: 9 } });
  expect(() => copyArtwork(source, ['missing'], { x: 20, y: 0 })).toThrow();
});
