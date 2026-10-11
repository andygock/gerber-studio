import { readFileSync } from 'node:fs';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { expect, it } from 'vitest';
import { importFiles, withLayers } from '../../apps/web/import/board.js';
import {
  apertureDescription,
  inspectionHits,
  inspectionLayers,
  relatedSources,
  relatedValue,
  sourcesInBounds,
  sourceText,
} from '../../apps/web/viewer/inspection.js';
import { centreHit, snapPoint } from '../../apps/web/viewer/measurements.js';

it('finds actual source attributes and limits D-code lookup to its own file', async () => {
  const source = readFileSync('tests/fixtures/m06/f037.gbr', 'utf8');
  let id = 0;
  const board = withLayers(
    await importFiles(
      [1, 2].map((n) => ({
        name: `layer-${n}.gbr`,
        size: source.length,
        text: async () => source,
      })),
      () => `layer-${id++}`,
    ),
  );
  const layers = inspectionLayers(board),
    pick = layers[0]?.sources[0];
  if (!pick?.metadata) throw new Error('Missing attributed source');
  expect(relatedValue(pick, 'net')).toBe('N1');
  expect(relatedValue(pick, 'component')).toBe('U1');
  expect(relatedSources(pick, layers, 'dcode')).toHaveLength(3);
  expect(relatedSources(pick, layers, 'net')).toHaveLength(2);
  expect(relatedSources(pick, layers, 'component')).toHaveLength(6);
  expect(apertureDescription(pick.metadata)).toContain('diameter 2.000000 mm');
});

it('snaps mixed-unit layers in world millimetres and permits an explicit lower-layer centre', async () => {
  const layers = inspectionLayers(
    await seed(['f005-layer-mm-rectangle.gbr', 'f006-layer-inch-circle.gbr']),
  );
  const snap = snapPoint(layers, { x: 25.41, y: 12.71 }, 0.05);
  expect(snap.point.x).toBeCloseTo(25.4, 10);
  expect(snap.point.y).toBeCloseTo(12.7, 10);
  expect(snap.pick?.layer.id).toBe('layer-1');
  expect(
    centreHit(
      layers.filter(({ layer }) => layer.id === 'layer-0'),
      { x: 25.4, y: 12.7 },
      0.05,
    )?.pick?.layer.id,
  ).toBe('layer-0');
  expect(snapPoint(layers, { x: 100, y: 100 }, 0.05).label).toBe('Free point');
});

async function seed(names: string[]) {
  let id = 0;
  return withLayers(
    await importFiles(
      names.map((name) => {
        const source = readFileSync(`tests/fixtures/gerber/${name}`, 'utf8');
        return { name, size: source.length, text: async () => source };
      }),
      () => `layer-${id++}`,
    ),
  );
}
it('inspects approved physical circle and source definition with exact source text', async () => {
  const layers = inspectionLayers(await seed(['f001-circle-flash.gbr']));
  const hits = inspectionHits(layers, { x: 5, y: 4 });
  expect(hits).toHaveLength(2);
  expect(hits[0]?.item?.centre).toEqual({ x: 5, y: 4 });
  expect(hits[0]?.geometry.areaMm2).toBeCloseTo(Math.PI, 10);
  expect(hits[1]?.metadata?.aperture).toBe(10);
  const sourcePick = hits[1];
  if (!sourcePick) throw new Error('Missing source');
  expect(sourceText(sourcePick)).toContain('D03');
});
it('offers top-layer-first artwork/source candidates in shared mixed-unit coordinates', async () => {
  const board = await seed(['f005-layer-mm-rectangle.gbr', 'f006-layer-inch-circle.gbr']);
  const hits = inspectionHits(inspectionLayers(board), { x: 25.4, y: 12.7 });
  expect(hits.map((hit) => hit.layer.id)).toEqual(['layer-1', 'layer-1', 'layer-0', 'layer-0']);
  expect(hits[0]?.item?.centre.x).toBeCloseTo(25.4, 10);
  expect(
    inspectionHits(
      inspectionLayers({ ...board, layers: board.layers.map((l) => ({ ...l, visible: false })) }),
      { x: 25.4, y: 12.7 },
    ),
  ).toEqual([]);
});
it('keeps cleared artwork empty while exposing the original operands', async () => {
  const layers = inspectionLayers(await seed(['f004-clear-hole.gbr']));
  const hits = inspectionHits(layers, { x: 5, y: 5 });
  expect(hits.every((hit) => hit.item === null)).toBe(true);
  expect(hits.some((hit) => hit.metadata?.polarity === 'clear')).toBe(true);
  const artwork = layers[0]?.artwork[0];
  expect(artwork?.geometry.areaMm2).toBe(48);
  if (!artwork) throw new Error('Missing artwork');
  expect(sourcesInBounds(artwork, layers)).toHaveLength(2);
});
it('retains all macro operands without inventing one D-code for merged material', async () => {
  const source = '%FSLAX36Y36*%%MOMM*%%ADD10C,2*%%ADD11R,2X1*%D10*X0Y0D03*D11*X1000000Y0D03*M02*';
  const interpreted = interpretGerber(source);
  const board = withLayers(
    await importFiles(
      [{ name: 'merged.gbr', size: source.length, text: async () => source }],
      () => 'merged',
      0,
      { process: async () => interpreted },
    ),
  );
  const layers = inspectionLayers(board);
  expect(layers[0]?.artwork).toHaveLength(1);
  expect(layers[0]?.artwork[0]?.metadata).toBeNull();
  const artwork = layers[0]?.artwork[0];
  if (!artwork) throw new Error('Missing artwork');
  expect(sourcesInBounds(artwork, layers).map((pick) => pick.metadata?.aperture)).toEqual([10, 11]);
});
