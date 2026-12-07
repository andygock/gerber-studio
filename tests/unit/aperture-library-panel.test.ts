// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolveShapes, selectionItems } from '@gerber-studio/geometry';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { createElement } from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { LibraryPanel } from '../../apps/web/library/LibraryPanel';
import { currentRevision, emptyLibrary, libraryGeometry } from '../../apps/web/library/model';
import { loadLibrary, saveLibrary } from '../../apps/web/library/repository';
import type { LibraryJob } from '../../apps/web/library/worker';
import { runReplacementJob } from '../../apps/web/workers/replacement';
import { initialiseSvgWasm } from '../svg-wasm-setup';

beforeAll(initialiseSvgWasm);

vi.mock('../../apps/web/library/LibraryPreview', () => ({ LibraryPreview: () => null }));
vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn((job) => runReplacementJob(job)),
}));
vi.mock('../../apps/web/library/worker', async () => {
  const { encodeLibrary, decodeLibrary } = await import('../../apps/web/library/codec');
  return {
    libraryInWorker: async (job: LibraryJob) => {
      if (job.kind === 'decode') return decodeLibrary(job.bytes);
      if (job.kind === 'encode') return encodeLibrary(job.library);
      throw new Error('Unexpected matching job in library manager test');
    },
  };
});
beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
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
      matchingTolerance: '0.03',
    }),
  );
  fireEvent.click(await screen.findByRole('button', { name: /^Replacement/, pressed: false }));
  fireEvent.click(screen.getByText('Save source matching rule'));
  expect(
    screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Rule tolerance (mm)' }).value,
  ).toBe('0.03');
  fireEvent.click(screen.getByText('Save matching rule'));
  fireEvent.change(screen.getByLabelText('Rule name'), {
    target: { value: 'Connector conversion' },
  });
  fireEvent.change(screen.getByLabelText('Rule notes'), { target: { value: 'Fine pitch only' } });
  fireEvent.click(screen.getByText('Save rule', { exact: true }));
  await waitFor(() => expect(screen.getByText('Rule saved locally.')).toBeTruthy());
  expect((await loadLibrary()).rules[0]?.notes).toBe('Fine pitch only');
  expect((await loadLibrary()).rules[0]?.toleranceMm).toBe(0.03);
  expect(screen.queryByText(/Library changed elsewhere/)).toBeNull();
});

