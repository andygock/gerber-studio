// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import {
  defaultPreferences,
  normalisePreferences,
  preferenceKey,
  readPreferences,
} from '../../apps/web/preferences/settings';
import { usePreferences } from '../../apps/web/preferences/usePreferences';
import { defaultNavigation } from '../../apps/web/viewer/navigation';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

test('defaults matching to 0.02 mm while preserving explicitly saved tolerances', () => {
  expect(defaultPreferences.matchingTolerance).toBe(0.02);
  expect(normalisePreferences({}).matchingTolerance).toBe(0.02);
  expect(normalisePreferences({ matchingTolerance: NaN }).matchingTolerance).toBe(0.02);
  expect(normalisePreferences({ matchingTolerance: 0.1 }).matchingTolerance).toBe(0.1);
  expect(readPreferences({ getItem: () => null }).matchingTolerance).toBe(0.02);
  expect(
    readPreferences({
      getItem: () => JSON.stringify({ version: 1, preferences: { matchingTolerance: 0.05 } }),
    }).matchingTolerance,
  ).toBe(0.05);
});

test('validates corrupt, oversized and future settings without carrying unknown data', () => {
  expect(
    normalisePreferences({
      leftWidth: -1,
      crosshair: false,
      rightWidth: Infinity,
      exports: { svgUnits: 'bad' },
      source: 'private',
    }),
  ).toEqual({ ...defaultPreferences, crosshair: false });
  expect(readPreferences({ getItem: () => '{' })).toEqual(defaultPreferences);
  expect(normalisePreferences({ grid: { enabled: true, spacingMm: 2 } }).grid).toMatchObject({
    units: 'mm',
    spacingMm: 2,
  });
  expect(
    normalisePreferences({ grid: { units: 'in', spacingMm: 2.54, majorEvery: 10 } }).grid,
  ).toMatchObject({ units: 'in', spacingMm: 2.54, majorEvery: 10 });
  expect(
    readPreferences({
      getItem: () => JSON.stringify({ version: 99, preferences: { crosshair: false } }),
    }),
  ).toEqual(defaultPreferences);
});
test('reloads browser preferences and remains usable when writes are blocked', () => {
  const first = renderHook(usePreferences);
  act(() =>
    first.result.current.update({
      leftWidth: 340,
      crosshair: false,
      navigation: { ...defaultNavigation, profile: 'altium', bindings: { fit: 'Alt+F' } },
    }),
  );
  expect(JSON.parse(localStorage.getItem(preferenceKey) ?? '{}').preferences.leftWidth).toBe(340);
  first.unmount();
  const second = renderHook(usePreferences);
  expect(second.result.current.preferences.crosshair).toBe(false);
  expect(second.result.current.preferences.navigation).toMatchObject({
    profile: 'altium',
    bindings: { fit: 'Alt+F' },
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  act(() => second.result.current.update({ leftWidth: 360 }));
  expect(second.result.current.preferences.leftWidth).toBe(360);
  expect(second.result.current.persistent).toBe(false);
});

test('persists geometric running snaps while rejecting procedural modes and unknown values', () => {
  expect(
    normalisePreferences({
      snapModes: ['midpoint', 'node', 'midpoint', 'parallel', 'from', 'bogus'],
    }).snapModes,
  ).toEqual(['midpoint', 'node']);
  expect(normalisePreferences({ snapModes: [] }).snapModes).toEqual([]);
  expect(normalisePreferences({}).snapModes).toEqual(defaultPreferences.snapModes);
  const first = renderHook(usePreferences);
  act(() => first.result.current.update({ snapModes: ['midpoint', 'intersection'] }));
  first.unmount();
  const second = renderHook(usePreferences);
  expect(second.result.current.preferences.snapModes).toEqual(['midpoint', 'intersection']);
});
