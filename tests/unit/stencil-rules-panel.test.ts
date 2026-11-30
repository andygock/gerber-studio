// @vitest-environment jsdom
import { interpretGerber } from '@gerber-studio/gerber-interpreter';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { defaultProfileSnapshot } from '../../apps/web/artwork/stencil-analysis';
import { StencilRulesPanel } from '../../apps/web/viewer/StencilRulesPanel';
import { executeReplacementJob } from '../../apps/web/workers/replacement';

vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn(async (job) => executeReplacementJob(job)),
}));
afterEach(cleanup);
it('reviews conflicts and missing targets before publishing one accepted batch', async () => {
  const geometry = interpretGerber(
    '%FSLAX24Y24*%%MOMM*%%ADD10R,4X2*%D10*X000000Y000000D03*X060000Y000000D03*M02*',
  ).geometry;
  if (!geometry) throw new Error('Missing reference');
  const apply = vi.fn(
      async (_layer: string, _owner: unknown, _operation: { recipe: string }) => true,
    ),
    overlay = vi.fn();
  render(
    createElement(StencilRulesPanel, {
      layer: { id: 'layer', geometry } as never,
      mode: 'flashes',
      template: {
        version: 1,
        mode: 'flashes',
        targets: ['0'],
        edit: { kind: 'area', reductionPercent: 10 },
        flashesOnly: true,
        profile: defaultProfileSnapshot,
      },
      targets: ['0'],
      selection: undefined,
      editing: { disabled: false, onReplacement: apply } as never,
      onOverlay: overlay,
      onFit: undefined,
    }),
  );
  fireEvent.change(screen.getByLabelText('Stencil rule scope'), {
    target: { value: 'occurrence' },
  });
  fireEvent.change(screen.getByLabelText('Stencil rule value'), { target: { value: '0' } });
  fireEvent.click(screen.getByText('Add rule using current recipe parameters'));
  fireEvent.click(screen.getByText('Dry-run rule assignments'));
  await waitFor(() => expect(screen.getByText(/unassigned: No matching rule/)).toBeTruthy());
  expect(screen.getByLabelText('Accept batch 1').hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByText('Preview accepted rule batch'));
  await waitFor(() => expect(screen.getByText('Apply accepted rule batch')).toBeTruthy());
  expect(screen.getByRole('button', { name: 'Save target shape' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Save target with source shapes' })).toBeTruthy();
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByText('I reviewed the accepted set, missing assignments, geometry and warnings'),
  );
  fireEvent.click(screen.getByText('Apply accepted rule batch'));
  await waitFor(() => expect(apply).toHaveBeenCalledOnce());
  expect(JSON.parse(apply.mock.calls[0]?.[2]?.recipe ?? '{}').stencilBatch.accepted).toEqual(['0']);
});

it('loads saved batches cheaply and preserves exclusions through a fresh Worker review', async () => {
  const geometry = interpretGerber(
    '%FSLAX24Y24*%%MOMM*%%ADD10R,4X2*%D10*X000000Y000000D03*X060000Y000000D03*M02*',
  ).geometry;
  if (!geometry) throw new Error('Missing geometry');
  const { makeStencilBatch } = await import('../../apps/web/artwork/stencil-rules');
  const setup = {
    version: 1 as const,
    mode: 'flashes' as const,
    assignments: [],
    rules: ['0', '1'].map((value) => ({
      id: `rule-${value}`,
      revision: 1,
      kind: 'occurrence' as const,
      value,
      name: `Occurrence ${value}`,
      template: {
        version: 1 as const,
        edit: { kind: 'area' as const, reductionPercent: 10 },
        frame: { axes: 'local' as const, angleDegrees: 0 },
        profile: defaultProfileSnapshot,
        customer: '',
        family: '',
      },
    })),
  };
  const op = makeStencilBatch(geometry, { version: 1, setup, accepted: ['1'] }, 'saved-batch');
  render(
    createElement(StencilRulesPanel, {
      active: true,
      operationRequest: { operationId: 'saved-batch', nonce: 'open' },
      layer: {
        id: 'layer',
        geometry,
        artworkReplacementBase: geometry,
        artworkReplacements: [op],
      } as never,
      mode: 'flashes',
      template: {
        version: 1,
        mode: 'flashes',
        targets: [],
        edit: { kind: 'area', reductionPercent: 10 },
        flashesOnly: true,
      },
      targets: [],
      selection: undefined,
      editing: { disabled: false, onReplacement: vi.fn() } as never,
      onOverlay: vi.fn(),
      onFit: undefined,
    }),
  );
  expect(screen.getByText('Preview accepted rule batch').hasAttribute('disabled')).toBe(true);
  await waitFor(() => expect(screen.getByLabelText('Accept batch 1')).toBeTruthy());
  expect((screen.getByLabelText('Accept batch 0') as HTMLInputElement).checked).toBe(false);
  expect((screen.getByLabelText('Accept batch 1') as HTMLInputElement).checked).toBe(true);
  expect(screen.getByText('Preview accepted rule batch').hasAttribute('disabled')).toBe(false);
});
