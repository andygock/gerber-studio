// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolveShapes, selectionItems } from '@gerber-studio/geometry';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LibraryPanel } from '../../apps/web/library/LibraryPanel';
import { currentRevision, emptyLibrary, libraryGeometry } from '../../apps/web/library/model';
import { loadLibrary, saveLibrary } from '../../apps/web/library/repository';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

vi.mock('../../apps/web/library/LibraryPreview', () => ({ LibraryPreview: () => null }));
vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn(async (job) => executeReplacementJob(job)),
}));
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  vi.stubGlobal('indexedDB', new IDBFactory());
});
afterEach(cleanup);
it('saves named and annotated matching rules using an inline form without browser prompts', async () => {
  const material = libraryGeometry(
    resolveShapes([{ kind: 'rectangle', centre: { x: 0, y: 0 }, width: 2, height: 1 }]),
  );
  const revision = {
    id: 'revision',
    name: 'Replacement',
    notes: '',
    tags: [],
    created: new Date().toISOString(),
    geometry: material,
    anchor: { x: 0, y: 0 },
  };
  const state = await loadLibrary();
  await saveLibrary(state, {
    ...emptyLibrary(),
    entries: [{ id: 'entry', current: revision.id, revisions: [revision] }],
  });
  render(
    createElement(LibraryPanel, {
      layer: { geometry: material } as never,
      ids: selectionItems(material).map((i) => i.id),
    }),
  );
  await waitFor(() => expect(screen.getByRole('button', { name: /Replacement/ })).toBeTruthy());
  fireEvent.click(screen.getByRole('button', { name: /Replacement/ }));
  fireEvent.click(screen.getByText('Save source matching rule'));
  fireEvent.click(screen.getByText('Save matching rule'));
  fireEvent.change(screen.getByLabelText('Rule name'), {
    target: { value: 'Connector conversion' },
  });
  fireEvent.change(screen.getByLabelText('Rule notes'), { target: { value: 'Fine pitch only' } });
  fireEvent.click(screen.getByText('Save rule', { exact: true }));
  await waitFor(() => expect(screen.getByText('Rule saved locally.')).toBeTruthy());
  expect((await loadLibrary()).rules[0]?.notes).toBe('Fine pitch only');
  expect(screen.queryByText(/Library changed elsewhere/)).toBeNull();
});

// Import through the panel and actual format readers, then reload the repository rather than trusting UI text.
it('captures selected positive DXF openings into a self-contained library entry', async () => {
  render(createElement(LibraryPanel, { layer: null, ids: [] }));
  await waitFor(() =>
    expect((screen.getByText('Import shape…') as HTMLButtonElement).disabled).toBe(false),
  );
  const text = readFileSync('tests/fixtures/dxf-simplification/grid.dxf', 'utf8');
  await act(async () =>
    fireEvent.change(screen.getByLabelText('Import library shape'), {
      target: { files: [{ name: 'grid.dxf', size: text.length, text: async () => text }] },
    }),
  );
  await screen.findByText('Confirm shape import');
  fireEvent.click(screen.getByLabelText('LWPOLYLINE (4)'));
  fireEvent.change(screen.getByLabelText('DXF boundary interpretation'), {
    target: { value: 'openings' },
  });
  fireEvent.click(screen.getByText('Confirm shape import'));
  await screen.findByText('Save shape');
  fireEvent.click(screen.getByText('Save shape'));
  await screen.findByText('Shape saved locally.');
  const entry = (await loadLibrary()).entries[0];
  if (!entry) throw new Error('Missing saved entry');
  expect(currentRevision(entry).geometry.areaMm2).toBeCloseTo(Math.PI, 8);
  expect(currentRevision(entry).geometry.components).toBe(4);
});
it.each([
  ['pad.gbr', () => readFileSync('tests/fixtures/gerber/f001-circle-flash.gbr', 'utf8'), Math.PI],
  [
    'pad.svg',
    () =>
      '<svg xmlns="http://www.w3.org/2000/svg" width="4mm" height="2mm" viewBox="0 0 4 2"><rect width="4" height="2"/></svg>',
    8,
  ],
  ['pad.dxf', () => readFileSync('tests/fixtures/stencil/windows.dxf', 'utf8'), 48],
])(
  'imports %s, saves names/notes and searches metadata after reload',
  async (filename, source, area) => {
    render(createElement(LibraryPanel, { layer: null, ids: [] }));
    await waitFor(() =>
      expect((screen.getByText('Import shape…') as HTMLButtonElement).disabled).toBe(false),
    );
    const text = source();
    await act(async () =>
      fireEvent.change(screen.getByLabelText('Import library shape'), {
        target: { files: [{ name: filename, size: text.length, text: async () => text }] },
      }),
    );
    if (filename.endsWith('.dxf')) {
      await waitFor(() => expect(screen.getByText('Confirm shape import')).toBeTruthy());
      fireEvent.click(screen.getByText('Confirm shape import'));
    }
    await waitFor(() => expect(screen.getByText('Save shape')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Connector aperture' } });
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Fine pitch fixture' } });
    fireEvent.click(screen.getByText('Save shape'));
    await waitFor(() => expect(screen.getByText('Shape saved locally.')).toBeTruthy());
    const state = await loadLibrary(),
      entry = state.entries[0];
    if (!entry) throw new Error('Missing persisted entry');
    expect(currentRevision(entry).geometry.areaMm2).toBeCloseTo(area, 8);
    expect(currentRevision(entry).notes).toBe('Fine pitch fixture');
    fireEvent.change(screen.getByPlaceholderText('Name, notes or tags'), {
      target: { value: 'fine connector' },
    });
    expect(screen.getByText('1 / 1 shapes')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Name, notes or tags'), {
      target: { value: 'unrelated' },
    });
    expect(screen.getByText('0 / 1 shapes')).toBeTruthy();
  },
);

// The dock hides tools rather than unmounting them; reopening must preserve the working catalogue position.
it('opens a modal workspace and retains search and selection when returning to artwork', async () => {
  const geometry = resolveShapes([{ kind: 'circle', centre: { x: 0, y: 0 }, radius: 1 }]);
  const initial = await loadLibrary();
  const revision = {
    id: 'rev',
    name: 'Retained pad',
    notes: '',
    tags: [],
    created: '2026-10-17',
    geometry,
    anchor: { x: 0, y: 0 },
  };
  await saveLibrary(initial, {
    ...initial,
    entries: [{ id: 'pad', current: 'rev', revisions: [revision] }],
  });
  const onReturn = vi.fn();
  const view = render(
    createElement(LibraryPanel, { layer: null, ids: [], active: false, onReturn }),
  );
  await screen.findByText('Retained pad');
  expect(screen.queryByRole('dialog')).toBeNull();
  view.rerender(createElement(LibraryPanel, { layer: null, ids: [], active: true, onReturn }));
  expect(screen.getByRole('dialog', { name: 'Aperture library' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Retained pad/ }));
  fireEvent.change(screen.getByPlaceholderText('Name, notes or tags'), {
    target: { value: 'retained' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Return to artwork' }));
  expect(onReturn).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Open library manager' }));
  expect((screen.getByPlaceholderText('Name, notes or tags') as HTMLInputElement).value).toBe(
    'retained',
  );
  expect(screen.getByRole('button', { name: /Retained pad/ }).getAttribute('aria-pressed')).toBe(
    'true',
  );
});
