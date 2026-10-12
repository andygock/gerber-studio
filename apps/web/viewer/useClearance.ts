import { useEffect, useState } from 'react';
import type { ClearanceResult } from './clearance';
import { clearanceInWorker } from './clearance-worker';
import type { SnapTarget } from './measurements';

// Query immutable item geometry off-thread; changing targets invalidates the previous query.
export function useClearance(enabled: boolean, targets: readonly SnapTarget[]) {
  const [state, setState] = useState<{
    result: ClearanceResult | null;
    error: string | null;
    busy: boolean;
  }>({ result: null, error: null, busy: false });
  useEffect(() => {
    const a = targets[0]?.pick?.geometry,
      b = targets[1]?.pick?.geometry;
    if (!enabled || !a || !b) {
      setState({ result: null, error: null, busy: false });
      return;
    }
    const controller = new AbortController();
    setState({ result: null, error: null, busy: true });
    void clearanceInWorker(a, b, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setState({ result, error: null, busy: false });
      },
      (cause: unknown) => {
        if (!controller.signal.aborted)
          setState({
            result: null,
            error: cause instanceof Error ? cause.message : 'Clearance failed.',
            busy: false,
          });
      },
    );
    // Gate both promise outcomes as well as terminating work: completion can race with cleanup.
    return () => controller.abort();
  }, [enabled, targets]);
  return state;
}
