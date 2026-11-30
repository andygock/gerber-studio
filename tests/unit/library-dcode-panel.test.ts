// @vitest-environment jsdom
import { resolveShapes } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { DcodeReplacementPanel } from '../../apps/web/library/DcodeReplacementPanel';
import { loadLibrary, saveLibrary } from '../../apps/web/library/repository';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn(async (job) => executeReplacementJob(job)),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('reviews individual flashes and publishes an adjustable self-contained D-code operation', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const source = '%FSLAX26Y26*%\n%MOMM*%\n%ADD10R,4X2*%\nD10*\nX0Y0D03*\nX2000000Y0D03*\nM02*';
  const geometry = interpretGerber(source).geometry;
  if (!geometry) throw new Error('Missing geometry');
  const pattern = resolveShapes([
    { kind: 'rectangle', centre: { x: 0, y: 0 }, width: 2, height: 2 },
  ]);
  const initial = await loadLibrary();
  await saveLibrary(initial, {
    ...initial,
    entries: [
      {
        id: 'entry',
        current: 'revision',
        revisions: [
          {
            id: 'revision',
            name: 'Square',
            notes: '',
            tags: [],
            created: new Date().toISOString(),
            geometry: pattern,
            anchor: { x: 0, y: 0 },
          },
        ],
      },
    ],
  });
  const apply = vi.fn(async (_id: string, _owner: typeof geometry, _operation: unknown) => true);
  render(
    createElement(DcodeReplacementPanel, {
      layer: { id: 'target', displayName: 'Top', source, geometry } as never,
      revision: {
        id: 'revision',
        name: 'Square',
        notes: '',
        tags: [],
        created: new Date().toISOString(),
        geometry: pattern,
        anchor: { x: 0, y: 0 },
      },
      operation: null,
      editing: { disabled: false, onAction: vi.fn(), onReplacement: apply },
      onOverlay: vi.fn(),
      onClose: vi.fn(),
    }),
  );
  fireEvent.click(screen.getByText('Replace by D-code'));
  fireEvent.click(screen.getByText('Save D-code rule'));
  fireEvent.change(screen.getByLabelText('Rule name'), { target: { value: 'D-code mapping' } });
  fireEvent.click(screen.getByText('Save rule', { exact: true }));
  await waitFor(() =>
    expect(
      screen.getByText(
        'D-code rule saved. Review the target layer/definition each time it is used.',
      ),
    ).toBeTruthy(),
  );
  expect((await loadLibrary()).rules[0]?.dcode?.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  const occurrence = screen.getByLabelText('#2 · 2.000, 0.000 mm');
  const preview = screen.getByText('Preview D-code replacement');
  expect(
    preview.compareDocumentPosition(occurrence) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.click(occurrence);
  fireEvent.click(preview);
  await waitFor(() =>
    expect(screen.getByText('1 flashes · resulting area 10.000000 mm²')).toBeTruthy(),
  );
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  expect(screen.getByRole('button', { name: 'Save target shape' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Save target with source shapes' }));
  const capture = within(screen.getByRole('dialog', { name: 'Save target with source shapes' }));
  fireEvent.change(capture.getByLabelText('Shape name'), { target: { value: 'D-code square' } });
  fireEvent.click(capture.getByRole('button', { name: 'Save to Library' }));
  await screen.findByText('Shape and source matching rule saved to Library.');
  const library = await loadLibrary();
  const rule = library.rules.find(({ name }) => name === 'D-code square');
  expect(rule?.dcode).toEqual(library.rules[0]?.dcode);
  expect(rule?.source.areaMm2).toBe(8);
  expect(library.entries.find(({ id }) => id === rule?.entryId)?.revisions[0]).toMatchObject({
    id: rule?.revisionId,
    geometry: { areaMm2: 4 },
    anchor: { x: 0, y: 0 },
  });
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Apply D-code replacement'));
  await waitFor(() => expect(apply).toHaveBeenCalled());
  const operation = apply.mock.calls[0]?.[2] as { recipe: string; inserted: typeof pattern };
  expect(JSON.parse(operation.recipe).libraryDcode.indices).toEqual([0]);
  expect(JSON.parse(operation.recipe).libraryPattern.areaMm2).toBe(4);
  expect(operation.inserted.areaMm2).toBe(10);
});
