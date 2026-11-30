// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import type { GeometryDocument } from '@gerber-studio/geometry';
import { parseGerber } from '@gerber-studio/gerber-parser';
import type { BoardLayer } from '@gerber-studio/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { type ComponentProps, createElement, useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { importFiles, withLayers } from '../../apps/web/import/board';
import { DCodesPanel } from '../../apps/web/viewer/DCodesPanel';
import { inspectionLayers } from '../../apps/web/viewer/inspection';

afterEach(cleanup);
function ToolTable(props: Omit<ComponentProps<typeof DCodesPanel>, 'selectedOffset'>) {
  const [selectedOffset, select] = useState<number | null>(null);
  return createElement(DCodesPanel, {
    ...props,
    selectedOffset,
    onHighlight: (picks, offset) => {
      select(offset);
      props.onHighlight(picks, offset);
    },
  });
}
test('unused definitions remain visible and reveal original parameters', () => {
  const onHighlight = vi.fn();
  const layer = {
    displayName: 'Tools',
    parseResult: parseGerber('%FSLAX26Y26*%%MOMM*%%ADD10C,2*%%ADD11R,3X4*%%ABD12*%%AB*%M02*'),
  } as BoardLayer<GeometryDocument>;
  render(createElement(ToolTable, { layer, sources: [], onHighlight }));
  fireEvent.click(screen.getByRole('button', { name: 'D11' }));
  expect(screen.getByText('3 × 4')).toBeTruthy();
  expect(onHighlight).toHaveBeenCalledWith([], expect.any(Number));
  expect(screen.getByRole('button', { name: 'D10' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'D12' }));
  expect(screen.getByText('Aperture block')).toBeTruthy();
});

test('clicking a populated tool row highlights every associated source operation', async () => {
  const source = readFileSync('tests/fixtures/m06/f037.gbr', 'utf8');
  const board = withLayers(
    await importFiles(
      [{ name: 'tools.gbr', size: source.length, text: async () => source }],
      () => 'tools',
    ),
  );
  const inspected = inspectionLayers(board)[0];
  if (!inspected) throw new Error('Missing reference');
  const onHighlight = vi.fn();
  render(
    createElement(ToolTable, { layer: inspected.layer, sources: inspected.sources, onHighlight }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'D10' }));
  expect(onHighlight.mock.lastCall?.[0]).toHaveLength(3);
});
