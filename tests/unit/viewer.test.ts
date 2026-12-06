import { readFileSync } from 'node:fs';
import { exportSvgLayers } from '@gerber-studio/exporter-svg';
import { containsPoint } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import fc from 'fast-check';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { importFiles } from '../../apps/web/import/board.js';
import { processInWorker, type WorkerTransport } from '../../apps/web/import/worker.js';
import {
  fitCamera,
  measurement,
  panCamera,
  screenToWorld,
  worldToScreen,
  zoomCamera,
} from '../../apps/web/viewer/camera.js';
import type { WorkerResponse } from '../../apps/web/workers/protocol.js';

describe('physical viewer invariants', () => {
  it('round-trips world points and preserves the zoom anchor over varying viewports/scales', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -10000, max: 10000 }),
        fc.integer({ min: -10000, max: 10000 }),
        fc.integer({ min: 1200, max: 2500 }),
        fc.integer({ min: 640, max: 1600 }),
        fc.integer({ min: 1, max: 1000 }),
        (x, y, width, height, scale) => {
          const viewport = { width, height },
            camera = { centre: { x: 12.7, y: -25.4 }, pixelsPerMm: scale },
            point = { x, y };
          const pixel = worldToScreen(point, camera, viewport),
            round = screenToWorld(pixel, camera, viewport);
          expect(round.x).toBeCloseTo(x, 8);
          expect(round.y).toBeCloseTo(y, 8);
          const zoomed = zoomCamera(camera, viewport, pixel, 2.5),
            anchored = screenToWorld(pixel, zoomed, viewport);
          expect(anchored.x).toBeCloseTo(x, 8);
          expect(anchored.y).toBeCloseTo(y, 8);
          expect(measurement(point, { x: x + 3, y: y + 4 }).distance).toBe(5);
        },
      ),
      { seed: 20261011, numRuns: 150 },
    );
  });
  // The 900 × 600 viewport is a camera-math input for this pure helper test; it is below the 1200 × 640 desktop workspace minimum and makes no product viewport acceptance claim.
  it('A001 fit retains the physical centre, Y-up and physical pan displacement', () => {
    const viewport = { width: 900, height: 600 },
      camera = fitCamera({ min: { x: 22.4, y: 10.16 }, max: { x: 28.4, y: 15.24 } }, viewport);
    expect(camera.centre.x).toBeCloseTo(25.4, 10);
    expect(camera.centre.y).toBeCloseTo(12.7, 10);
    expect(worldToScreen({ x: 25.4, y: 13.7 }, camera, viewport).y).toBeLessThan(300);
    expect(panCamera(camera, 100, 50).centre.x).toBeCloseTo(25.4 - 100 / camera.pixelsPerMm, 10);
  });
  it('inspection excludes clear holes and finds nested islands', () => {
    const g = interpretGerber(readFileSync('tests/fixtures/m03/f014.gbr', 'utf8')).geometry;
    if (!g) throw new Error();
    expect(containsPoint(g, { x: 1, y: 1 })).toBe(true);
    expect(containsPoint(g, { x: 3, y: 3 })).toBe(false);
    expect(containsPoint(g, { x: 5, y: 5 })).toBe(true);
    expect(containsPoint(g, { x: 20, y: 20 })).toBe(false);
  });
});
// JSDOM parses the generated SVG to check XML well-formedness and decoded attributes; it is not a visual renderer or an independent geometry oracle.
describe('SVG settings and independence', () => {
  it('grouped export sanitises XML, preserves separate visible layers and scales physical units', () => {
    const geometry = interpretGerber(
      readFileSync('tests/fixtures/gerber/f001-circle-flash.gbr', 'utf8'),
    ).geometry;
    const layer = {
      id: 'x"<&\t\n\r',
      displayName: 'A < B & "c"\u0001 🟢',
      geometry,
      visible: true,
      colour: '#123456',
      opacity: 0.5,
    };
    const svg = exportSvgLayers([layer, { ...layer, id: 'hidden', visible: false }]);
    expect(svg).toContain('A &lt; B &amp; &quot;c&quot;');
    expect(svg).not.toContain('\u0001');
    expect(svg).toContain('🟢');
    expect(svg.match(/data-source-id=/g)).toHaveLength(1);
    expect(svg).toContain('opacity="0.5"');
    expect(svg).toContain('&amp;&#9;&#10;&#13;');
    const xml = new JSDOM(svg, { contentType: 'image/svg+xml' }).window.document;
    expect(xml.querySelector('[data-source-id]')?.getAttribute('data-source-id')).toBe(layer.id);
    const inches = exportSvgLayers([layer], { units: 'in' });
    expect(inches).toContain(`width="${2 / 25.4}in"`);
    expect(inches).toContain('viewBox="4 -5 2 2"');
    const outline = exportSvgLayers([layer], { mode: 'outlines' });
    expect(outline).toContain('fill="none"');
    expect(outline).toContain('width="2.05mm"');
    expect(outline).toContain(' Z"');
    for (const bad of [
      { ...layer, colour: 'url(evil)' },
      { ...layer, opacity: 2 },
    ])
      expect(() => exportSvgLayers([bad])).toThrow();
    expect(() => exportSvgLayers([layer], { marginMm: -1 })).toThrow();
    expect(() => exportSvgLayers([layer], { marginMm: Number.MAX_VALUE })).toThrow();
  });
});
// This WorkerTransport executes the request callback in-process and supplies protocol messages; it verifies dispatcher cleanup and cancellation contracts, not native Worker startup or browser scheduling.
describe('Worker processing and cancellation', () => {
  it('returns a result/progress and terminates its transport exactly once', async () => {
    const source = readFileSync('tests/fixtures/m03/f013.gbr', 'utf8'),
      progress: string[] = [];
    let terminated = 0;
    const transport: WorkerTransport = {
      onmessage: null,
      onerror: null,
      terminate: () => {
        terminated++;
      },
      postMessage: (request) => {
        queueMicrotask(() => {
          transport.onmessage?.({
            data: { kind: 'progress', message: 'Resolving' },
          } as MessageEvent<WorkerResponse>);
          transport.onmessage?.({
            data: {
              kind: 'result',
              interpretation: interpretGerber(request.source),
              processingMs: 3,
            },
          } as MessageEvent<WorkerResponse>);
        });
      },
    };
    const result = await processInWorker(
      source,
      new AbortController().signal,
      (m) => progress.push(m),
      () => {
        queueMicrotask(() =>
          transport.onmessage?.(new MessageEvent('message', { data: { kind: 'ready' as const } })),
        );
        return transport;
      },
    );
    expect(result.geometry?.holes).toBe(2);
    expect(result.processingMs).toBe(3);
    expect(progress).toEqual(['Resolving']);
    expect(terminated).toBe(1);
  });
  it('cancellation kills an active Worker and prevents late result delivery', async () => {
    let terminated = 0;
    const transport: WorkerTransport = {
      onmessage: null,
      onerror: null,
      terminate: () => {
        terminated++;
      },
      postMessage: () => {},
    };
    const abort = new AbortController();
    const pending = processInWorker(
      'data',
      abort.signal,
      () => {},
      () => transport,
    );
    abort.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(terminated).toBe(1);
    expect(transport.onmessage).toBeNull();
    await expect(
      processInWorker(
        'data',
        abort.signal,
        () => {},
        () => {
          throw new Error('Must not create Worker');
        },
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('cancelled file reading rejects the batch instead of manufacturing an error layer', async () => {
    const abort = new AbortController();
    const pending = importFiles(
      [
        {
          name: 'a.gbr',
          size: 1,
          text: async () => {
            abort.abort();
            return 'x';
          },
        },
      ],
      () => 'a',
      0,
      { signal: abort.signal },
    );
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
