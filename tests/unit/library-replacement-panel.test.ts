// @vitest-environment jsdom
import { resolveShapes, selectionItems } from '@gerber-studio/geometry';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { ReplacementPanel } from '../../apps/web/artwork/ReplacementPanel';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

vi.mock('../../apps/web/artwork/PatternPreview', () => ({ PatternPreview: () => null }));
vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn(async (job) => executeReplacementJob(job)),
}));
afterEach(cleanup);
it('uses a library snapshot for each selected item and embeds its independent geometry in the recipe', async () => {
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
  fireEvent.click(screen.getByText('Replace selected matches…'));
  fireEvent.click(screen.getByRole('button', { name: 'Preview replacement', exact: true }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Apply replacement', exact: true })).toBeTruthy(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Apply replacement', exact: true }));
  await waitFor(() => expect(onReplacement).toHaveBeenCalled());
  const operation = onReplacement.mock.calls[0]?.[2] as unknown as {
    recipe: string;
    inserted: typeof pattern;
  };
  expect(operation.inserted.areaMm2).toBe(2);
  expect(JSON.parse(operation.recipe).libraryPattern).toEqual(pattern);
});
