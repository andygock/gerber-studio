// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { resolveShapes, selectionItems } from '@gerber-studio/geometry';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { createElement } from 'react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { newArtworkLayer } from '../../apps/web/artwork/layers';
import { ReplacementPanel } from '../../apps/web/artwork/ReplacementPanel';
import { findLibraryMatches } from '../../apps/web/library/matching';
import { emptyLibrary, libraryGeometry } from '../../apps/web/library/model';
import { loadLibrary, saveLibrary } from '../../apps/web/library/repository';
import type { LibraryJob } from '../../apps/web/library/worker';
import { highlightColours } from '../../apps/web/viewer/selection-highlight';
import { Viewer } from '../../apps/web/viewer/Viewer';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

vi.mock('../../apps/web/artwork/PatternPreview', () => ({ PatternPreview: () => null }));
vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn(async (job) => executeReplacementJob(job)),
}));
vi.mock('../../apps/web/library/worker', () => ({
  libraryInWorker: vi.fn(async (job: LibraryJob) => {
    if (job.kind !== 'match') throw new Error('Expected a saved-source search');
    return findLibraryMatches(job.source, job.target, job.toleranceMm);
  }),
}));
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('uses a library snapshot for each selected item and embeds its independent geometry in the recipe', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const base = resolveShapes(
    [0, 10].map((x) => ({ kind: 'circle' as const, centre: { x, y: 0 }, radius: 1 })),
  );
  const pattern = resolveShapes([
    { kind: 'rectangle', centre: { x: 0, y: 0 }, width: 1, height: 1 },
  ]);
  const onReplacement = vi.fn(
    async (_layer: string, _owner: typeof base, _operation: unknown) => true,
  );
  render(
    createElement(ReplacementPanel, {
      layer: { id: 'layer', geometry: base } as never,
      selection: {
        ids: selectionItems(base).map((i) => i.id),
        result: null,
        sourceIds: [],
        matchIndices: [],
      } as never,
      editing: { disabled: false, onAction: vi.fn(), onReplacement },
      onOverlay: vi.fn(),
      onPick: vi.fn(),
      librarySource: {
        id: 'revision',
        name: 'Square',
        notes: '',
        tags: [],
        created: new Date().toISOString(),
        geometry: pattern,
        anchor: { x: 0, y: 0 },
      },
    }),
  );
  fireEvent.change(screen.getByLabelText('Replace selection as'), { target: { value: 'each' } });
  const start = screen.getByRole('button', { name: 'Replace selected matches…' });
  expect(start.closest('header')).toBe(screen.getByText('Pattern replacement').closest('header'));
  expect(start.closest('header')?.contains(screen.getByText('Replace by D-code'))).toBe(false);
  fireEvent.click(start);
  expect(document.activeElement).toBe(screen.getByLabelText('Name'));
  fireEvent.change(screen.getByLabelText('Replacement offset X (mm)'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview replacement' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Apply replacement' })).toBeTruthy(),
  );
  expect(screen.getByRole('button', { name: 'Save target shape' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Save target with source shapes' }));
  const capture = within(screen.getByRole('dialog', { name: 'Save target with source shapes' }));
  fireEvent.click(capture.getByRole('button', { name: 'Save to Library' }));
  await screen.findByText('Shape and source matching rule saved to Library.');
  const saved = await loadLibrary();
  // Two 1 mm² outputs shifted by 2 mm retain their placement about the original pair's centre.
  expect(saved.rules[0]?.source).toMatchObject({ components: 2, areaMm2: 2 * Math.PI });
  expect(saved.entries[0]?.revisions[0]).toMatchObject({
    anchor: { x: 5, y: 0 },
    geometry: { components: 2, areaMm2: 2, boundsMm: { min: { x: 1.5 }, max: { x: 12.5 } } },
  });
  expect(onReplacement).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Apply replacement' }));
  await waitFor(() => expect(onReplacement).toHaveBeenCalled());
  const operation = onReplacement.mock.calls[0]?.[2] as unknown as {
    recipe: string;
    inserted: typeof pattern;
  };
  expect(operation.inserted.areaMm2).toBe(2);
  expect(JSON.parse(operation.recipe).libraryPattern).toEqual(pattern);
});

it('runs a library request immediately and can retry with the Matching tolerance', async () => {
  const source = resolveShapes([{ kind: 'circle', centre: { x: 0, y: 0 }, radius: 1 }]);
  // Circle boundaries differ by 0.01 mm after translation, between the two tolerances.
  const target = resolveShapes(
    [10, 20].map((x) => ({ kind: 'circle' as const, centre: { x, y: 0 }, radius: 1.01 })),
  );
  const replacement = {
    id: 'revision',
    name: 'Square',
    notes: '',
    tags: [],
    created: '2026-11-25T00:00:00Z',
    geometry: resolveShapes([{ kind: 'rectangle', centre: { x: 0, y: 0 }, width: 1, height: 1 }]),
    anchor: { x: 0, y: 0 },
  };
  const rule = {
    id: 'rule',
    entryId: 'entry',
    revisionId: replacement.id,
    name: 'Circle rule',
    notes: '',
    source,
    toleranceMm: 0.005,
  };
  const request = { owner: target, rule, replacement };
  const onLibrarySearchHandled = vi.fn();
  render(
    createElement(ReplacementPanel, {
      layer: { id: 'layer', geometry: target } as never,
      selection: { ids: [], result: null } as never,
      editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn() },
      onOverlay: vi.fn(),
      onPick: vi.fn(),
      libraryRule: rule,
      librarySource: replacement,
      librarySearch: request,
      onLibrarySearchHandled,
    }),
  );
  await screen.findByText('No verified source matches at 0.005 mm.');
  expect(onLibrarySearchHandled).toHaveBeenCalledExactlyOnceWith(request);
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Search tolerance (mm)' }), {
    target: { value: '0.02' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Find saved source: Circle rule' }));
  await screen.findByText(/2 verified matches at 0.02 mm/);
  const preview = screen.getByRole<HTMLButtonElement>('button', { name: 'Preview replacement' });
  expect(preview.disabled).toBe(true);
  expect(
    screen.getByText('Choose an orientation for 2 ambiguous sets before previewing.'),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Use detected angles' }));
  expect(preview.disabled).toBe(false);
  fireEvent.click(preview);
  expect(await screen.findByLabelText('Replacement summary')).toBeTruthy();
  expect(rule.toleranceMm).toBe(0.005);
});

it('opens a saved rule, outlines its 37° match and locates it before preview', async () => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('indexedDB', new IDBFactory());
  class IdleObserver {
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', IdleObserver);
  vi.stubGlobal('IntersectionObserver', IdleObserver);
  const strokes: string[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect() {},
    setTransform() {},
    setLineDash() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    fill() {},
    fillText() {},
    stroke(this: CanvasRenderingContext2D) {
      strokes.push(String(this.strokeStyle));
    },
  } as unknown as CanvasRenderingContext2D);

  const sourceShapes = [
    { kind: 'circle', centre: { x: 0, y: 0 }, radius: 0.5 },
    { kind: 'circle', centre: { x: 3, y: 4 }, radius: 0.25 },
  ] as const;
  // Rotating (3,4) by 37° gives (-0.01135356, 4.99998711); different radii fix correspondence.
  const target = resolveShapes([
    ...sourceShapes,
    { ...sourceShapes[0], centre: { x: 20, y: 10 } },
    { ...sourceShapes[1], centre: { x: 19.98864644, y: 14.99998711 } },
  ]);
  const revision = {
    id: 'revision',
    name: 'Replacement',
    notes: '',
    tags: [],
    created: '2026-11-25T00:00:00Z',
    geometry: libraryGeometry(
      resolveShapes([{ kind: 'rectangle', centre: { x: 0, y: 0 }, width: 0.6, height: 0.3 }]),
    ),
    anchor: { x: 0, y: 0 },
  };
  await saveLibrary(await loadLibrary(), {
    ...emptyLibrary(),
    entries: [{ id: 'entry', current: revision.id, revisions: [revision] }],
    rules: [
      {
        id: 'rule',
        name: 'Two openings',
        notes: '',
        source: libraryGeometry(resolveShapes(sourceShapes)),
        toleranceMm: 0.02,
        entryId: 'entry',
        revisionId: revision.id,
      },
    ],
  });
  const layer = newArtworkLayer('paste', 'Paste', target);
  render(
    createElement(Viewer, {
      board: { id: 'board', layers: [layer], worldUnits: 'mm', boundsMm: target.boundsMm },
      activeLayerId: layer.id,
      onInspect: vi.fn(),
      editing: { disabled: false, onAction: vi.fn(), onReplacement: vi.fn(async () => true) },
    }),
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Library' }));
  fireEvent.click(await screen.findByRole('tab', { name: 'Rules' }));
  // The viewer opens the library asynchronously after its dialog has mounted.
  const search = await screen.findByRole(
    'button',
    { name: 'Find source matches' },
    { timeout: 10_000 },
  );
  fireEvent.click(search);
  await screen.findByText(/2 verified matches at 0.02 mm/);
  expect(screen.getByRole('tab', { name: 'Replace', selected: true })).toBeTruthy();
  expect(screen.getByPlaceholderText('37.0°')).toBeTruthy();
  await waitFor(() => expect(strokes).toContain(highlightColours.matchOutline));

  const set = screen.getByRole('button', { name: 'Locate set 2' });
  const row = screen.getByRole('group', { name: 'Set 2' });
  const canvas = screen.getByLabelText<HTMLCanvasElement>(/Gerber canvas/);
  const centre = [canvas.dataset.centreX, canvas.dataset.centreY];
  expect(strokes).toContain(highlightColours.selected);
  strokes.length = 0;
  fireEvent.mouseEnter(row);
  await waitFor(() => expect(strokes).toContain(highlightColours.hover));
  expect([canvas.dataset.centreX, canvas.dataset.centreY]).toEqual(centre);
  strokes.length = 0;
  fireEvent.mouseLeave(row);
  await waitFor(() => expect(strokes).toContain(highlightColours.selected));
  expect(strokes).not.toContain(highlightColours.hover);
  strokes.length = 0;
  act(() => set.focus());
  await waitFor(() => expect(strokes).toContain(highlightColours.hover));
  strokes.length = 0;
  act(() => set.blur());
  await waitFor(() => expect(strokes).toContain(highlightColours.selected));
  expect(strokes).not.toContain(highlightColours.hover);

  fireEvent.click(set);
  expect(set.getAttribute('aria-current')).toBe('true');
  await waitFor(() => expect(strokes).toContain(highlightColours.hover));
  expect(Number(canvas.dataset.centreX)).toBeCloseTo(20, 2);
  expect(Number(canvas.dataset.centreY)).toBeCloseTo(12.374993555, 5);
  fireEvent.click(screen.getByRole('button', { name: 'Preview replacement' }));
  expect(await screen.findByLabelText('Replacement summary')).toBeTruthy();
});
