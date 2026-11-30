// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, useState } from 'react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { ExportSettingsDialog } from '../../apps/web/export/ExportSettingsDialog';
import { defaultPreferences } from '../../apps/web/preferences/settings';

afterEach(cleanup);
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

it('shows only the chosen format, retains its settings and keeps single-file browsing separate from ZIP preferences', () => {
  function Settings() {
    const [svgMode, setSvgMode] = useState<'artwork' | 'outlines'>('artwork');
    const [svgUnits, setSvgUnits] = useState<'mm' | 'in'>('mm');
    const [dxfMode, setDxfMode] = useState<'outlines' | 'filled'>('outlines');
    const [dxfUnits, setDxfUnits] = useState<'mm' | 'in'>('mm');
    const [pdf, setPdf] = useState(defaultPreferences.exports.pdf);
    const [batchFormat, setBatchFormat] = useState<'svg' | 'dxf' | 'pdf' | 'gbr'>('svg');
    const [arrangement, setArrangement] = useState<'individual' | 'grouped'>('individual');
    return createElement(ExportSettingsDialog, {
      svgMode,
      setSvgMode,
      svgUnits,
      setSvgUnits,
      dxfMode,
      setDxfMode,
      dxfUnits,
      setDxfUnits,
      pdf,
      setPdf: (patch) => setPdf({ ...pdf, ...patch }),
      batchFormat,
      setBatchFormat,
      arrangement,
      setArrangement,
      onClose: vi.fn(),
    });
  }
  render(createElement(Settings));
  expect(screen.queryByLabelText('PDF mode')).toBeNull();
  expect(screen.queryByLabelText('DXF mode')).toBeNull();
  expect(screen.queryByLabelText('Batch arrangement')).toBeNull();
  fireEvent.change(screen.getByLabelText('SVG units'), { target: { value: 'in' } });
  fireEvent.change(screen.getByLabelText('Export format'), { target: { value: 'pdf' } });
  expect(screen.queryByLabelText('SVG units')).toBeNull();
  expect(screen.getByLabelText('Output summary').textContent).toContain('1:1');
  fireEvent.change(screen.getByLabelText('Export scope'), { target: { value: 'zip' } });
  expect((screen.getByLabelText('Export format') as HTMLSelectElement).value).toBe('svg');
  expect((screen.getByLabelText('SVG units') as HTMLSelectElement).value).toBe('in');
  fireEvent.change(screen.getByLabelText('Export format'), { target: { value: 'dxf' } });
  fireEvent.change(screen.getByLabelText('Batch arrangement'), { target: { value: 'grouped' } });
  expect(screen.getByLabelText('Output summary').textContent).toContain('ZIP, grouped layers');
  fireEvent.change(screen.getByLabelText('Export scope'), { target: { value: 'single' } });
  expect((screen.getByLabelText('Export format') as HTMLSelectElement).value).toBe('pdf');
});
