// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LibraryPanel } from '../../apps/web/library/LibraryPanel';
import { currentRevision } from '../../apps/web/library/model';
import { loadLibrary } from '../../apps/web/library/repository';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

vi.mock('../../apps/web/artwork/PatternPreview', () => ({ PatternPreview: () => null }));
vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn(async (job) => executeReplacementJob(job)),
}));
beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});
afterEach(cleanup);

// Import through the panel and actual format readers, then reload the repository rather than trusting UI text.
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
