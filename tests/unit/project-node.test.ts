import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { replayDrawings } from '../../apps/web/artwork/drawing';
import { newArtworkLayer } from '../../apps/web/artwork/layers';
import { importFiles, withLayers } from '../../apps/web/import/board';
import { gerberOptions } from '../../apps/web/import/config';
import { defaultExportSettings } from '../../apps/web/preferences/settings';
import { decodeProject, type ProjectSnapshot } from '../../apps/web/project/codec';
import type { ProjectRequest, ProjectResponse } from '../../apps/web/project/worker';

it('round-trips a project from the browser worker through a plain Node process', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'studio-project-'));
  const input = join(folder, 'browser.gerberstudio');
  const output = join(folder, 'node.gerberstudio');
  try {
    const name = 'f004-clear-hole.gbr';
    const source = await readFile(join('tests/fixtures/gerber', name), 'utf8');
    const imported = await importFiles(
      [{ name, size: source.length, text: async () => source }],
      () => 'ring',
    );
    const layer = newArtworkLayer('drawing', 'Editable rectangle');
    const drawings = [
      {
        id: 'rectangle',
        enabled: true,
        polarity: 'dark',
        primitive: { kind: 'rectangle', origin: { x: 3, y: 4 }, width: 20, height: 10, angle: 0 },
      },
    ] as const;
    if (!layer.geometry) throw new Error('Missing drawing baseline.');
    const geometry = replayDrawings(layer.geometry, drawings);
    const snapshot: ProjectSnapshot = {
      board: withLayers([
        ...imported,
        { ...layer, boundsMm: geometry.boundsMm, geometry, drawingBase: layer.geometry, drawings },
      ]),
      selected: layer.id,
      interpretationOptions: gerberOptions,
      settings: defaultExportSettings,
      viewer: { camera: { centre: { x: 13, y: 9 }, pixelsPerMm: 22 }, pins: [] },
    };
    const save = vi.fn<(result: ProjectResponse) => void>();
    const endpoint: {
      onmessage?: (event: { data: ProjectRequest }) => Promise<void>;
      postMessage: typeof save;
    } = { postMessage: save };
    vi.stubGlobal('self', endpoint);
    await import('../../apps/web/workers/project');
    await endpoint.onmessage?.({ data: { kind: 'save', snapshot } });
    const result = save.mock.calls[0]?.[0];
    if (result?.kind !== 'saved') throw new Error(JSON.stringify(result));
    await writeFile(input, result.bytes);
    execFileSync(process.execPath, [
      '--input-type=module',
      '-e',
      `
      import { readFile, writeFile } from 'node:fs/promises';
      import { decodeProject, encodeProject } from '@gerber-studio/project/project/codec';
      const [input, output] = process.argv.slice(1);
      await writeFile(output, await encodeProject(await decodeProject(await readFile(input))));
      await decodeProject(await readFile(output));
    `,
      input,
      output,
    ]);
    const reopened = await decodeProject(await readFile(output));
    expect(reopened.viewer).toEqual(snapshot.viewer);
    expect(reopened.settings).toEqual(snapshot.settings);
    expect(reopened.selected).toBe(layer.id);
    expect(reopened.board.layers[0]?.source).toBe(source);
    expect(reopened.board.layers[0]?.geometry).toMatchObject({ areaMm2: 48, holes: 1 });
    expect(reopened.board.layers[1]?.drawings).toEqual(drawings);
    expect(reopened.board.layers[1]?.geometry).toMatchObject({
      areaMm2: 200,
      holes: 0,
      boundsMm: { min: { x: 3, y: 4 }, max: { x: 23, y: 14 } },
    });
  } finally {
    vi.unstubAllGlobals();
    await rm(folder, { recursive: true, force: true });
  }
});