it('edits and reuses a saved geometry rule at 0.02 mm', async () => {
  const geometry = libraryGeometry(
    resolveShapes([{ kind: 'circle', centre: { x: 0, y: 0 }, radius: 1 }]),
  );
  const revision = {
    id: 'revision',
    name: 'Replacement',
    notes: '',
    tags: [],
    created: '2026-11-25T00:00:00Z',
    geometry,
    anchor: { x: 0, y: 0 },
  };
  const rule = {
    id: 'rule',
    name: 'Stencil rule',
    notes: '',
    entryId: 'entry',
    revisionId: revision.id,
    source: geometry,
    toleranceMm: 0.005,
  };
  await saveLibrary(await loadLibrary(), {
    ...emptyLibrary(),
    entries: [{ id: 'entry', current: revision.id, revisions: [revision] }],
    rules: [rule],
  });
  const onRule = vi.fn();
  render(createElement(LibraryPanel, { layer: { geometry } as never, ids: [], onRule }));
  fireEvent.click(await screen.findByRole('tab', { name: 'Rules' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Edit rule' }));
  const tolerance = screen.getByRole<HTMLInputElement>('spinbutton', {
    name: 'Rule tolerance (mm)',
  });
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save rule' });
  expect(tolerance.value).toBe('0.005');
  fireEvent.change(tolerance, { target: { value: '' } });
  expect(save.disabled).toBe(true);
  fireEvent.change(tolerance, { target: { value: '0.02' } });
  expect(tolerance.checkValidity()).toBe(true);
  fireEvent.click(save);
  await screen.findByText('Geometry matching · 0.02 mm', { exact: false });
  expect((await loadLibrary()).rules).toEqual([{ ...rule, toleranceMm: 0.02 }]);
  fireEvent.click(screen.getByRole('button', { name: 'Find source matches' }));
  expect(onRule).toHaveBeenCalledExactlyOnceWith({ ...rule, toleranceMm: 0.02 }, revision);
});

it('shows every rule comparison with its pinned revision and independent visibility controls', async () => {
  const material = (width: number) =>
    libraryGeometry(
      resolveShapes([{ kind: 'rectangle', centre: { x: 0, y: 0 }, width, height: 1 }]),
    );
  const pinned = {
    id: 'pinned',
    name: 'Original replacement',
    notes: '',
    tags: [],
    created: '2026-11-24T00:00:00Z',
    geometry: material(2),
    anchor: { x: 0, y: 0 },
  };
  const current = { ...pinned, id: 'current', name: 'New replacement', geometry: material(3) };
  const rule = {
    id: 'first',
    name: 'First rule',
    notes: '',
    entryId: 'entry',
    revisionId: pinned.id,
    source: material(4),
    toleranceMm: 0.005,
  };
  await saveLibrary(await loadLibrary(), {
    ...emptyLibrary(),
    entries: [{ id: 'entry', current: current.id, revisions: [pinned, current] }],
    rules: [rule, { ...rule, id: 'second', name: 'Second rule', revisionId: current.id }],
  });
  render(createElement(LibraryPanel, { layer: null, ids: [] }));
  fireEvent.click(await screen.findByRole('tab', { name: 'Rules' }));
  const first = await screen.findByRole('region', { name: 'Pattern comparison for First rule' });
  const second = screen.getByRole('region', { name: 'Pattern comparison for Second rule' });
  expect(within(first).getByText('4 × 1 mm · 1 opening')).toBeTruthy();
  expect(within(first).getByText('2 × 1 mm · 1 opening')).toBeTruthy();
  expect(within(second).getByText('3 × 1 mm · 1 opening')).toBeTruthy();
  expect(screen.getAllByRole('img', { name: /pattern comparison/ })).toHaveLength(2);
  fireEvent.click(within(first).getByRole('checkbox', { name: 'Source pattern', checked: true }));
  expect(
    within(first).getByRole('checkbox', { name: 'Source pattern', checked: false }),
  ).toBeTruthy();
  expect(
    within(second).getByRole('checkbox', { name: 'Source pattern', checked: true }),
  ).toBeTruthy();
});

it('confirms rule deletion with Enter and unlocks its pinned shape', async () => {
  const geometry = libraryGeometry(
    resolveShapes([{ kind: 'circle', centre: { x: 0, y: 0 }, radius: 1 }]),
  );
  const revision = {
    id: 'revision',
    name: 'Pinned shape',
    notes: '',
    tags: [],
    created: '2026-11-28T00:00:00Z',
    geometry,
    anchor: { x: 0, y: 0 },
  };
  const rule = {
    id: 'rule',
    name: 'Pinned rule',
    notes: '',
    entryId: 'entry',
    revisionId: revision.id,
    source: geometry,
    toleranceMm: 0.005,
  };
  await saveLibrary(await loadLibrary(), {
    ...emptyLibrary(),
    entries: [{ id: 'entry', current: revision.id, revisions: [revision] }],
    rules: [rule, { ...rule, id: 'second', name: 'Second rule' }],
  });
  render(createElement(LibraryPanel, { layer: null, ids: [] }));
  const shapeDelete = await screen.findByRole<HTMLButtonElement>('button', {
    name: 'Delete shape Pinned shape',
  });
  expect(shapeDelete.disabled).toBe(true);
  fireEvent.keyDown(screen.getByRole('button', { name: /^Pinned shape/, pressed: false }), {
    key: 'Delete',
    shiftKey: true,
  });
  expect(screen.queryByRole('alertdialog')).toBeNull();

  fireEvent.click(screen.getByRole('tab', { name: 'Rules' }));
  const ruleDelete = screen.getByRole('button', { name: 'Delete rule Pinned rule' });
  fireEvent.click(ruleDelete);
  const confirmation = screen.getByRole('alertdialog', { name: 'Delete rule?' });
  const confirm = within(confirmation).getByRole('button', { name: 'Delete rule' });
  expect(document.activeElement).toBe(confirm);
  fireEvent.keyDown(confirm, { key: 'Enter' });
  await waitFor(() => expect(ruleDelete.isConnected).toBe(false));
  expect((await loadLibrary()).rules.map((item) => item.id)).toEqual(['second']);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Delete rule Second rule' }), {
    key: 'Delete',
    shiftKey: true,
  });
  expect(screen.queryByRole('alertdialog')).toBeNull();
  await waitFor(async () => expect((await loadLibrary()).rules).toEqual([]));
  expect((await loadLibrary()).entries).toHaveLength(1);
  fireEvent.click(screen.getByRole('tab', { name: 'Shapes' }));
  await waitFor(() => expect(shapeDelete.disabled).toBe(false));
});

it('cancels or confirms a shape row deletion and supports Shift+Delete on a focused shape', async () => {
  const geometry = libraryGeometry(
    resolveShapes([{ kind: 'circle', centre: { x: 0, y: 0 }, radius: 1 }]),
  );
  const revision = {
    id: 'revision',
    name: 'First shape',
    notes: '',
    tags: [],
    created: '2026-11-28T00:00:00Z',
    geometry,
    anchor: { x: 0, y: 0 },
  };
  await saveLibrary(await loadLibrary(), {
    ...emptyLibrary(),
    entries: [
      { id: 'first', current: revision.id, revisions: [revision] },
      {
        id: 'second',
        current: 'second-revision',
        revisions: [{ ...revision, id: 'second-revision', name: 'Second shape' }],
      },
    ],
  });
  render(createElement(LibraryPanel, { layer: null, ids: [] }));
  const workspace = screen.getByRole('dialog', { name: 'Aperture library' });
  const glyph = await screen.findByRole('button', { name: 'Delete shape First shape' });
  fireEvent.click(glyph);
  const confirmation = screen.getByRole('alertdialog', { name: 'Delete shape?' });
  fireEvent(confirmation, new Event('cancel', { bubbles: true, cancelable: true }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(workspace.hasAttribute('open')).toBe(true);
  expect((await loadLibrary()).entries).toHaveLength(2);
  fireEvent.click(glyph);
  fireEvent.click(
    within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete shape' }),
  );
  await waitFor(() => expect(glyph.isConnected).toBe(false));
  expect((await loadLibrary()).entries.map((entry) => entry.id)).toEqual(['second']);

  const second = screen.getByRole('button', { name: /^Second shape/, pressed: false });
  second.focus();
  fireEvent.keyDown(second, { key: 'Delete' });
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
  fireEvent.keyDown(second, { key: 'Delete', shiftKey: true });
  expect(screen.queryByRole('alertdialog')).toBeNull();
  await waitFor(() => expect(second.isConnected).toBe(false));
  expect((await loadLibrary()).entries).toEqual([]);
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
  await waitFor(() =>
    expect((screen.getByText('Confirm shape import') as HTMLButtonElement).disabled).toBe(false),
  );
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
      await waitFor(() =>
        expect((screen.getByText('Confirm shape import') as HTMLButtonElement).disabled).toBe(
          false,
        ),
      );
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
    expect(currentRevision(entry).geometry.areaMm2).toBeCloseTo(
      area,
      filename.endsWith('.svg') ? 5 : 8,
    );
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
  fireEvent.click(screen.getByRole('button', { name: /^Retained pad/, pressed: false }));
  fireEvent.change(screen.getByPlaceholderText('Name, notes or tags'), {
    target: { value: 'retained' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Return to artwork' }));
  expect(onReturn).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Open library manager' }));
  expect((screen.getByPlaceholderText('Name, notes or tags') as HTMLInputElement).value).toBe(
    'retained',
  );
  expect(
    screen
      .getByRole('button', { name: /^Retained pad/, pressed: true })
      .getAttribute('aria-pressed'),
  ).toBe('true');
});

async function catalogue() {
  const initial = await loadLibrary();
  const entries = [
    ['Alpha', 10, 'stencil'],
    ['Beta', 2, 'connector'],
    ['Gamma', 3, 'stencil'],
  ].map(([name, width, tag], index) => {
    const geometry = resolveShapes([
      { kind: 'rectangle', centre: { x: 0, y: 0 }, width: Number(width), height: 1 },
    ]);
    const revision = {
      id: `rev-${index}`,
      name: String(name),
      notes: '',
      tags: [String(tag)],
      created: '2026-10-17',
      geometry,
      anchor: { x: 0, y: 0 },
    };
    return { id: `entry-${index}`, current: revision.id, revisions: [revision] };
  });
  await saveLibrary(initial, { ...initial, entries });
}
it('filters tags, sorts physical sizes numerically and separates backup from shape browsing', async () => {
  await catalogue();
  render(createElement(LibraryPanel, { layer: null, ids: [] }));
  await screen.findByRole('button', { name: /^Alpha/ });
  fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'width' } });
  const browser = within(screen.getByRole('navigation', { name: 'Library shapes' }));
  expect(
    browser
      .getAllByRole('button', { pressed: false })
      .map((button) => button.querySelector('strong')?.textContent),
  ).toEqual(['Beta', 'Gamma', 'Alpha']);
  fireEvent.change(screen.getByLabelText('Tag'), { target: { value: 'stencil' } });
  expect(screen.getByText('2 / 3 shapes')).toBeTruthy();
  expect(browser.queryByRole('button', { name: /Beta/ })).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Backup' }));
  expect(screen.getByRole('button', { name: 'Export library' })).toBeTruthy();
  expect(screen.queryByRole('navigation', { name: 'Library shapes' })).toBeNull();
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Backup' }), { key: 'Home' });
  expect(screen.getByRole('tab', { name: 'Shapes' }).getAttribute('aria-selected')).toBe('true');
  expect((screen.getByLabelText('Tag') as HTMLSelectElement).value).toBe('stencil');
});
it('protects edited drafts on selection changes and keeps them when returning to artwork', async () => {
  await catalogue();
  render(createElement(LibraryPanel, { layer: null, ids: [] }));
  fireEvent.click(await screen.findByRole('button', { name: /^Alpha/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit details' }));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Unsaved name' } });
  const beforeUnload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(beforeUnload);
  expect(beforeUnload.defaultPrevented).toBe(true);
  fireEvent.keyDown(screen.getByRole('button', { name: /^Beta/ }), {
    key: 'Delete',
    shiftKey: true,
  });
  expect(screen.getByRole('alert').textContent).toContain('Discard the unsaved draft');
  expect(screen.queryByRole('alertdialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
  expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Unsaved name');
  fireEvent.click(screen.getByRole('button', { name: 'Return to artwork' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open library manager' }));
  expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Unsaved name');
  fireEvent.click(screen.getByRole('button', { name: /^Beta/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Discard draft and continue' }));
  expect(screen.queryByLabelText('Name')).toBeNull();
  expect(screen.getByRole('button', { name: /^Beta/, pressed: true })).toBeTruthy();
  const persisted = (await loadLibrary()).entries[0];
  if (!persisted) throw new Error('Missing saved entry');
  expect(currentRevision(persisted).name).toBe('Alpha');
});
it('saves from the fixed footer and reveals a newly saved shape hidden by the previous filters', async () => {
  await catalogue();
  render(createElement(LibraryPanel, { layer: null, ids: [] }));
  await screen.findByRole('button', { name: /^Alpha/ });
  fireEvent.change(screen.getByPlaceholderText('Name, notes or tags'), {
    target: { value: 'missing' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'New shape' }));
  fireEvent.click(screen.getByRole('button', { name: 'Create shape' }));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'New circle' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save shape' }));
  await screen.findByText('Shape saved locally.');
  expect(screen.getByRole('button', { name: /^New circle/, pressed: true })).toBeTruthy();
  expect((await loadLibrary()).entries).toHaveLength(4);
});

it('requires explicit units for a headerless DXF before review and fixed-footer confirmation', async () => {
  render(createElement(LibraryPanel, { layer: null, ids: [] }));
  await waitFor(() =>
    expect((screen.getByText('Import shape…') as HTMLButtonElement).disabled).toBe(false),
  );
  // Preserve entity data while removing the only recognised unit header hint.
  const text = readFileSync('tests/fixtures/stencil/windows.dxf', 'utf8').replace(
    '$INSUNITS',
    '$IGNOREDUNITS',
  );
  await act(async () =>
    fireEvent.change(screen.getByLabelText('Import library shape'), {
      target: { files: [{ name: 'unknown.dxf', size: text.length, text: async () => text }] },
    }),
  );
  await screen.findByText('Choose drawing units to preview this DXF.');
  expect((screen.getByText('Confirm shape import') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Drawing units'), { target: { value: 'mm' } });
  await waitFor(() =>
    expect((screen.getByText('Confirm shape import') as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.click(screen.getByText('Confirm shape import'));
  fireEvent.click(screen.getByText('Save shape'));
  await screen.findByText('Shape saved locally.');
  const entry = (await loadLibrary()).entries[0];
  if (!entry) throw new Error('Missing imported shape');
  expect(currentRevision(entry).geometry.areaMm2).toBeCloseTo(48, 8);
});

// The independently authored v1 archive is decoded normally; viewing/cancelling review must not publish it.
it('reviews restore contents atomically and resets conflict confirmation for each archive', async () => {
  render(createElement(LibraryPanel, { layer: null, ids: [] }));
  await waitFor(() =>
    expect((screen.getByText('Import shape…') as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Backup' }));
  const bytes = Uint8Array.from(readFileSync('tests/fixtures/aperture-library/v1-library.gsaplib'));
  const input = screen.getByLabelText('Restore aperture library');
  const open = async () => {
    await act(async () =>
      fireEvent.change(input, {
        target: {
          files: [
            {
              name: 'reference.gsaplib',
              size: bytes.length,
              arrayBuffer: async () => bytes.buffer,
            },
          ],
        },
      }),
    );
    await screen.findByRole('region', { name: 'Incoming library shapes' });
  };
  await open();
  expect((await loadLibrary()).entries).toHaveLength(0);
  fireEvent.change(screen.getByLabelText('Conflicting entries'), { target: { value: 'replace' } });
  expect((screen.getByText('Confirm library import') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(
    screen.getByLabelText('Replace existing conflicting entries; keep pinned dependencies valid'),
  );
  fireEvent.click(screen.getByText('Cancel import'));
  expect((await loadLibrary()).entries).toHaveLength(0);
  await open();
  expect((screen.getByLabelText('Conflicting entries') as HTMLSelectElement).value).toBe('skip');
  fireEvent.click(screen.getByText('Confirm library import'));
  await screen.findByText('Library imported.');
  const state = await loadLibrary();
  expect(state.entries).toHaveLength(1);
  const entry = state.entries[0];
  if (!entry) throw new Error('Missing restored entry');
  expect(currentRevision(entry).geometry.areaMm2).toBeCloseTo(Math.PI, 12);
});
