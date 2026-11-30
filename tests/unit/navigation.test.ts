import { expect, test } from 'vitest';
import { normalisePreferences } from '../../apps/web/preferences/settings';
import {
  bindingConflicts,
  defaultNavigation,
  effectiveBindings,
  keyChord,
  navigationMenuShortcut,
  normaliseNavigation,
  pointerNavigation,
  resolveNavigationKey,
  wheelPixels,
  wheelZoomFactor,
} from '../../apps/web/viewer/navigation';

test('old and corrupt preferences default to AutoCAD without admitting unknown bindings', () => {
  expect(normalisePreferences({}).navigation).toEqual(defaultNavigation);
  expect(
    normaliseNavigation({
      profile: 'bad',
      zoomSpeed: Infinity,
      bindings: { fit: 'javascript:evil', snap: 'F3', private: 'F4' },
    }),
  ).toEqual({ ...defaultNavigation, bindings: { snap: 'F3' } });
  expect(effectiveBindings(normaliseNavigation({ profile: 'altium' })).fit).toBe('V F');
  expect(
    bindingConflicts({ ...defaultNavigation, bindings: { fit: 'V', previous: 'V P' } }),
  ).toHaveLength(1);
});

test('menu hints follow active profiles and overrides; reserved app keys cannot double-dispatch', () => {
  expect(navigationMenuShortcut(defaultNavigation, 'Fit all')).toBe('F');
  expect(navigationMenuShortcut({ ...defaultNavigation, profile: 'altium' }, 'Fit all')).toBe(
    'V F',
  );
  expect(navigationMenuShortcut({ ...defaultNavigation, profile: 'solidworks' }, 'Zoom in')).toBe(
    'Shift+Z',
  );
  expect(
    navigationMenuShortcut({ ...defaultNavigation, bindings: { fit: 'Alt+F' } }, 'Fit all'),
  ).toBe('Alt+F');
  expect(navigationMenuShortcut({ ...defaultNavigation, bindings: { fit: '' } }, 'Fit all')).toBe(
    '',
  );
  expect(normaliseNavigation({ bindings: { fit: 'Ctrl+S', window: 'Alt+W' } }).bindings).toEqual({
    window: 'Alt+W',
  });
});

test('sequences expire and unsupported 3D modifiers do not become pan', () => {
  const settings = { ...defaultNavigation, profile: 'altium' as const };
  const first = resolveNavigationKey(settings, 'V', null, 100);
  expect(resolveNavigationKey(settings, 'F', first.pending, 200).action).toBe('fit');
  expect(resolveNavigationKey(settings, 'F', first.pending, 2000).action).toBeNull();
  expect(resolveNavigationKey(settings, 'D', first.pending, 200).action).toBe('fit');
  expect(
    pointerNavigation('fusion360', { button: 1, shiftKey: true, ctrlKey: false, altKey: false }),
  ).toBeNull();
});
test('the move-to-new-layer sequence is reserved and requires idle canvas availability', () => {
  expect(normaliseNavigation({ bindings: { fit: 'M', window: 'M N' } }).bindings).toEqual({});
  expect(resolveNavigationKey(defaultNavigation, 'M', null, 100).handled).toBe(false);
  const first = resolveNavigationKey(defaultNavigation, 'M', null, 100, true);
  expect(resolveNavigationKey(defaultNavigation, 'N', first.pending, 200, true).action).toBe(
    'moveToNew',
  );
  expect(resolveNavigationKey(defaultNavigation, 'N', first.pending, 1300, true).action).toBeNull();
});
test('wheel units, direction and zoom overrides preserve finite reciprocal scale factors', () => {
  expect(wheelPixels({ deltaX: 2, deltaY: 3, deltaMode: 1 }, 640)).toEqual({ x: 32, y: 48 });
  expect(wheelPixels({ deltaX: 0, deltaY: 2, deltaMode: 2 }, 640).y).toBe(1000);
  expect(wheelZoomFactor(defaultNavigation, -100)).toBeGreaterThan(1);
  expect(wheelZoomFactor({ ...defaultNavigation, reverseZoom: true }, -100)).toBeLessThan(1);
  expect(wheelZoomFactor({ ...defaultNavigation, profile: 'solidworks' }, -100)).toBeLessThan(1);
  expect(
    wheelZoomFactor(defaultNavigation, -100) * wheelZoomFactor(defaultNavigation, 100),
  ).toBeCloseTo(1);
  expect(keyChord({ key: 'z', ctrlKey: true, altKey: false, shiftKey: true })).toBe('Ctrl+Shift+Z');
});
