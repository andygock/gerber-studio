import { readFileSync } from 'node:fs';
import { exportDxfLayers } from '@gerber-studio/exporter-dxf';
import { exportPdfLayers } from '@gerber-studio/exporter-pdf';
import { exportSvgLayers } from '@gerber-studio/exporter-svg';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { exportBatch } from '../../apps/web/export/batch';
import { expandArchives } from '../../apps/web/import/archive';
import { importFiles } from '../../apps/web/import/board';
import { classifyLayer } from '../../apps/web/import/classification';

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing test data');
  return value;
}
const load = async () => {
  const bytes = readFileSync('tests/fixtures/m07/nested-deflated.zip');
  let n = 0;
  return importFiles(
    await expandArchives([
      {
        name: 'board.zip',
        size: bytes.length,
        text: async () => '',
        arrayBuffer: async () => Uint8Array.from(bytes).buffer,
      },
    ]),
    () => String(n++),
  );
};
describe('attributes-first classification', () => {
  it('prioritises attributes including unknown functions over extensions', () => {
    expect(classifyLayer('a.GBL', { '.FileFunction': ['Copper', 'L1', 'Top'] })).toEqual({
      classification: 'Copper top',
      classificationSource: 'attribute',
    });
    expect(classifyLayer('a.GBL', { '.FileFunction': ['Other'] }).classification).toBe('Other');
    expect(classifyLayer('a.GBS', {}).classification).toBe('Soldermask bottom');
    expect(classifyLayer('same.gbr', {}).classification).toBe('Unknown');
    expect(
      classifyLayer('a.gbr', { '.FileFunction': ['Copper', 'L2', 'Inr'] }).classification,
    ).toBe('Copper inner');
  });
  it('matches independently classified ZIP sources', async () => {
    const layers = await load();
    expect(layers.slice(0, 3).map((l) => l.classification)).toEqual([
      'Copper top',
      'Unknown',
      'Soldermask bottom',
    ]);
  });
});
describe('bounded deterministic batch exports', () => {
  it.each(['grouped', 'individual'] as const)(
    'reopens a %s Gerber ZIP without importing the export report as artwork',
    async (arrangement) => {
      const layer = required((await load())[0]);
      const archive = await exportBatch([layer], { format: 'gbr', arrangement, svg: {}, dxf: {} });
      const expand = (bytes: Uint8Array) =>
        expandArchives([
          {
            name: 'gerber-export.zip',
            size: bytes.length,
            text: async () => '',
            arrayBuffer: async () => Uint8Array.from(bytes).buffer,
          },
        ]);
      const files = await expand(archive);
      expect(files).toHaveLength(1);
      const reopened = await importFiles(files, () => 'reopened');
      expect(reopened[0]?.state).toBe('ready');
      expect(reopened[0]?.boundsMm).toEqual(layer.boundsMm);

      const unrelated = { ...unzipSync(archive), 'report.json': strToU8('{"name":"unrelated"}') };
      expect((await expand(zipSync(unrelated))).map(({ name }) => name)).toContain('report.json');
    },
  );

  it('enforces opaque black PDF output and records actual settings even if callers request colours', async () => {
    const layers = await load();
    const bytes = await exportBatch(layers, {
      format: 'pdf',
      arrangement: 'grouped',
      svg: {},
      dxf: {},
      pdf: { appearance: 'colours', mode: 'outlines' },
    });
    const entries = unzipSync(bytes);
    expect(required(entries['board.pdf'])).toEqual(
      await exportPdfLayers(layers, { appearance: 'black', mode: 'outlines' }),
    );
    expect(JSON.parse(strFromU8(required(entries['report.json']))).options.pdf.appearance).toBe(
      'black',
    );
  });
  for (const arrangement of ['individual', 'grouped'] as const)
    it(`PDF/${arrangement} stores reproducible binary vectors and accounts for hidden/rejected layers`, async () => {
      const original = await load();
      const layers = original.map((layer, index) =>
        index === 5 ? { ...layer, visible: false } : layer,
      );
      const options = {
        format: 'pdf' as const,
        arrangement,
        svg: {},
        dxf: {},
        pdf: { appearance: 'black' as const },
      };
      const bytes = await exportBatch(layers, options);
      expect(bytes).toEqual(await exportBatch(layers, options));
      const entries = unzipSync(bytes);
      const report = JSON.parse(strFromU8(required(entries['report.json'])));
      expect(report.files.map((file: { state: string }) => file.state)).toEqual([
        'selected',
        'selected',
        'selected',
        'rejected',
        'rejected',
        'hidden',
      ]);
      expect(report.options.pdf.appearance).toBe('black');
      if (arrangement === 'grouped') {
        const pdf = required(entries['board.pdf']);
        expect(pdf).toEqual(await exportPdfLayers(layers, options.pdf));
        expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
      } else {
        for (const index of [0, 1, 2]) {
          const pdf = required(entries[report.files[index].output]);
          expect(pdf).toEqual(await exportPdfLayers([required(layers[index])], options.pdf));
          expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
        }
      }
      expect(Object.keys(entries)).toHaveLength(arrangement === 'individual' ? 4 : 2);
    });
  it('propagates PDF paper overflow without publishing a partial ZIP', async () => {
    await expect(
      exportBatch(await load(), {
        format: 'pdf',
        arrangement: 'individual',
        svg: {},
        dxf: {},
        pdf: { pageSize: 'a4', marginMm: 110 },
      }),
    ).rejects.toThrow(/dimensions/);
  });
  for (const format of ['svg', 'dxf'] as const)
    for (const units of ['mm', 'in'] as const)
      for (const arrangement of ['individual', 'grouped'] as const)
        it(`${format}/${units}/${arrangement} preserves source order, physical geometry and diagnostic report`, async () => {
          const original = await load();
          const layers = original.map((layer, index) =>
            index === 5 ? { ...layer, visible: false } : layer,
          );
          const options = {
            format,
            arrangement,
            svg: { mode: 'artwork' as const, units },
            dxf: { mode: 'filled' as const, units },
          };
          const bytes = await exportBatch(layers, options);
          expect(bytes).toEqual(await exportBatch(layers, options));
          const entries = unzipSync(bytes);
          const report = JSON.parse(strFromU8(required(entries['report.json'])));
          expect(report.files.map((f: { state: string }) => f.state)).toEqual([
            'selected',
            'selected',
            'selected',
            'rejected',
            'rejected',
            'hidden',
          ]);
          expect(report.files[3].diagnostics.length).toBeGreaterThan(0);
          const render = (selected: typeof layers) =>
            format === 'svg'
              ? exportSvgLayers(selected, options.svg)
              : exportDxfLayers(selected, options.dxf);
          if (arrangement === 'grouped')
            expect(strFromU8(required(entries[`board.${format}`]))).toBe(render(layers));
          else
            for (const index of [0, 1, 2])
              expect(strFromU8(required(entries[report.files[index].output]))).toBe(
                render([required(layers[index])]),
              );
          expect(Object.keys(entries)).toHaveLength(arrangement === 'individual' ? 4 : 2);
        });
  it('rejects empty selections and excessive layer counts', async () => {
    const layers = await load();
    const options = {
      format: 'svg' as const,
      arrangement: 'individual' as const,
      svg: {},
      dxf: {},
    };
    await expect(exportBatch([], options)).rejects.toThrow(/No visible/);
    await expect(
      exportBatch(
        Array.from({ length: 33 }, () => required(layers[0])),
        options,
      ),
    ).rejects.toThrow(/32 layers/);
  });
});
