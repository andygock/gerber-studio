// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import type { GeometryDocument } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { strFromU8, unzipSync } from 'fflate';
import { createElement } from 'react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { DxfSimplifyDialog } from '../../apps/web/artwork/DxfSimplifyDialog';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

const delayed = vi.hoisted(() => ({ hold: false, release: null as null | (() => void) }));
vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn(async (job) => {
    if (delayed.hold)
      return new Promise((resolve) => {
        delayed.release = () => resolve(executeReplacementJob(job));
      });
    return executeReplacementJob(job);
  }),
}));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});
afterEach(() => {
  cleanup();
  delayed.hold = false;
  delayed.release = null;
});
async function load() {
  const text = readFileSync('tests/fixtures/dxf-simplification/grid.dxf', 'utf8');
  const file = new File([text], 'grid.dxf');
  Object.defineProperty(file, 'text', { value: async () => text });
  fireEvent.change(screen.getByLabelText('Open DXF'), { target: { files: [file] } });
  await screen.findByText('Preview simplified DXF');
  await waitFor(() =>
    expect((screen.getByText('Download simplified DXF') as HTMLButtonElement).disabled).toBe(false),
  );
}

it('automatically reviews shared apertures and imports ordinary Gerber sources with cancellation ownership', async () => {
  const text = readFileSync('tests/fixtures/stencil/units-mm.dxf', 'utf8');
  const imported = vi.fn(
    async (_files: readonly { name: string; text: string }[], _signal: AbortSignal) => {},
  );
  const close = vi.fn();
  render(
    createElement(DxfSimplifyDialog, {
      initialFile: { name: 'source.dxf', size: text.length, text: async () => text },
      onClose: close,
      onImport: vi.fn(() => true),
      onGerberImport: imported,
    }),
  );
  await waitFor(() =>
    expect((screen.getByText('Import as Gerber') as HTMLButtonElement).disabled).toBe(false),
  );
  expect(screen.getByLabelText('Gerber recognition').textContent).toContain('Flashes:');
  fireEvent.click(screen.getByText('Import as Gerber'));
  await waitFor(() => expect(imported).toHaveBeenCalledTimes(1));
  const [files, signal] = imported.mock.calls[0] ?? [];
  expect(signal?.aborted).toBe(false);
  expect(files?.every((f) => f.name.endsWith('.gbr'))).toBe(true);
  for (const file of files ?? [])
    expect(interpretGerber(file.text).geometry?.boundsMm).toBeTruthy();
  expect(close).toHaveBeenCalledOnce();
});

it('disables stale Gerber recognition immediately and discards a late unit review', async () => {
  const text = readFileSync('tests/fixtures/stencil/units-mm.dxf', 'utf8');
  const imported = vi.fn(async () => {});
  render(
    createElement(DxfSimplifyDialog, {
      initialFile: { name: 'source.dxf', size: text.length, text: async () => text },
      onClose: vi.fn(),
      onImport: vi.fn(() => true),
      onGerberImport: imported,
    }),
  );
  await waitFor(() =>
    expect((screen.getByText('Import as Gerber') as HTMLButtonElement).disabled).toBe(false),
  );
  delayed.hold = true;
  fireEvent.change(screen.getByLabelText('DXF drawing units'), { target: { value: 'in' } });
  expect((screen.getByText('Import as Gerber') as HTMLButtonElement).disabled).toBe(true);
  await waitFor(() => expect(delayed.release).not.toBeNull());
  const oldRelease = delayed.release;
  fireEvent.change(screen.getByLabelText('DXF drawing units'), { target: { value: 'mm' } });
  await act(async () => oldRelease?.());
  expect((screen.getByText('Import as Gerber') as HTMLButtonElement).disabled).toBe(true);
  expect(imported).not.toHaveBeenCalled();
});

