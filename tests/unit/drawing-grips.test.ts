// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { DrawingVertexGrips } from '../../apps/web/viewer/DrawingVertexGrips';

afterEach(cleanup);
it('inserts a midpoint and edits numerical world coordinates without changing width', () => {
  const save = vi.fn().mockResolvedValue(true);
  render(
    createElement(DrawingVertexGrips, {
      definition: {
        id: 'a',
        enabled: true,
        polarity: 'dark',
        primitive: {
          kind: 'line',
          width: 0.5,
          closed: false,
          points: [
            { x: 0, y: 0 },
            { x: 4, y: 0 },
          ],
        },
      },
      disabled: false,
      screen: (p) => p,
      world: () => ({ x: 0, y: 0 }),
      save,
    }),
  );
  fireEvent.click(screen.getByLabelText('Insert vertex after 1'));
  expect(save.mock.calls[0]?.[0].primitive.points).toEqual([
    { x: 0, y: 0 },
    { x: 2, y: 0 },
    { x: 4, y: 0 },
  ]);
  fireEvent.focus(screen.getByLabelText('Vertex 2'));
  fireEvent.change(screen.getByLabelText('Vertex Y'), { target: { value: '3' } });
  fireEvent.submit(screen.getByRole('form', { name: 'Vertex coordinates' }));
  expect(save.mock.calls[1]?.[0].primitive.points[1]).toEqual({ x: 4, y: 3 });
  expect(save.mock.calls[1]?.[0].primitive.width).toBe(0.5);
});
