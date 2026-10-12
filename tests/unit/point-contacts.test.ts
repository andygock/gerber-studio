import { readFileSync } from 'node:fs';
import { exportDxf } from '@gerber-studio/exporter-dxf';
import { exportSvg } from '@gerber-studio/exporter-svg';
import {
  containsPoint,
  itemContains,
  resolveExposures,
  resolveShapes,
  type Shape,
  selectionItems,
} from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { drawGeometry } from '@gerber-studio/renderer';
import { describe, expect, it, vi } from 'vitest';
import { importFiles, withLayers } from '../../apps/web/import/board.js';

const source = (n: number) => readFileSync(`tests/fixtures/point-contacts/f0${n}.gbr`, 'utf8');
const square = (x: number, y: number, size: number): Shape => ({
  kind: 'rectangle',
  centre: { x, y },
  width: size,
  height: size,
});

describe('independently approved point-contact artwork', () => {
  for (const n of [53, 54, 55, 56, 57]) {
    it(`F0${n} preserves exact material, closed contours, selection items and export availability`, () => {
      const expected = JSON.parse(
        readFileSync(`tests/fixtures/point-contacts/f0${n}.json`, 'utf8'),
      );
      const result = interpretGerber(source(n));
      expect(result.diagnostics).toEqual([]);
      const geometry = result.geometry;
      if (!geometry?.boundsMm) throw new Error('Missing approved geometry');
      expect(geometry.areaMm2).toBe(expected.area_mm2);
      expect(geometry.components).toBe(expected.components);
      expect(geometry.holes).toBe(expected.holes);
      expect(geometry.contours).toHaveLength(expected.contours);
      expect(geometry.approximated).toBe(false);
      const { min, max } = geometry.boundsMm;
      expect([min.x, min.y, max.x, max.y]).toEqual(expected.bounds_mm);
      const items = selectionItems(geometry);
      expect(items).toHaveLength(expected.components);
      expect(items.reduce((sum, item) => sum + item.geometry.areaMm2, 0)).toBe(expected.area_mm2);
      expect(items.reduce((sum, item) => sum + item.geometry.holes, 0)).toBe(expected.holes);
      const probes: Record<number, [number, number, boolean][]> = {
        53: [
          [0.5, 0.5, true],
          [3, 3, true],
          [1, 3, false],
        ],
        54: [
          [0.5, 0.5, true],
          [2, 2, false],
          [4.5, 4.5, true],
          [6, 6, false],
        ],
        55: [
          [0.5, 0.5, true],
          [1.5, 1.5, false],
          [3, 3, true],
          [5, 5, true],
        ],
        56: [
          [1, 1, true],
          [3, 2, false],
          [3.9, 0.5, true],
          [4, 2, false],
        ],
        57: [
          [0.5, 0.5, true],
          [2, 2, false],
          [3, 3, true],
        ],
      };
      for (const [x, y, material] of probes[n] ?? []) {
        expect(containsPoint(geometry, { x, y })).toBe(material);
        expect(items.some((item) => itemContains(item, { x, y }))).toBe(material);
      }
      expect(exportSvg(geometry)).toContain('fill-rule="evenodd"');
      expect(exportDxf(geometry)).toContain('LWPOLYLINE');
      expect(exportDxf(geometry, { mode: 'filled' })).toContain('HATCH');
      expect(Object.isFrozen(geometry.contours)).toBe(true);
    });
  }

  it('retains holes with their own corner-touching ring and keeps nested islands separate', () => {
    const rings = interpretGerber(source(54)).geometry;
    const nested = interpretGerber(source(55)).geometry;
    if (!rings || !nested) throw new Error('Missing geometry');
    const items = selectionItems(rings);
    expect(items.map((item) => item.geometry.areaMm2)).toEqual([12, 12]);
    expect(items.every((item) => item.geometry.holes === 1)).toBe(true);
    expect(items.filter((item) => itemContains(item, { x: 4, y: 4 }))).toHaveLength(2);
    expect(containsPoint(rings, { x: 4, y: 4 })).toBe(true);
    expect(
      selectionItems(nested)
        .map((item) => item.geometry.areaMm2)
        .sort((a, b) => a - b),
    ).toEqual([4, 4, 28]);
    expect(containsPoint(nested, { x: 1.5, y: 1.5 })).toBe(false);
  });

  // F056 approved JSON intentionally preserves its original supported:false history; the later touching-hole work supports the same immutable source, and this assertion checks current ownership without rewriting reference metadata.
  it('F056 retains a touching hole with its actual parent', () => {
    const result = interpretGerber(source(56));
    expect(result.diagnostics).toEqual([]);
    expect(result.geometry?.contourParents).toEqual([null, 0]);
  });

  it('retains corner-touching holes as separate loops belonging to one outer', () => {
    const geometry = resolveExposures([
      { shape: square(3, 3, 6), polarity: 'dark' },
      { shape: square(2, 2, 2), polarity: 'clear' },
      { shape: square(4, 4, 2), polarity: 'clear' },
    ]);
    expect(geometry.areaMm2).toBe(28);
    expect(geometry.holes).toBe(2);
    const items = selectionItems(geometry);
    expect(items).toHaveLength(1);
    expect(items[0]?.geometry.holes).toBe(2);
    expect(containsPoint(geometry, { x: 3, y: 3 })).toBe(false);
  });

  it('resolves later bridges and clear cuts before classifying contacts', () => {
    const bridged = resolveShapes([square(1, 1, 2), square(3, 3, 2), square(2, 2, 1)]);
    expect(bridged.areaMm2).toBe(8.5);
    expect(bridged.components).toBe(1);
    const cut = interpretGerber(source(57)).geometry;
    if (!cut) throw new Error('Missing cut geometry');
    expect(containsPoint(cut, { x: 2, y: 2 })).toBe(false);
  });

  it('imports separate aligned layers and renders each closed subpath including touching holes', async () => {
    let id = 0;
    const layers = await importFiles(
      [53, 54, 56].map((n) => ({
        name: `f0${n}.gbr`,
        size: source(n).length,
        text: async () => source(n),
      })),
      () => String(++id),
    );
    const board = withLayers(layers);
    expect(board.layers.map((layer) => layer.geometry !== null)).toEqual([true, true, true]);
    const geometry = board.layers[1]?.geometry;
    if (!geometry) throw new Error('Missing ring geometry');
    const context = {
      fillStyle: '',
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
    };
    drawGeometry(context as unknown as CanvasRenderingContext2D, geometry, '#abcdef');
    expect(context.moveTo).toHaveBeenCalledTimes(4);
    expect(context.closePath).toHaveBeenCalledTimes(4);
    expect(context.fill).toHaveBeenCalledExactlyOnceWith('evenodd');
    expect(board.boundsMm).toEqual({ min: { x: 0, y: 0 }, max: { x: 8, y: 8 } });
  });
});
