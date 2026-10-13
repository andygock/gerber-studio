// @vitest-environment jsdom

import type { GeometryDocument } from '@gerber-studio/geometry';
import { parseGerber } from '@gerber-studio/gerber-parser';
import type { BoardLayer } from '@gerber-studio/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { DCodesPanel } from '../../apps/web/viewer/DCodesPanel';

afterEach(cleanup);
test('unused definitions remain visible and reveal original parameters', () => {
  const onHighlight = vi.fn();
  const layer = {
    displayName: 'Tools',
    parseResult: parseGerber('%FSLAX26Y26*%%MOMM*%%ADD10C,2*%%ADD11R,3X4*%M02*'),
  } as BoardLayer<GeometryDocument>;
  render(createElement(DCodesPanel, { layer, sources: [], onHighlight }));
  fireEvent.click(screen.getByRole('button', { name: 'D11' }));
  expect(screen.getByText('3 × 4')).toBeTruthy();
  expect(onHighlight).toHaveBeenCalledWith([]);
  expect(screen.getByRole('button', { name: 'D10' })).toBeTruthy();
});
