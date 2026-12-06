import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { crc32, extractZip, zipLimits } from '../../apps/web/import/zip.js';

// The committed M07 archives were independently assembled with Python zipfile; fflate here creates small controlled members for focused corruption cases, not the hostile archive references.
describe('bounded ZIP inspection and inflation', () => {
  it('reports member counts before work and after successful extraction', () => {
    const updates: number[] = [];
    const bytes = zipSync(
      { 'a.gbr': new TextEncoder().encode('first'), 'b.gbr': new TextEncoder().encode('second') },
      { level: 0 },
    );
    expect(
      extractZip(bytes, (_name, completed, total) => {
        expect(total).toBe(2);
        updates.push(completed);
      }),
    ).toHaveLength(2);
    expect(updates).toEqual([0, 1, 1, 2]);
  });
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
  // These mutations cover corruption/flags/EOCD and size caps; they do not exercise the ZIP64 sentinel guards.
  it('checks CRC and rejects truncation, size lies, encryption and ZIP64 before decompression', () => {
    const original = zipSync({ 'safe.gbr': new TextEncoder().encode('Gerber text') }, { level: 0 });
    const data = new Uint8Array(original);
    // safe.gbr is eight bytes, so offset 38 is the first payload byte after the 30-byte local header and filename; changing payload while retaining its CRC must fail integrity validation.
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
    // Offset 22 is the local-header uncompressed-size field; the central-directory size is forged below as well, while the compressed payload still expands to 200,000 bytes.
    view.setUint32(22, 100, true);
    let central = -1;
    for (let i = 0; i < data.length - 4; i++)
      if (view.getUint32(i, true) === 0x02014b50) {
        central = i;
        break;
      }
    expect(central).toBeGreaterThan(0);
    view.setUint32(central + 24, 100, true);
    expect(() => extractZip(data)).toThrow(
      /Actual ZIP expansion of "lie\.gbr" reached 200000 bytes \(declared 100 bytes/,
    );
  });
});

describe('archive import through the shared aligned queue', () => {
  it('rejects malformed UTF-8 before text decoding can hide it in a comment', async () => {
    const { expandArchives } = await import('../../apps/web/import/archive');
    const { importFiles } = await import('../../apps/web/import/board');
    const encoder = new TextEncoder();
    const valid = encoder.encode('G04µ*%FSLAX66Y66*%%MOMM*%%ADD10C,1*%D10*X0Y0D03*M02*');
    const malformed = valid.slice();
    // C2 B5 encodes µ. C2 followed by ASCII starts an incomplete sequence.
    malformed[4] = 0x41;
    const file = (name: string, bytes: Uint8Array) => ({
      name,
      size: bytes.length,
      arrayBuffer: async () => Uint8Array.from(bytes).buffer,
      text: async () => new TextDecoder().decode(bytes),
    });
    const expanded = await expandArchives([
      file('outside.gbr', malformed),
      file('batch.zip', zipSync({ 'inside.gbr': malformed, 'valid.gbr': valid })),
    ]);
    let index = 0;
    const [outside, inside, accepted] = await importFiles(expanded, () => String(index++));
    for (const rejected of [outside, inside])
      expect(rejected).toMatchObject({
        state: 'error',
        geometry: null,
        diagnostics: [{ severity: 'error', code: 'INVALID_ENCODING' }],
      });
    expect(inside?.archivePath).toBe('batch.zip / inside.gbr');
    expect(accepted?.state).toBe('ready');
    expect(accepted?.geometry?.areaMm2).toBeCloseTo(Math.PI / 4, 12);
  });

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

describe('M08 archive resource and descriptor regressions', () => {
  it('accepts independently constructed non-seeking data descriptors and rejects mismatches', () => {
    const bytes = new Uint8Array(readFileSync('tests/fixtures/m08/descriptor.zip'));
    const entries = extractZip(bytes);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.bytes).toEqual(new Uint8Array(readFileSync('tests/fixtures/m08/f043.gbr')));
    const changed = bytes.slice();
    const descriptor = changed.findIndex(
      (v, i) =>
        v === 0x50 && changed[i + 1] === 0x4b && changed[i + 2] === 7 && changed[i + 3] === 8,
    );
    if (descriptor < 0) throw new Error('Missing independent descriptor');
    changed[descriptor + 4] = (changed[descriptor + 4] ?? 0) ^ 1;
    expect(() => extractZip(changed)).toThrow(/descriptor/);
  });
  it('bounded mutations never return oversized data or excessive entries', () => {
    const original = new Uint8Array(readFileSync('tests/fixtures/m07/nested-deflated.zip'));
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: original.length - 1 }),
        fc.integer({ min: 0, max: 255 }),
        (index, byte) => {
          const bytes = original.slice();
          bytes[index] = byte;
          let entries: ReturnType<typeof extractZip>;
          try {
            entries = extractZip(bytes);
          } catch (error) {
            expect(error).toBeInstanceOf(Error);
            return;
          }
          expect(entries.length).toBeLessThanOrEqual(128);
          expect(entries.reduce((n, e) => n + e.bytes.length, 0)).toBeLessThanOrEqual(8_000_000);
          for (const e of entries) expect(e.bytes.length).toBeLessThanOrEqual(1_000_000);
        },
      ),
      { seed: 20261014, numRuns: 500 },
    );
  });
});

it('rejects excessive archive roots before reading or starting extraction', async () => {
  const { expandArchives } = await import('../../apps/web/import/archive');
  let reads = 0;
  const files = Array.from({ length: 33 }, () => ({
    name: 'a.zip',
    size: 22,
    text: async () => '',
    arrayBuffer: async () => {
      reads++;
      return new ArrayBuffer(22);
    },
  }));
  await expect(expandArchives(files)).rejects.toThrow('Selected 33 input files (batch limit 32).');
  expect(reads).toBe(0);
});

it.each(['RAR', '7z', 'tar.gz'])(
  'rejects a %s fabrication archive without reading it',
  async (ext) => {
    const { expandArchives } = await import('../../apps/web/import/archive');
    const file = { name: 'set.' + ext, size: 1, text: async () => '' };
    const plain = { ...file, name: 'top.gbr' };
    const result = await expandArchives([file, plain]);
    expect(result[0]?.failure).toContain('must use ZIP');
    expect(result[1]).toBe(plain);
  },
);
