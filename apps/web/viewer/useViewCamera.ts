'use client';
import { type SetStateAction, useCallback, useRef, useState } from 'react';
import type { Camera } from './camera';

const sameCamera = (a: Camera, b: Camera) =>
  a.pixelsPerMm === b.pixelsPerMm && a.centre.x === b.centre.x && a.centre.y === b.centre.y;
// View history is independent of artwork undo and project persistence. Coalesce one drag or wheel
// burst into one previous view, retain at most 50 snapshots and never record no-op/clamped updates.
export function useViewCamera(initial: Camera) {
  const [camera, publish] = useState(initial);
  const [historySize, setHistorySize] = useState(0);
  const current = useRef(initial),
    history = useRef<Camera[]>([]);
  const group = useRef<{ kind: string; time: number } | null>(null);
  const endGesture = useCallback(() => {
    group.current = null;
  }, []);
  const setCamera = useCallback((value: SetStateAction<Camera>, kind?: 'wheel' | 'gesture') => {
    const next = typeof value === 'function' ? value(current.current) : value;
    if (sameCamera(current.current, next)) return;
    const now = performance.now();
    if (
      !kind ||
      group.current?.kind !== kind ||
      (kind === 'wheel' && now - group.current.time > 400)
    ) {
      history.current = [...history.current.slice(-49), current.current];
      setHistorySize(history.current.length);
    }
    group.current = kind ? { kind, time: now } : null;
    current.current = next;
    publish(next);
  }, []);
  const previous = useCallback(() => {
    const saved = history.current.pop();
    if (!saved) return;
    group.current = null;
    current.current = saved;
    publish(saved);
    setHistorySize(history.current.length);
  }, []);
  return { camera, setCamera, previous, canPrevious: historySize > 0, endGesture };
}
