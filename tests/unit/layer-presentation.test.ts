// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, useState } from 'react';
import { afterEach, expect, test } from 'vitest';
import { newArtworkLayer } from '../../apps/web/artwork/layers';
import { LayersPanel } from '../../apps/web/layers/LayersPanel';

afterEach(cleanup);
test('eye and square synchronise mixed selected groups to the clicked row new state', () => {
  function Harness() {
    const [layers, setLayers] = useState([
      { ...newArtworkLayer('a', 'A'), visible: true, viewMode: 'filled' as const },
      { ...newArtworkLayer('b', 'B'), visible: false, viewMode: 'outlines' as const },
      newArtworkLayer('c', 'C'),
    ]);
    return createElement(LayersPanel, {
      layers,
      selected: 'a',
      selectedIds: ['a', 'b'],
      details: 'Properties',
      hasObjectSelection: false,
      onSelectObjects: () => {},
      onSelect: () => {},
      onRemove: () => {},
      onReorder: () => {},
      onExport: () => {},
      onFiles: () => {},
      onUpdate: (id, patch) =>
        setLayers((current) =>
          current.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer)),
        ),
    });
  }
  render(createElement(Harness));
  expect(
    (screen.getByRole('button', { name: 'Toggle drawing style A' }) as HTMLButtonElement).style
      .color,
  ).toBe('rgb(142, 225, 191)');
  const visible = (name: string) =>
    (screen.getByLabelText(`Visible ${name}`) as HTMLInputElement).checked;
  const outlined = (name: string) =>
    screen
      .getByRole('button', { name: `Toggle drawing style ${name}` })
      .getAttribute('aria-pressed') === 'true';
  fireEvent.click(screen.getByLabelText('Visible B'));
  expect(visible('A')).toBe(true);
  expect(visible('B')).toBe(true);
  fireEvent.click(screen.getByLabelText('Visible A'));
  expect(visible('A')).toBe(false);
  expect(visible('B')).toBe(false);
  expect(visible('C')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Toggle drawing style B' }));
  expect(outlined('A')).toBe(false);
  expect(outlined('B')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Toggle drawing style A' }));
  expect(outlined('A')).toBe(true);
  expect(outlined('B')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Toggle drawing style B' }));
  fireEvent.click(screen.getByRole('button', { name: 'Toggle drawing style C' }));
  expect(outlined('A')).toBe(false);
  expect(outlined('B')).toBe(false);
  expect(outlined('C')).toBe(true);
});
