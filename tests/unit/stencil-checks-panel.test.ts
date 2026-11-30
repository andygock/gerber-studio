// @vitest-environment jsdom
import { resolveExposures } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { checkStencil, defaultStencilProfile } from '../../apps/web/artwork/stencil-checks';
import { readStencilProfiles, saveStencilProfile } from '../../apps/web/artwork/stencil-profiles';
import { analyseStencilRelease } from '../../apps/web/artwork/stencil-release';
import { StencilChecksPanel } from '../../apps/web/viewer/StencilChecksPanel';

vi.mock('../../apps/web/artwork/replacement-worker', () => ({
  replacementInWorker: vi.fn((job) =>
    Promise.resolve(
      job.kind === 'stencilRelease'
        ? analyseStencilRelease(job.geometry, job.settings)
        : checkStencil(job.geometry, job.profile),
    ),
  ),
}));
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});
const geometry = resolveExposures([
  {
    polarity: 'dark',
    shape: { kind: 'rectangle', centre: { x: 0, y: 0 }, width: 0.1, height: 0.1 },
  },
]);
const layer = { id: 'checks', geometry } as BoardLayer<typeof geometry>;

it('restores the display unit and last valid limits when storage holds an unfinished input', () => {
  const props = { layer, onFinding: vi.fn() };
  const first = render(createElement(StencilChecksPanel, props));
  fireEvent.change(screen.getByLabelText('Foil thickness unit'), { target: { value: 'in' } });
  const thickness = screen.getByLabelText<HTMLInputElement>('Foil thickness (in)');
  fireEvent.change(thickness, { target: { value: '0.008' } });
  fireEvent.change(thickness, { target: { value: '' } });
  expect(thickness.value).toBe('');
  first.unmount();
  render(createElement(StencilChecksPanel, props));
  expect(screen.getByLabelText<HTMLInputElement>('Foil thickness (in)').valueAsNumber).toBe(0.008);
  expect(localStorage.length).toBe(0);
});

it('keeps previous findings in place as read-only after editing limits', async () => {
  const onFinding = vi.fn();
  render(createElement(StencilChecksPanel, { layer, onFinding }));
  const area = screen.getByLabelText<HTMLInputElement>('Minimum opening area (mm²)');
  expect(area.valueAsNumber).toBe(0);
  fireEvent.change(area, { target: { value: '0.04' } });
  const run = screen.getByRole('button', { name: 'Run stencil checks' });
  const footer = run.closest('footer');
  expect(footer).toBeTruthy();
  expect(footer?.contains(area)).toBe(false);
  fireEvent.click(run);
  const finding = await screen.findByRole('button', { name: 'Opening area below limit' });
  expect(footer?.contains(finding)).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'View results' }));
  expect(document.activeElement).toBe(
    screen.getByRole('region', { name: 'Stencil check results' }),
  );
  expect(await screen.findAllByText('0.1 / 0.2')).not.toHaveLength(0);
  fireEvent.click(finding);
  expect(onFinding).toHaveBeenCalled();
  fireEvent.change(area, { target: { value: '0.1' } });
  expect(screen.getByText('Previous check results. Run again.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Opening area below limit' })).toBe(finding);
  expect(finding.matches(':disabled')).toBe(true);
  fireEvent.change(screen.getByLabelText('Stencil profile name'), {
    target: { value: 'My supplier' },
  });
  fireEvent.click(screen.getByText('Save stencil profile'));
  expect(readStencilProfiles()['My supplier']?.minimumAreaMm2).toBe(0.1);
  localStorage.setItem('gerber-studio.stencil-profiles.v1', '{"invalid":{"minimumWebMm":"bad"}}');
  expect(readStencilProfiles()).toEqual({});
});

it('starts with process screening limits and requires explicit blank bounds', async () => {
  render(createElement(StencilChecksPanel, { layer, onFinding: vi.fn() }));
  const limits = {
    'Foil thickness (mm)': 0.127,
    'Minimum area ratio': 0.66,
    'Minimum web (mm)': 0.15,
    'Minimum opening (mm)': 0.2,
    'Minimum opening area (mm²)': 0,
    'Minimum corner angle (°)': 0,
    'Minimum blank-edge clearance (mm)': 0,
  };
  for (const [label, value] of Object.entries(limits)) {
    const input = screen.getByLabelText<HTMLInputElement>(label);
    expect(input.valueAsNumber).toBe(value);
    expect(input.step).toBe(label.endsWith('(mm)') ? '0.01' : 'any');
  }

  const run = screen.getByRole<HTMLButtonElement>('button', { name: 'Run stencil checks' });
  const defineBlank = screen.getByRole<HTMLInputElement>('checkbox', {
    name: 'Define rectangular blank',
  });
  expect(defineBlank.checked).toBe(false);
  expect(run.disabled).toBe(false);
  fireEvent.click(defineBlank);
  expect(run.disabled).toBe(true);
  for (const [label, value] of Object.entries({
    'Blank minimum X (mm)': '0',
    'Blank minimum Y (mm)': '-1',
    'Blank maximum X (mm)': '1',
    'Blank maximum Y (mm)': '1',
  })) {
    const bound = screen.getByLabelText<HTMLInputElement>(label);
    expect(bound.value).toBe('');
    expect(bound.step).toBe('0.01');
    fireEvent.change(bound, { target: { value } });
  }
  expect(run.disabled).toBe(false);
  fireEvent.click(run);
  expect(await screen.findByText('Opening extends outside blank')).toBeTruthy();
  expect(screen.queryByText('Opening area below limit')).toBeNull();
});

