// @vitest-environment jsdom
import { resolveExposures, selectionItems } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { makeStencilOperation } from '../../apps/web/artwork/stencil-modifications';
import { StencilOperationStack } from '../../apps/web/viewer/StencilOperationStack';

afterEach(cleanup);
it('shows named operations in replay order and delegates edit/toggle with stable IDs', () => {
  const geometry = resolveExposures([
    { polarity: 'dark', shape: { kind: 'circle', centre: { x: 0, y: 0 }, radius: 1 } },
  ]);
  const op = makeStencilOperation(
    geometry,
    {
      version: 1,
      mode: 'resolved',
      targets: selectionItems(geometry).map((i) => i.id),
      flashesOnly: false,
      edit: { kind: 'area', reductionPercent: 10 },
    },
    'Fine pitch',
    'raw-uuid',
  );
  const edit = vi.fn(),
    toggle = vi.fn();
  render(
    createElement(StencilOperationStack, {
      layer: {
        id: 'l',
        displayName: 'Paste',
        geometry,
        artworkReplacements: [op],
      } as unknown as BoardLayer<typeof geometry>,
      disabled: false,
      onEdit: edit,
      onToggle: toggle,
    }),
  );
  expect(screen.queryByText('raw-uuid')).toBeNull();
  fireEvent.click(screen.getByLabelText('Enable operation Fine pitch'));
  fireEvent.doubleClick(screen.getByRole('button', { name: /Fine pitch/ }));
  expect(toggle).toHaveBeenCalledWith('raw-uuid');
  expect(edit).toHaveBeenCalledWith('raw-uuid');
});
