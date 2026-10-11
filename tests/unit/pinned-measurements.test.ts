// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { PinnedMeasurements } from '../../apps/web/viewer/PinnedMeasurements.js';
import type { PinnedMeasurement } from '../../apps/web/viewer/pinned-measurements.js';

const pin: PinnedMeasurement = {
  id: 1,
  label: 'Pitch',
  kind: 'point',
  targets: [
    { point: { x: 0, y: 0 }, label: 'Free point', pick: null },
    { point: { x: 3, y: 4 }, label: 'Free point', pick: null },
  ],
  clearance: null,
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('copies labelled physical measurements and provides selectable text when clipboard access fails', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  render(
    createElement(PinnedMeasurements, {
      pins: [pin],
      onRemove: () => {},
      onRename: () => {},
      onClear: () => {},
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Copy measurements' }));
  await waitFor(() => expect(screen.getByText('Copied')).toBeTruthy());
  expect(writeText.mock.calls[0]?.[0]).toContain('Pitch: 5.000000 mm');
  writeText.mockRejectedValue(new Error('Denied'));
  fireEvent.click(screen.getByRole('button', { name: 'Copy measurements' }));
  await waitFor(() =>
    expect((screen.getByLabelText('Measurements to copy') as HTMLTextAreaElement).value).toContain(
      'B: 3.000000, 4.000000 mm',
    ),
  );
});
