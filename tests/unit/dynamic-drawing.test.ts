// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { DynamicDrawingInput } from '../../apps/web/viewer/DynamicDrawingInput';
import { lockedDrawingPoint } from '../../apps/web/viewer/drawing-input';

afterEach(cleanup);
it('keeps typed dimensions locked as the mouse direction changes', () => {
  const input = {
    kind: 'line' as const,
    points: [{ x: 0, y: 0 }],
    width: 1,
    sides: 0,
    frame: { origin: { x: 0, y: 0 }, angle: 0 },
  };
  expect(lockedDrawingPoint(input, ['10', ''], false, { x: 0, y: 4 })?.y).toBeCloseTo(10);
  expect(lockedDrawingPoint(input, ['10', '0'], false, { x: 0, y: 4 })?.x).toBeCloseTo(10);
  expect(lockedDrawingPoint(input, ['-', ''], false, { x: 0, y: 4 })).toBeNull();
});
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
