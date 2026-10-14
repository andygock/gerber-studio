// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { DynamicDrawingInput } from '../../apps/web/viewer/DynamicDrawingInput';

afterEach(cleanup);
// Independent 3-4-5 direction and rotated UCS expectations verify physical entry, not screen pixels.
it('locks length while a blank angle follows the cursor, and accepts an explicit angle', () => {
  const onPoint = vi.fn();
  render(
    createElement(DynamicDrawingInput, {
      input: {
        kind: 'line',
        points: [{ x: 10, y: 20 }],
        width: 1,
        sides: 0,
        frame: { origin: { x: 0, y: 0 }, angle: 90 },
      },
      cursor: { x: 13, y: 24 },
      position: { x: 0, y: 0 },
      onPoint,
      onPrimitive: vi.fn(),
    }),
  );
  fireEvent.change(screen.getByLabelText('Dynamic Length'), { target: { value: '10' } });
  fireEvent.submit(screen.getByRole('form', { name: 'Dynamic dimensions' }));
  expect(onPoint.mock.calls[0]?.[0].x).toBeCloseTo(16);
  expect(onPoint.mock.calls[0]?.[0].y).toBeCloseTo(28);
  fireEvent.change(screen.getByLabelText('Dynamic Length'), { target: { value: '10' } });
  fireEvent.change(screen.getByLabelText('Dynamic Angle'), { target: { value: '0' } });
  fireEvent.submit(screen.getByRole('form', { name: 'Dynamic dimensions' }));
  expect(onPoint.mock.calls[1]?.[0].y).toBeCloseTo(30);
});