it('downloads recognised flashes and outline draws together without changing the board', async () => {
  const text =
    '0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n10\n0\n20\n2\n40\n1\n0\nLINE\n10\n-2\n20\n0\n11\n2\n21\n0\n0\nENDSEC\n0\nEOF\n';
  let downloaded: Blob | null = null;
  let filename = '';
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: (blob: Blob) => {
      downloaded = blob;
      return 'blob:gerber';
    },
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    filename = this.download;
  });
  const imported = vi.fn(async () => {});
  try {
    render(
      createElement(DxfSimplifyDialog, {
        initialFile: { name: '../stencil.dxf', size: text.length, text: async () => text },
        onClose: vi.fn(),
        onImport: vi.fn(() => true),
        onGerberImport: imported,
      }),
    );
    await waitFor(() =>
      expect((screen.getByText('Download Gerber ZIP') as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(screen.getByText('Download Gerber ZIP'));
    await screen.findByText('Gerber ZIP download requested.');
    if (!downloaded) throw new Error('Missing Gerber ZIP Blob.');
    const bytes = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(downloaded as Blob);
    });
    const files = unzipSync(new Uint8Array(bytes));
    expect(Object.keys(files)).toEqual(['___stencil-openings.gbr', '___stencil-outline.gbr']);
    expect(strFromU8(files['___stencil-openings.gbr'] ?? new Uint8Array())).toContain('D03*');
    expect(strFromU8(files['___stencil-outline.gbr'] ?? new Uint8Array())).toContain('D01*');
    expect(filename).toBe('___stencil-gerber.zip');
    expect(imported).not.toHaveBeenCalled();
  } finally {
    click.mockRestore();
  }
});
it('previews independent linework and invalidates downloads on changed settings', async () => {
  render(createElement(DxfSimplifyDialog, { onClose: vi.fn(), onImport: vi.fn(() => true) }));
  await load();
  fireEvent.click(screen.getByText('Preview simplified DXF'));
  await screen.findByText(/8 entities · 6.000 × 8.000/);
  fireEvent.click(screen.getByLabelText('Unique cutting edges'));
  expect((screen.getByText('Download simplified DXF') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText('Preview simplified DXF'));
  await screen.findByText(/16 entities .*4 duplicate edges removed/);
});
it('previews filled hatch paths and publishes the reviewed material only after confirmation', async () => {
  const text = readFileSync('tests/fixtures/dxf-hatch/nested-in.dxf', 'utf8');
  const imported = vi.fn((_geometry: GeometryDocument, _name: string) => true);
  render(
    createElement(DxfSimplifyDialog, {
      initialFile: { name: 'stencil.dxf', size: text.length, text: async () => text },
      onImport: imported,
      onClose: vi.fn(),
    }),
  );
  await screen.findByText(/2 entities · 20.000 × 16.000 mm/);
  expect(
    screen.getByRole('img', { name: 'DXF preview' }).querySelectorAll('[fill-rule="evenodd"]'),
  ).toHaveLength(1);
  expect((screen.getByText('Download simplified DXF') as HTMLButtonElement).disabled).toBe(true);
  expect(imported).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('Marks', { exact: true }));
  fireEvent.click(screen.getByText('Preview simplified DXF'));
  await screen.findByText(/1 entities · 20.000 × 16.000 mm/);
  fireEvent.click(screen.getByText('Add material as new layer'));
  await waitFor(() => expect(imported).toHaveBeenCalledOnce());
  expect(imported.mock.calls[0]?.[0].areaMm2).toBeCloseTo(320 - 21 * Math.PI, 9);
  expect(imported.mock.calls[0]?.[0].holes).toBe(1);
});
it('imports selected circles as openings while strict touching-boundary admission still fails', async () => {
  const imported = vi.fn((_geometry: GeometryDocument, _name: string) => true);
  render(createElement(DxfSimplifyDialog, { onClose: vi.fn(), onImport: imported }));
  await load();
  fireEvent.click(screen.getByLabelText('Merge touching outer boundaries for material'));
  fireEvent.click(screen.getByText('Preview simplified DXF'));
  await screen.findByText(/8 entities ·/);
  fireEvent.click(screen.getByText('Add material as new layer'));
  await screen.findByText(/boundaries cross or touch/);
  expect(screen.getByRole('alert').textContent).toContain('Add DXF material as new layer failed');
  expect(screen.getByRole('alert').textContent).toContain('Error:');
  expect(screen.getByText(/8 entities ·/)).toBeTruthy();
  expect((screen.getByText('Download simplified DXF') as HTMLButtonElement).disabled).toBe(false);
  expect(imported).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('LWPOLYLINE (4)'));
  fireEvent.change(screen.getByLabelText('DXF boundary interpretation'), {
    target: { value: 'openings' },
  });
  fireEvent.click(screen.getByText('Preview simplified DXF'));
  await screen.findByText(/4 entities ·/);
  await act(async () => fireEvent.click(screen.getByText('Add material as new layer')));
  await waitFor(() => expect(imported).toHaveBeenCalled());
  const geometry = imported.mock.calls[0]?.[0] as unknown as {
    areaMm2: number;
    components: number;
  };
  expect(geometry.areaMm2).toBeCloseTo(Math.PI, 8);
  expect(geometry.components).toBe(4);
});

