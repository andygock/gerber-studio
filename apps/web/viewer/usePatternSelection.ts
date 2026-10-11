import type { MatchingResult, SelectionItem } from '@gerber-studio/geometry';
import { useEffect, useMemo, useRef, useState } from 'react';
import { searchInWorker } from './matching-worker';
import { applySelection, type SelectionOperation } from './selection';

export interface SelectionSession {
  readonly items: readonly SelectionItem[];
  readonly layerId: string | null;
  readonly error: string | null;
}
export function usePatternSelection(session: SelectionSession) {
  const [state, setState] = useState<{
    owner: SelectionSession;
    ids: readonly string[];
    result: MatchingResult | null;
    status: string;
    progress: number;
    focused: number | null;
  }>({ owner: session, ids: [], result: null, status: '', progress: 0, focused: null });
  const [tolerance, setTolerance] = useState('0.010');
  const controller = useRef<AbortController | null>(null),
    generation = useRef(0),
    currentSession = useRef(session);
  currentSession.current = session;
  // biome-ignore lint/correctness/useExhaustiveDependencies: cancel work whenever the geometry/layer session changes.
  useEffect(() => {
    generation.current++;
    controller.current?.abort();
    controller.current = null;
    return () => {
      generation.current++;
      controller.current?.abort();
    };
  }, [session]);
  const emptyState = useMemo(
    () => ({
      owner: session,
      ids: [] as readonly string[],
      result: null,
      status: '',
      progress: 0,
      focused: null,
    }),
    [session],
  );
  const current = state.owner === session ? state : emptyState;
  const invalidate = () => {
    generation.current++;
    controller.current?.abort();
    controller.current = null;
  };
  const select = (hits: readonly string[], operation: SelectionOperation) => {
    invalidate();
    setState({
      owner: session,
      ids: applySelection(current.ids, hits, operation),
      result: null,
      status: '',
      progress: 0,
      focused: null,
    });
  };
  const clear = () => select([], 'replace');
  const cancel = () => {
    invalidate();
    setState({ ...current, status: 'Cancelled', progress: 0 });
  };
  const run = async () => {
    invalidate();
    const token = generation.current,
      abort = new AbortController();
    controller.current = abort;
    setState({ ...current, result: null, status: 'Searching', progress: 0, focused: null });
    try {
      const result = await searchInWorker(
        session.items,
        current.ids,
        Number(tolerance),
        abort.signal,
        (progress) => {
          if (generation.current === token && currentSession.current === session)
            setState((state) => ({ ...state, progress }));
        },
      );
      if (generation.current !== token || currentSession.current !== session) return;
      controller.current = null;
      const status =
        result.status === 'incomplete'
          ? `Incomplete: ${result.reason}`
          : result.uncertain
            ? `${result.matches.length} verified matches; ${result.uncertain} unverified at this tolerance`
            : result.matches.length
              ? `${result.matches.length} matches`
              : 'No matches';
      setState({ ...current, result, status, progress: 1, focused: null });
    } catch (error) {
      if (generation.current !== token || currentSession.current !== session) return;
      controller.current = null;
      setState({
        ...current,
        result: null,
        status:
          error instanceof Error
            ? error.name === 'AbortError'
              ? 'Cancelled'
              : error.message
            : 'Search failed',
        progress: 0,
      });
    }
  };
  return {
    ...current,
    tolerance,
    select,
    clear,
    cancel,
    run,
    setTolerance: (value: string) => {
      invalidate();
      setTolerance(value);
      setState({ ...current, result: null, status: '', focused: null });
    },
    focus: (focused: number) => setState({ ...current, focused }),
  };
}
export type PatternSelection = ReturnType<typeof usePatternSelection>;