it('keeps release rows mounted across thickness edits and refreshes them on rerun', async () => {
  const onFinding = vi.fn();
  render(createElement(StencilChecksPanel, { layer, onFinding }));
  fireEvent.click(screen.getByText('Analyse release'));
  const table = await screen.findByRole('table', { name: 'Stencil release results' });
  expect(screen.getByText('0.01 mm² / 0.4 mm / 0.00127 mm³')).toBeTruthy();
  const finding = screen.getByRole('button', { name: 'item-0: below limit' });
  fireEvent.click(finding);
  expect(onFinding).toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Foil thickness (mm)'), { target: { value: '0.15' } });
  expect(screen.getByText('Previous release results. Run again.')).toBeTruthy();
  expect(screen.getByRole('table', { name: 'Stencil release results' })).toBe(table);
  expect(finding.matches(':disabled')).toBe(true);
  fireEvent.click(screen.getByText('Analyse release'));
  await waitFor(() => expect(finding.matches(':disabled')).toBe(false));
  expect(screen.queryByText('Previous release results. Run again.')).toBeNull();
  fireEvent.change(screen.getByLabelText('Stencil profile name'), {
    target: { value: 'Foil 150µm' },
  });
  fireEvent.click(screen.getByText('Save stencil profile'));
  expect(readStencilProfiles()['Foil 150µm']?.thicknessMm).toBe(0.15);
});

it('converts inch foil entry and preserves overrides until they are reset', () => {
  render(createElement(StencilChecksPanel, { layer, onFinding: vi.fn() }));
  const units = screen.getByLabelText('Foil thickness unit');
  const web = screen.getByLabelText<HTMLInputElement>('Minimum web (mm)');
  const opening = screen.getByLabelText<HTMLInputElement>('Minimum opening (mm)');
  fireEvent.change(units, { target: { value: 'in' } });
  expect(screen.getByLabelText<HTMLInputElement>('Foil thickness (in)').valueAsNumber).toBe(0.005);
  fireEvent.change(units, { target: { value: 'mm' } });
  fireEvent.change(screen.getByLabelText('Foil thickness (mm)'), { target: { value: '0.15' } });
  expect(web.valueAsNumber).toBe(0.165);
  expect(opening.valueAsNumber).toBe(0.225);

  fireEvent.change(web, { target: { value: '0.19' } });
  expect(web.getAttribute('aria-description')).toContain('Automatic limit: 0.165 mm');
  fireEvent.change(units, { target: { value: 'in' } });
  const inches = screen.getByLabelText<HTMLInputElement>('Foil thickness (in)');
  expect(inches.step).toBe('0.001');
  expect(inches.valueAsNumber).toBeCloseTo(0.15 / 25.4, 11);
  expect(opening.valueAsNumber).toBe(0.225);

  fireEvent.change(inches, { target: { value: '0.006' } });
  expect(web.valueAsNumber).toBe(0.19);
  expect(opening.valueAsNumber).toBe(0.2286);
  fireEvent.change(units, { target: { value: 'mm' } });
  expect(screen.getByLabelText<HTMLInputElement>('Foil thickness (mm)').valueAsNumber).toBeCloseTo(
    0.1524,
    13,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Restore automatic minimum web' }));
  expect(web.valueAsNumber).toBe(0.1674);
  expect(web.hasAttribute('aria-describedby')).toBe(false);
  fireEvent.change(screen.getByLabelText('Foil thickness (mm)'), { target: { value: '0.2' } });
  expect(web.valueAsNumber).toBe(0.215);
  expect(opening.valueAsNumber).toBe(0.3);
});

it('retains fixed limits in earlier saved profiles and restores automatic modes from new profiles', () => {
  const { automaticWeb, automaticOpening, ...legacy } = defaultStencilProfile;
  saveStencilProfile('Manual supplier', { ...legacy, minimumWebMm: 0.22 });
  saveStencilProfile('Automatic supplier', defaultStencilProfile);
  render(createElement(StencilChecksPanel, { layer, onFinding: vi.fn() }));
  const profile = screen.getByLabelText('Saved stencil profile');
  const foil = screen.getByLabelText<HTMLInputElement>('Foil thickness (mm)');
  const web = screen.getByLabelText<HTMLInputElement>('Minimum web (mm)');
  const opening = screen.getByLabelText<HTMLInputElement>('Minimum opening (mm)');
  fireEvent.change(profile, { target: { value: 'Manual supplier' } });
  fireEvent.change(foil, { target: { value: '0.2' } });
  expect(web.valueAsNumber).toBe(0.22);
  expect(opening.valueAsNumber).toBe(0.2);
  fireEvent.change(profile, { target: { value: 'Automatic supplier' } });
  fireEvent.change(foil, { target: { value: '0.2' } });
  expect(web.valueAsNumber).toBe(0.215);
  expect(opening.valueAsNumber).toBe(0.3);
});