it('reviews references and requires explicit exclusion of off-plane supplier entities', async () => {
  const text = readFileSync('tests/fixtures/dxf-supplier/annotated-mm.dxf', 'utf8');
  const imported = vi.fn((_geometry: GeometryDocument, _name: string) => true);
  render(
    createElement(DxfSimplifyDialog, {
      initialFile: { name: 'supplier.dxf', size: text.length, text: async () => text },
      onClose: vi.fn(),
      onImport: imported,
    }),
  );
  await screen.findByText(/Exclude or resolve the 2 unsupported/);
  expect(screen.getByLabelText(/CIRCLE #5D.*unsupported.*tilted/)).toBeTruthy();
  expect(screen.getByLabelText(/HATCH #5F.*reference/)).toBeTruthy();
  expect(screen.getByRole('img', { name: 'DXF preview' }).textContent).toContain('Tooling datum');
  expect((screen.getByText('Download simplified DXF') as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByText('Add material as new layer') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByLabelText('Reject', { exact: true }));
  fireEvent.click(screen.getByLabelText('Cut', { exact: true }));
  fireEvent.click(screen.getByLabelText(/CIRCLE #44.*material/));
  fireEvent.click(screen.getByText('Preview simplified DXF'));
  await screen.findByText(/4 entities ·/);
  expect(imported).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Add material as new layer'));
  await waitFor(() => expect(imported).toHaveBeenCalledOnce());
  const geometry = imported.mock.calls[0]?.[0];
  expect(geometry?.areaMm2).toBeCloseTo(12 + 2 * Math.PI, 8);
  expect(geometry?.components).toBe(2);
});

it('previews the explicit outside perimeter without consuming independent circles', async () => {
  render(createElement(DxfSimplifyDialog, { onClose: vi.fn(), onImport: vi.fn(() => true) }));
  await load();
  fireEvent.click(screen.getByLabelText('Outside perimeter of selected polylines'));
  fireEvent.click(screen.getByText('Preview simplified DXF'));
  await screen.findByText(/5 entities · 6.000 × 8.000/);
});

it('discards a late Worker preview after units change', async () => {
  render(createElement(DxfSimplifyDialog, { onClose: vi.fn(), onImport: vi.fn(() => true) }));
  await load();
  delayed.hold = true;
  fireEvent.click(screen.getByText('Preview simplified DXF'));
  await waitFor(() => expect(delayed.release).not.toBeNull());
  fireEvent.change(screen.getByLabelText('DXF drawing units'), { target: { value: 'in' } });
  await act(async () => delayed.release?.());
  expect(screen.queryByText(/8 entities ·/)).toBeNull();
  expect((screen.getByText('Download simplified DXF') as HTMLButtonElement).disabled).toBe(true);
});

it('opens a routed DXF with an immediate preview and an explicit circle-only import', async () => {
  const text = readFileSync('tests/fixtures/dxf-simplification/grid.dxf', 'utf8');
  const imported = vi.fn((_geometry: GeometryDocument, _name: string) => true);
  render(
    createElement(DxfSimplifyDialog, {
      initialFile: { name: 'grid.dxf', size: text.length, text: async () => text },
      onClose: vi.fn(),
      onImport: imported,
    }),
  );
  await screen.findByText(/8 entities · 6.000 × 8.000/);
  fireEvent.click(screen.getByText('Add circles as openings'));
  await waitFor(() => expect(imported).toHaveBeenCalledTimes(1));
  expect(imported.mock.calls[0]?.[0].areaMm2).toBeCloseTo(Math.PI, 8);
  expect(imported.mock.calls[0]?.[0].components).toBe(4);
});
it('accepts a DXF dropped inside the dialog and rejects mixed drops without discarding the preview', async () => {
  render(createElement(DxfSimplifyDialog, { onClose: vi.fn(), onImport: vi.fn(() => true) }));
  const text = readFileSync('tests/fixtures/dxf-simplification/grid.dxf', 'utf8');
  const file = new File([text], 'grid.dxf');
  Object.defineProperty(file, 'text', { value: async () => text });
  fireEvent.drop(screen.getByRole('dialog'), { dataTransfer: { files: [file], types: ['Files'] } });
  await screen.findByText(/8 entities · 6.000 × 8.000/);
  fireEvent.drop(screen.getByRole('dialog'), {
    dataTransfer: { files: [file, file], types: ['Files'] },
  });
  await screen.findByText('Drop one DXF file at a time.');
  expect(screen.getByText(/8 entities · 6.000 × 8.000/)).toBeTruthy();
});

it('requires an explicit preview when the source has no physical units', async () => {
  // Unitless input must not be automatically interpreted as millimetres by the provisional preview.
  const text = '0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n10\n0\n20\n0\n40\n1\n0\nENDSEC\n0\nEOF\n';
  render(
    createElement(DxfSimplifyDialog, {
      initialFile: { name: 'unitless.dxf', size: text.length, text: async () => text },
      onClose: vi.fn(),
      onImport: vi.fn(() => true),
      onGerberImport: vi.fn(async () => {}),
    }),
  );
  await screen.findByText('Choose drawing units, then preview.');
  expect((screen.getByText('Download simplified DXF') as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByText('Import as Gerber') as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByText('Add material as new layer') as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByText('Add circles as openings') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText('Preview simplified DXF'));
  await screen.findByText(/1 entities · 2.000 × 2.000/);
  await waitFor(() =>
    expect((screen.getByText('Import as Gerber') as HTMLButtonElement).disabled).toBe(false),
  );
});

// The primary action must admit adjacent plates while retaining each strictly internal cutout.
it('adds merged material through the primary action', async () => {
  const imported = vi.fn((_geometry: GeometryDocument, _name: string) => true);
  const close = vi.fn();
  render(createElement(DxfSimplifyDialog, { onClose: close, onImport: imported }));
  await load();
  fireEvent.click(screen.getByText('Add material as new layer'));
  await waitFor(() => expect(imported).toHaveBeenCalledTimes(1));
  expect(imported.mock.calls[0]?.[0].areaMm2).toBeCloseTo(48 - Math.PI, 5);
  expect(imported.mock.calls[0]?.[0].holes).toBe(4);
  expect(close).toHaveBeenCalledTimes(1);
});
it('keeps workspace refusal visible with the preview and allows retry', async () => {
  const imported = vi.fn(() => false);
  const close = vi.fn();
  render(createElement(DxfSimplifyDialog, { onClose: close, onImport: imported }));
  await load();
  fireEvent.click(screen.getByText('Add material as new layer'));
  await screen.findByRole('alert');
  expect(screen.getByRole('alert').textContent).toContain('workspace refused');
  expect(screen.getByText(/8 entities ·/)).toBeTruthy();
  expect(close).not.toHaveBeenCalled();
  await waitFor(() =>
    expect((screen.getByText('Add material as new layer') as HTMLButtonElement).disabled).toBe(
      false,
    ),
  );
  expect(screen.getByRole('alert').textContent).toContain('layer limit');
});
it('retains the technical reason when reading fails', async () => {
  render(
    createElement(DxfSimplifyDialog, {
      initialFile: { name: 'invalid.dxf', size: 2, text: async () => '0' },
      onClose: vi.fn(),
      onImport: vi.fn(() => true),
    }),
  );
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('Read and preview DXF failed');
  expect(alert.textContent).toContain('Error: DXF requires complete group-code/value pairs.');
  expect(screen.getByRole('dialog').hasAttribute('open')).toBe(true);
});
