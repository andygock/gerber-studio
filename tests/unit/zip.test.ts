import { readFileSync } from 'node:fs';
import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { crc32, extractZip, zipLimits } from '../../apps/web/import/zip.js';

describe('bounded ZIP inspection and inflation', () => {
  it.each(['nested-stored.zip', 'nested-deflated.zip'])(
    'preserves archive order and duplicate paths: %s',
    (name) => {
      const entries = extractZip(new Uint8Array(readFileSync(`tests/fixtures/m07/${name}`)));
      expect(entries).toHaveLength(6);
      expect(entries[0]?.name).toBe(entries[5]?.name);
      expect(new TextDecoder().decode(entries[2]?.bytes)).toContain('X-3000000Y-2000000D03');
    },
  );
  it.each(['traversal.zip', 'absolute.zip', 'nested-archive.zip', 'high-ratio.zip', 'corrupt.zip'])(
    'rejects hostile/unsupported input %s',
    (name) => {
      expect(() =>
        extractZip(new Uint8Array(readFileSync(`tests/fixtures/m07/${name}`))),
      ).toThrow();
    },
  );
  it('checks CRC and rejects truncation, size lies, encryption and ZIP64 before decompression', () => {
    const original = zipSync({ 'safe.gbr': new TextEncoder().encode('Gerber text') }, { level: 0 });
    const data = new Uint8Array(original);
    data[38] = (data[38] ?? 0) ^ 1;
    expect(() => extractZip(data)).toThrow();
    for (const index of [6, original.length - 6]) {
      const altered = original.slice();
      altered[index] = 255;
      expect(() => extractZip(altered)).toThrow();
    }
    expect(() => extractZip(original.subarray(0, original.length - 1))).toThrow();
    expect(() => extractZip(new Uint8Array(zipLimits.compressed + 1))).toThrow();
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('bounds actual output when forged local and central uncompressed sizes lie', () => {
    const original = zipSync({ 'lie.gbr': new Uint8Array(200000).fill(65) }, { level: 6 });
    const data = original.slice(),
      view = new DataView(data.buffer);
    view.setUint32(22, 100, true);
    let central = -1;
    for (let i = 0; i < data.length - 4; i++)
      if (view.getUint32(i, true) === 0x02014b50) {
        central = i;
        break;
      }
    expect(central).toBeGreaterThan(0);
    view.setUint32(central + 24, 100, true);
    expect(() => extractZip(data)).toThrow(/Actual ZIP expansion/);
  });
});

describe('archive import through the shared aligned queue', () => {
  it('retains six entries, four aligned layers, two diagnostics and duplicate paths', async () => {
    const { expandArchives } = await import('../../apps/web/import/archive');
    const { importFiles, withLayers } = await import('../../apps/web/import/board');
    const bytes = readFileSync('tests/fixtures/m07/nested-deflated.zip');
    const expanded = await expandArchives([
      {
        name: 'board.zip',
        size: bytes.length,
        text: async () => '',
        arrayBuffer: async () => Uint8Array.from(bytes).buffer,
      },
    ]);
    let n = 0;
    const layers = await importFiles(expanded, () => String(n++));
    expect(layers).toHaveLength(6);
    expect(layers.filter((l) => l.state === 'ready')).toHaveLength(4);
    expect(layers.filter((l) => l.state === 'error')).toHaveLength(2);
    expect(layers.filter((l) => l.sourceName === 'same.gbr')).toHaveLength(3);
    expect(layers[0]?.archivePath).toBe(layers[5]?.archivePath);
    const bounds = withLayers(layers).boundsMm;
    expect(bounds?.min).toEqual({ x: -4, y: -3 });
    expect(bounds?.max.x).toBeCloseTo(28.4, 10);
    expect(bounds?.max.y).toBeCloseTo(15.24, 10);
    expect(layers[2]?.geometry?.areaMm2).toBeCloseTo(Math.PI, 10);
  });
  it('preserves valid siblings when an archive fails and honours cancellation', async () => {
    const { expandArchives } = await import('../../apps/web/import/archive');
    const bytes = readFileSync('tests/fixtures/m07/traversal.zip');
    const plain = { name: 'a.gbr', size: 0, text: async () => '' };
    const result = await expandArchives([
      {
        name: 'bad.zip',
        size: bytes.length,
        text: async () => '',
        arrayBuffer: async () => Uint8Array.from(bytes).buffer,
      },
      plain,
    ]);
    expect(result[0]?.failure).toMatch(/traversal/);
    expect(result[1]).toBe(plain);
    const controller = new AbortController();
    controller.abort();
    await expect(expandArchives([plain], { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});
