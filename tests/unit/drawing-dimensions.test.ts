// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { DrawingDimensions } from '../../apps/web/viewer/DrawingDimensions';

afterEach(cleanup);
it('resizes a selected 3-4-5 segment from its displayed length', () => {
  const save = vi.fn().mockResolvedValue(true);
  render(
    createElement(DrawingDimensions, {
      definition: {
        id: 'a',
        enabled: true,
        polarity: 'dark',
        primitive: {
          kind: 'line',
          points: [
            { x: 0, y: 0 },
            { x: 3, y: 4 },
          ],
          closed: false,
          width: 1,
        },
      },
      position: { x: 0, y: 0 },
      disabled: false,
      save,
    }),
  );
  const input = screen.getByLabelText('Dimension Segment 1');
  fireEvent.change(input, { target: { value: '10' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(save.mock.calls[0]?.[0].primitive.points[1]).toEqual({ x: 6, y: 8 });
});
