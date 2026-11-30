// @vitest-environment jsdom
import { resolveExposures, selectionItems } from '@gerber-studio/geometry';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement, Fragment } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { replayReplacements } from '../../apps/web/artwork/operations';
import type { StencilFinding } from '../../apps/web/artwork/stencil-checks';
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
  vi.unstubAllGlobals();
});
it('filters/sorts reviewed rows, fits the snapshot and exports all rows independently of the filter', async () => {
  vi.stubGlobal('PointerEvent', MouseEvent);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly resize: () => void) {}
      observe() {
        this.resize();
      }
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(620);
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
  const locate = vi.fn();
  const findings: StencilFinding[] = [1, -1].map((y) => ({
    kind: 'web',
    ids,
    point: { x: 2, y },
    value: 0.045,
    limit: 0.15,
    uncertainty: 0.000002,
    severity: 'warning',
    message: 'Narrow metal web between boundaries',
  }));
  const reportWithFindings = {
    ...report,
    checks: report.checks.flatMap((check) =>
      findings.map((finding, index) => ({
        ...check,
        profile: { ...check.profile, revision: check.profile.revision + index },
        after: { ...check.after, findings: [finding] },
      })),
    ),
  };
  render(
    createElement(
      StencilReviewProvider,
      null,
      createElement(
        Fragment,
        null,
        createElement(StencilReviewHost),
        createElement(StencilReportPanel, {
          report: reportWithFindings,
          onTarget: fit,
          onFindings: locate,
        }),
      ),
    ),
  );

  fireEvent.click(screen.getByText('Open detailed stencil report'));
  for (const button of screen.getAllByRole('button', { name: 'Locate' })) fireEvent.click(button);
  expect(locate.mock.calls).toEqual(findings.map((finding) => [[finding]]));
  fireEvent.change(screen.getByLabelText('Sort stencil report'), { target: { value: 'area' } });
  expect(screen.getAllByText(/Select\/fit/)[0]?.textContent).toContain(ids[0]);
  fireEvent.change(screen.getByLabelText('Filter stencil report'), { target: { value: ids[0] } });
  expect(screen.getAllByText(/Select\/fit/)).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Locate all' }));
  expect(locate).toHaveBeenLastCalledWith(findings);
  fireEvent.click(screen.getByRole('button', { name: 'Download stencil CSV report' }));
  await waitFor(() => expect(exportStencilReportInWorker).toHaveBeenCalledOnce());
  expect(vi.mocked(exportStencilReportInWorker).mock.calls[0]?.[0].report.rows).toHaveLength(2);
  fireEvent.click(screen.getByText(`Select/fit ${ids[0]}`));
  expect(fit).toHaveBeenCalledWith(ids[0]);
  expect(screen.getByText(`Select/fit ${ids[0]}`)).toBeTruthy();
  expect(HTMLDialogElement.prototype.showModal).not.toHaveBeenCalled();
  const dock = screen.getByLabelText('Stencil review dock');
  const grip = screen.getByRole('separator', { name: 'Resize stencil review' });
  expect(screen.queryByRole('slider')).toBeNull();
  expect(grip.getAttribute('aria-orientation')).toBe('horizontal');
  Object.assign(grip, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn() });
  fireEvent.pointerDown(grip, { button: 0, clientY: 400 });
  fireEvent.pointerMove(grip, { clientY: 340 });
  fireEvent.pointerUp(grip);
  expect(dock.style.height).toBe('300px');
  fireEvent.keyDown(grip, { key: 'End' });
  expect(dock.style.height).toBe('500px');
  fireEvent.keyDown(grip, { key: 'Home' });
  expect(dock.style.height).toBe('160px');
  fireEvent.doubleClick(grip);
  expect(dock.style.height).toBe('240px');
  fireEvent.keyDown(grip, { key: 'ArrowUp', shiftKey: true });
  expect(dock.style.height).toBe('280px');
  fireEvent.click(screen.getByText('Full report'));
  expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce();
  expect(document.querySelector('dialog[open]')?.parentElement).toBe(document.body);
  fireEvent.click(screen.getByText('Dock report'));
  expect(screen.getByText(`Select/fit ${ids[0]}`)).toBeTruthy();
  expect(dock.hidden).toBe(false);
  expect(dock.style.height).toBe('280px');
  fireEvent.click(screen.getByText('Full report'));
  fireEvent.click(screen.getByRole('button', { name: 'Locate all' }));
  expect(locate).toHaveBeenLastCalledWith(findings);
  expect(document.querySelector('dialog[open]')).toBeNull();
});
