import { readFileSync } from 'node:fs';
import { drawGeometry } from '@gerber-studio/renderer';
import { expect, it, vi } from 'vitest';
import { importFiles, withLayers } from '../../apps/web/import/board';
import { gerberOptions } from '../../apps/web/import/config';
import { interpretExcellon } from '../../apps/web/import/excellon';
import { decodeProject, encodeProject, type ProjectSnapshot } from '../../apps/web/project/codec';
import type { WorkerRequest, WorkerResponse } from '../../apps/web/workers/protocol';

it('loads and draws the BeagleBone Black drill sample through the artwork worker and preserves it in projects', async () => {
  const name = 'BeagleBone Black_PCB_RevC_no_logo_210401-1-6.drl';
  const source = readFileSync(new URL(`../../samples/${name}`, import.meta.url), 'utf8');
  let response: WorkerResponse | undefined;
  const scope: {
    postMessage(message: WorkerResponse): void;
    onmessage?: (event: { data: WorkerRequest }) => void;
  } = {
    postMessage(message) {
      response = message;
    },
  };
  vi.stubGlobal('self', scope);
  try {
    await import('../../apps/web/workers/gerber');
    const layers = await importFiles([new File([source], name)], () => 'drill', 0, {
      process: async (text) => {
        scope.onmessage?.({ data: { source: text } });
        if (response?.kind !== 'result') throw new Error('Expected a terminal worker result.');
        return response.interpretation;
      },
    });
    const [layer] = layers;
    expect(layer).toMatchObject({
      state: 'ready',
      source,
      sourceUnits: 'in',
      sourceFormat: 'excellon',
      classification: 'NC drill',
      parseResult: null,
      diagnostics: [{ severity: 'warning', code: 'EXCELLON_ASSUMED_FORMAT' }],
    });
    const board = withLayers(layers);
    const geometry = layer?.geometry;
    if (!geometry || !board.boundsMm) throw new Error('Missing resolved drill geometry.');
    expect(geometry.components).toBe(991);
    expect(board.boundsMm.min.x).toBeCloseTo(1.8034, 9);
    expect(board.boundsMm.min.y).toBeCloseTo(1.4605, 9);
    expect(board.boundsMm.max.x).toBeCloseTo(83.25866, 9);
    expect(board.boundsMm.max.y).toBeCloseTo(53.1495, 9);

    const context = { arc: vi.fn(), fill: vi.fn(), beginPath() {}, moveTo() {}, closePath() {} };
    drawGeometry(context as unknown as CanvasRenderingContext2D, geometry, '#8ee1bf');
    expect(context.arc).toHaveBeenCalledTimes(991);
    expect(context.fill).toHaveBeenCalledWith('evenodd');
    const hasBore = (x: number, y: number, radius: number) =>
      context.arc.mock.calls.some(
        ([cx, cy, r]) =>
          Math.abs(cx - x) < 1e-9 && Math.abs(cy - y) < 1e-9 && Math.abs(r - radius) < 1e-9,
      );
    expect(hasBore(32.345122, 42.910252, 0.0762)).toBe(true);
    expect(hasBore(55.245, 7.62, 0.508)).toBe(true);
    for (const [diameter, count] of [
      [0.006, 29],
      [0.008, 801],
      [0.012, 30],
      [0.035, 97],
      [0.04, 26],
      [0.063, 2],
      [0.125, 4],
      [0.128, 2],
    ] as const) {
      expect(
        context.arc.mock.calls.filter(([, , radius]) => Math.abs(radius - diameter * 12.7) < 1e-9),
      ).toHaveLength(count);
    }

    const snapshot: ProjectSnapshot = {
      board,
      selected: 'drill',
      viewer: { camera: { centre: { x: 0, y: 0 }, pixelsPerMm: 1 }, pins: [] },
      interpretationOptions: gerberOptions,
      settings: {
        svgMode: 'artwork',
        svgUnits: 'mm',
        dxfMode: 'outlines',
        dxfUnits: 'mm',
        batchFormat: 'svg',
        arrangement: 'individual',
        pdf: {
          mode: 'artwork',
          pageSize: 'a4',
          orientation: 'landscape',
          scale: 'fit',
          marginMm: 5,
          strokeWidthMm: 0.05,
        },
      },
    };
    const reopened = await decodeProject(await encodeProject(snapshot));
    expect(reopened.board.layers[0]).toMatchObject({
      sourceFormat: 'excellon',
      source,
      parseResult: null,
      geometry: { contours: geometry.contours },
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each([
  ['METRIC', 'X1.5Y-2.5', 'Y3.5'],
  ['METRIC,LZ,000.000', 'X0015Y-0025', 'Y0035'],
  ['METRIC,TZ,000.000', 'X1500Y-2500', 'Y3500'],
])('resolves %s positions and retains an omitted axis', (units, first, second) => {
  const result = interpretExcellon(`M48\n${units}\nT01C0.2\n%\nT01\n${first}\n${second}\nM30`);
  expect(result.diagnostics).toEqual([]);
  expect(result.geometry?.shapes).toEqual([
    { kind: 'circle', centre: { x: 1.5, y: -2.5 }, radius: 0.1 },
    { kind: 'circle', centre: { x: 1.5, y: 3.5 }, radius: 0.1 },
  ]);
});

it.each([
  ['X1500Y2500', 'require a declared format'],
  ['X1.5Y2.5\nG85X2.5Y2.5', 'Unsupported or misplaced Excellon command "G85'],
  ['X1.5Y2.5\nR999999X0.2', 'drill hit limit exceeded'],
])('rejects ambiguous or unsupported drill data in %j', async (body, message) => {
  const [layer] = await importFiles(
    [new File([`M48\nMETRIC\nT01C0.2\n%\nT01\n${body}\nM30`], 'drill.txt')],
    () => 'drill',
  );
  expect(layer?.geometry).toBeNull();
  expect(layer?.diagnostics).toMatchObject([
    { code: 'EXCELLON_IMPORT', message: expect.stringContaining(message) },
  ]);
});
