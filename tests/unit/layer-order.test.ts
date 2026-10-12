import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { importFiles, withLayers } from '../../apps/web/import/board';
import { reorderLayer } from '../../apps/web/layers/order';

it('moves layers before/after visual targets while preserving approved physical geometry and identities', async () => {
  const paths = [
    'f005-layer-mm-rectangle.gbr',
    'f006-layer-inch-circle.gbr',
    'f001-circle-flash.gbr',
  ];
  const layers = await importFiles(
    paths.map((name) => {
      const source = readFileSync(`tests/fixtures/gerber/${name}`, 'utf8');
      return { name, size: source.length, text: async () => source };
    }),
    (() => {
      let index = 0;
      return () => String(++index);
    })(),
  );
  // Paint order 1,2,3 is displayed as 3,2,1; insert 1 above 3.
  const before = withLayers(layers);
  const reordered = reorderLayer(layers, '1', { id: '3', edge: 'before' });
  expect(reordered.map((layer) => layer.id)).toEqual(['2', '3', '1']);
  expect(withLayers(reordered).boundsMm).toEqual(before.boundsMm);
  for (const layer of reordered) expect(layer).toBe(layers.find((item) => item.id === layer.id));
  expect(reorderLayer(reordered, '1', { id: '2', edge: 'after' }).map((layer) => layer.id)).toEqual(
    ['1', '2', '3'],
  );
  expect(layers.map((layer) => layer.id)).toEqual(['1', '2', '3']);
  expect(reorderLayer(layers, '1', { id: '2', edge: 'after' })).toBe(layers);
  expect(reorderLayer(layers, '2', { id: '2', edge: 'before' })).toBe(layers);
  expect(reorderLayer(layers, 'missing', { id: '2', edge: 'before' })).toBe(layers);
  expect(reorderLayer(layers, '2', { id: 'missing', edge: 'after' })).toBe(layers);
});
