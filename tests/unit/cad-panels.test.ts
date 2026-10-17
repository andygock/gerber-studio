// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import type { GeometryDocument } from '@gerber-studio/geometry';
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import type { BoardDocument, BoardLayer } from '@gerber-studio/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { transformGeometry } from '../../apps/web/artwork/replacement';
import { ComparisonPanel } from '../../apps/web/viewer/ComparisonPanel';
import { MovePanel } from '../../apps/web/viewer/MovePanel';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

// Exercise real operation maths through deterministic transport; Worker lifecycle has its own suite.
vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn((job) => Promise.resolve(executeReplacementJob(job))),
}));
afterEach(cleanup);
function board(): BoardDocument<GeometryDocument> {
  const a = interpretGerber(
    readFileSync('tests/fixtures/gerber/f005-layer-mm-rectangle.gbr', 'utf8'),
  ).geometry;
  if (!a) throw new Error('Missing reference');
  return {
    id: 'board',
    worldUnits: 'mm',
    boundsMm: a.boundsMm,
    layers: [
      { id: 'a', displayName: 'A', state: 'ready', geometry: a, visible: true },
      {
        id: 'b',
        displayName: 'B',
        state: 'ready',
        geometry: transformGeometry(a, { angle: 0, translation: { x: 2, y: 0 } }),
        visible: false,
      },
    ] as BoardLayer<GeometryDocument>[],
  };
}
test('offset input and cross-layer object centre alignment', () => {
  const document = board(),
    onMove = vi.fn();
  render(
    createElement(MovePanel, {
      board: document,
      geometry: document.layers[0]?.geometry,
      ids: ['item-0'],
      disabled: false,
      onMove,
    }),
  );
  fireEvent.change(screen.getByLabelText('Move X offset (mm)'), { target: { value: '3' } });
  fireEvent.change(screen.getByLabelText('Move Y offset (mm)'), { target: { value: '-2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Move by offset' }));
  expect(onMove).toHaveBeenLastCalledWith({ x: 3, y: -2 });
  fireEvent.change(screen.getByLabelText('Alignment target layer'), { target: { value: 'b' } });
  fireEvent.change(screen.getByLabelText('Alignment target object'), {
    target: { value: 'item-0' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Align centres' }));
  expect(onMove).toHaveBeenLastCalledWith({ x: 2, y: 0 });
});
test('comparison accepts hidden layers and invalidates on operand edits', async () => {
  const document = board(),
    onOverlay = vi.fn();
  const view = render(createElement(ComparisonPanel, { board: document, onOverlay }));
  fireEvent.change(screen.getByLabelText('Comparison layer A'), { target: { value: 'a' } });
  fireEvent.change(screen.getByLabelText('Comparison layer B'), { target: { value: 'b' } });
  fireEvent.click(screen.getByRole('button', { name: 'Compare layers' }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Only A: 8.000000'));
  expect(onOverlay.mock.lastCall?.[0].onlyB.areaMm2).toBeCloseTo(8);
  view.rerender(
    createElement(ComparisonPanel, {
      board: { ...document, layers: document.layers.slice(0, 1) },
      onOverlay,
    }),
  );
  expect(onOverlay).toHaveBeenLastCalledWith(null);
});

test('picked targets show readable centres and lose authority when the owning geometry changes', () => {
  const document = board();
  const owner = document.layers[1]?.geometry;
  if (!owner) throw new Error('Missing target reference');
  const onMove = vi.fn(),
    onHighlight = vi.fn();
  const props = {
    board: document,
    geometry: document.layers[0]?.geometry,
    ids: ['item-0'],
    disabled: false,
    onMove,
    onHighlight,
    pickedTarget: { layerId: 'b', itemId: 'item-0', owner },
  };
  const view = render(createElement(MovePanel, props));
  expect(screen.getByText(/Target: B/).textContent).toContain('object 1');
  expect(onHighlight).toHaveBeenLastCalledWith(props.pickedTarget);
  fireEvent.click(screen.getByRole('button', { name: 'Align centres' }));
  expect(onMove).toHaveBeenLastCalledWith({ x: 2, y: 0 });
  view.rerender(
    createElement(MovePanel, {
      ...props,
      board: {
        ...document,
        layers: document.layers.map((layer) =>
          layer.id === 'b' ? { ...layer, geometry: { ...owner } } : layer,
        ),
      },
    }),
  );
  expect(
    (screen.getByRole('button', { name: 'Align centres' }) as HTMLButtonElement).disabled,
  ).toBe(true);
  expect(screen.getByText('Target changed; pick or choose it again.')).toBeTruthy();
  expect(onHighlight).toHaveBeenLastCalledWith(null);
});
