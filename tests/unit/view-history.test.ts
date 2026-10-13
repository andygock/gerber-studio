// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { initialCamera } from '../../apps/web/viewer/camera';
import { useViewCamera } from '../../apps/web/viewer/useViewCamera';

afterEach(cleanup);
test('one drag is one previous view; repeated Previous consumes independent bounded snapshots', () => {
  const { result } = renderHook(() => useViewCamera(initialCamera));
  act(() => {
    result.current.setCamera({ centre: { x: 3, y: 4 }, pixelsPerMm: 2 }, 'gesture');
    result.current.setCamera({ centre: { x: 5, y: 6 }, pixelsPerMm: 3 }, 'gesture');
    result.current.endGesture();
    result.current.setCamera({ centre: { x: 7, y: 8 }, pixelsPerMm: 4 });
  });
  act(() => result.current.previous());
  expect(result.current.camera).toEqual({ centre: { x: 5, y: 6 }, pixelsPerMm: 3 });
  act(() => result.current.previous());
  expect(result.current.camera).toEqual(initialCamera);
  expect(result.current.canPrevious).toBe(false);
  act(() => result.current.setCamera(initialCamera));
  expect(result.current.canPrevious).toBe(false);
});
test('wheel bursts coalesce and history retains only 50 views', () => {
  const { result } = renderHook(() => useViewCamera(initialCamera));
  act(() => {
    result.current.setCamera({ ...initialCamera, pixelsPerMm: 2 }, 'wheel');
    result.current.setCamera({ ...initialCamera, pixelsPerMm: 3 }, 'wheel');
    result.current.previous();
  });
  expect(result.current.camera).toEqual(initialCamera);
  act(() => {
    for (let n = 1; n <= 60; n++)
      result.current.setCamera({ ...initialCamera, pixelsPerMm: n + 1 });
    for (let n = 0; n < 51; n++) result.current.previous();
  });
  expect(result.current.camera.pixelsPerMm).toBe(11);
});
