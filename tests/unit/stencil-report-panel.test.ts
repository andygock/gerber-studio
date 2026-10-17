// @vitest-environment jsdom
import { resolveExposures, selectionItems } from '@gerber-studio/geometry';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement, Fragment } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { replayReplacements } from '../../apps/web/artwork/operations';
import { makeStencilOperation } from '../../apps/web/artwork/stencil-modifications';
import { portableStencilReport } from '../../apps/web/artwork/stencil-report';
import { exportStencilReportInWorker } from '../../apps/web/export/worker';
import { StencilReportPanel } from '../../apps/web/viewer/StencilReportPanel';
import { StencilReviewHost, StencilReviewProvider } from '../../apps/web/viewer/StencilReviewDock';

vi.mock('../../apps/web/export/worker', () => ({
  exportStencilReportInWorker: vi.fn(async () => new Uint8Array([1])),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it('filters/sorts reviewed rows, fits the snapshot and exports all rows independently of the filter', async () => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  });
  URL.createObjectURL = vi.fn(() => 'blob:report');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const g = resolveExposures([
      { polarity: 'dark', shape: { kind: 'circle', radius: 1, centre: { x: 0, y: 0 } } },
      { polarity: 'dark', shape: { kind: 'circle', radius: 2, centre: { x: 6, y: 0 } } },
    ]),
    ids = selectionItems(g).map((i) => i.id),
    op = makeStencilOperation(
      g,
      {
        version: 1,
        mode: 'resolved',
        targets: ids,
        flashesOnly: true,
        edit: { kind: 'area', reductionPercent: 10 },
      },
      'Test',
      'test',
    ),
    report = portableStencilReport(g, replayReplacements(g, [op]), op, {
      source: 'test.gbr',
      layerId: 'paste',
      layerName: 'Paste',
    }),
    fit = vi.fn();
  render(
    createElement(
      StencilReviewProvider,
      null,
      createElement(
        Fragment,
        null,
        createElement(StencilReviewHost),
        createElement(StencilReportPanel, { report, onTarget: fit }),
      ),
    ),
  );

  fireEvent.click(screen.getByText('Open detailed stencil report'));
  fireEvent.change(screen.getByLabelText('Sort stencil report'), { target: { value: 'area' } });
  expect(screen.getAllByText(/Select\/fit/)[0]?.textContent).toContain(ids[0]);
  fireEvent.change(screen.getByLabelText('Filter stencil report'), { target: { value: ids[0] } });
  expect(screen.getAllByText(/Select\/fit/)).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Download stencil CSV report' }));
  await waitFor(() => expect(exportStencilReportInWorker).toHaveBeenCalledOnce());
  expect(vi.mocked(exportStencilReportInWorker).mock.calls[0]?.[0].report.rows).toHaveLength(2);
  fireEvent.click(screen.getByText(`Select/fit ${ids[0]}`));
  expect(fit).toHaveBeenCalledWith(ids[0]);
  expect(screen.getByText(`Select/fit ${ids[0]}`)).toBeTruthy();
  expect(HTMLDialogElement.prototype.showModal).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Resize stencil review'), { target: { value: '300' } });
  expect(screen.getByLabelText('Stencil review dock').style.height).toBe('300px');
  fireEvent.click(screen.getByText('Full report'));
  expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce();
  expect(document.querySelector('dialog[open]')?.parentElement).toBe(document.body);
  fireEvent.click(screen.getByText('Dock report'));
  expect(screen.getByText(`Select/fit ${ids[0]}`)).toBeTruthy();
  expect(screen.getByLabelText('Stencil review dock').hidden).toBe(false);
});
