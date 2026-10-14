import { resolveExposures, selectionItems } from '@gerber-studio/geometry';
import { describe, expect, it } from 'vitest';
import { previewStencil } from '../../apps/web/artwork/stencil';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

const rectangle = (width = 4, height = 2, x = 0) =>
  resolveExposures([
    { polarity: 'dark', shape: { kind: 'rectangle', centre: { x, y: 0 }, width, height } },
  ]);
const ids = (geometry: ReturnType<typeof rectangle>) => selectionItems(geometry).map((i) => i.id);

// Independent algebra and unrelated ezdxf readbacks are recorded in the frozen preparation manifest.
describe('stencil opening resizing', () => {
  it('distinguishes edge offset, dimension factors and target area', () => {
    const g = rectangle();
    const edge = previewStencil(g, ids(g), { kind: 'offset', distanceMm: -0.25 });
    expect(edge.geometry.areaMm2).toBeCloseTo(5.25, 8);
    expect(edge.geometry.boundsMm).toEqual({
      min: { x: -1.75, y: -0.75 },
      max: { x: 1.75, y: 0.75 },
    });
    expect(
      previewStencil(g, ids(g), { kind: 'dimensions', widthPercent: 80, heightPercent: 50 })
        .geometry.areaMm2,
    ).toBeCloseTo(3.2, 8);
    expect(
      previewStencil(g, ids(g), { kind: 'area', reductionPercent: 25 }).geometry.areaMm2,
    ).toBeCloseTo(6, 5);
    expect(g.areaMm2).toBe(8);
  });
  it('keeps circles exact and expands holes when material shrinks', () => {
    const circle = resolveExposures([
      { polarity: 'dark', shape: { kind: 'circle', centre: { x: 0, y: 0 }, radius: 1 } },
    ]);
    const output = previewStencil(circle, ids(circle), { kind: 'offset', distanceMm: -0.25 });
    expect(output.geometry.areaMm2).toBeCloseTo(0.5625 * Math.PI, 10);
    expect(output.geometry.contours[0]?.kind).toBe('circle');
    const ring = resolveExposures([
      {
        polarity: 'dark',
        shape: { kind: 'rectangle', centre: { x: 0, y: 0 }, width: 8, height: 8 },
      },
      {
        polarity: 'clear',
        shape: { kind: 'rectangle', centre: { x: 0, y: 0 }, width: 4, height: 4 },
      },
    ]);
    const inset = previewStencil(ring, ids(ring), { kind: 'offset', distanceMm: -0.5 });
    expect(inset.geometry.areaMm2).toBeCloseTo(24, 8);
    expect(inset.geometry.holes).toBe(1);
  });
  it('reports disappearance, merges and preserves unselected material', () => {
    const g = rectangle();
    const vanished = previewStencil(g, ids(g), { kind: 'offset', distanceMm: -2 });
    expect(vanished.geometry.areaMm2).toBe(0);
    expect(vanished.warnings.join()).toContain('disappears');
    const two = resolveExposures([
      {
        polarity: 'dark',
        shape: { kind: 'rectangle', centre: { x: 0, y: 0 }, width: 2, height: 2 },
      },
      {
        polarity: 'dark',
        shape: { kind: 'rectangle', centre: { x: 3, y: 0 }, width: 2, height: 2 },
      },
    ]);
    expect(
      previewStencil(two, ids(two), { kind: 'offset', distanceMm: 0.6 }).warnings.join(),
    ).toContain('merge');
    expect(
      previewStencil(two, ids(two).slice(0, 1), { kind: 'area', reductionPercent: 75 }).geometry
        .areaMm2,
    ).toBeCloseTo(5, 6);
  });
  it('admits the real Worker dispatcher and rejects malformed settings/stale selections', () => {
    const geometry = rectangle();
    const result = executeReplacementJob({
      kind: 'stencil',
      geometry,
      ids: ids(geometry),
      edit: { kind: 'offset', distanceMm: -0.25 },
    });
    expect('geometry' in result && result.geometry?.areaMm2).toBeCloseTo(5.25, 8);
    for (const percent of [100, -1, Number.NaN])
      expect(() =>
        previewStencil(geometry, ids(geometry), { kind: 'area', reductionPercent: percent }),
      ).toThrow();
    expect(() =>
      previewStencil(geometry, ['missing'], { kind: 'offset', distanceMm: 1 }),
    ).toThrow();
    expect(() =>
      previewStencil(geometry, ids(geometry), {
        kind: 'dimensions',
        widthPercent: 0,
        heightPercent: 50,
      }),
    ).toThrow();
  });
});

describe('stencil window panes', () => {
  const settings = {
    kind: 'panes' as const,
    rows: 2,
    columns: 3,
    webMm: 1,
    insetMm: 1,
    coveragePercent: null,
  };
  it('matches the independent six-window area, dimensions and coverage', () => {
    const g = rectangle(12, 8);
    const p = previewStencil(g, ids(g), settings);
    expect(p.geometry.areaMm2).toBeCloseTo(40, 5);
    expect(p.geometry.components).toBe(6);
    expect((100 * p.inserted.areaMm2) / g.areaMm2).toBeCloseTo(41.6666667, 4);
    for (const item of selectionItems(p.geometry)) {
      expect(item.bounds.max.x - item.bounds.min.x).toBeCloseTo(8 / 3, 5);
      expect(item.bounds.max.y - item.bounds.min.y).toBeCloseTo(2.5, 6);
    }
  });
  it('solves target coverage using clipped area and refuses impossible targets', () => {
    const g = rectangle(12, 8);
    const p = previewStencil(g, ids(g), { ...settings, coveragePercent: 30 });
    expect(p.geometry.areaMm2 / g.areaMm2).toBeCloseTo(0.3, 5);
    expect(() => previewStencil(g, ids(g), { ...settings, coveragePercent: 50 })).toThrow(
      'available coverage',
    );
  });
  it('clips actual holes and curved boundaries and checks invalid budgets', () => {
    const ring = resolveExposures([
      {
        polarity: 'dark',
        shape: { kind: 'rectangle', centre: { x: 0, y: 0 }, width: 12, height: 8 },
      },
      {
        polarity: 'clear',
        shape: { kind: 'rectangle', centre: { x: 0, y: 0 }, width: 2, height: 2 },
      },
    ]);
    const p = previewStencil(ring, ids(ring), { ...settings, insetMm: 0, rows: 1, columns: 1 });
    expect(p.geometry.holes).toBe(1);
    expect(p.geometry.areaMm2).toBeCloseTo(92, 6);
    const circle = resolveExposures([
      { polarity: 'dark', shape: { kind: 'circle', centre: { x: 0, y: 0 }, radius: 2 } },
    ]);
    const circular = previewStencil(circle, ids(circle), {
      ...settings,
      rows: 2,
      columns: 2,
      insetMm: 0.1,
      webMm: 0.2,
    });
    expect(circular.geometry.components).toBe(4);
    expect(circular.geometry.areaMm2).toBeLessThan(circle.areaMm2);
    for (const patch of [
      { rows: 0 },
      { rows: 101 },
      { webMm: -1 },
      { webMm: 0 },
      { insetMm: 10 },
      { coveragePercent: Number.NaN },
    ])
      expect(() => previewStencil(ring, ids(ring), { ...settings, ...patch })).toThrow();
  });
});
