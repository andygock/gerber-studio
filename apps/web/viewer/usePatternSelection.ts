import type { MatchingResult, SelectionItem } from '@gerber-studio/geometry';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type SelectionModifiers, selectOrdered } from '../selection/ordered';
import { searchInWorker } from './matching-worker';
import { applySelection, type SelectionOperation } from './selection';

// Session identity binds item IDs to one active layer/geometry snapshot; callers memoise that boundary.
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
    sourceIds: readonly string[];
    matchIndices: readonly number[];
    matchAnchor: number | null;
  }>({
    owner: session,
    ids: [],
    result: null,
    status: '',
    progress: 0,
    focused: null,
    sourceIds: [],
    matchIndices: [],
    matchAnchor: null,
  });
  const [tolerance, setTolerance] = useState('0.10');
  const [attention, setAttention] = useState<{
    result: MatchingResult | null;
    hovered: number | null;
    flashing: number | null;
    revision: number;
  }>({ result: null, hovered: null, flashing: null, revision: 0 });
  // biome-ignore lint/correctness/useExhaustiveDependencies: a click revision starts the whole pulse sequence; phase changes must not restart it.
  useEffect(() => {
    if (attention.flashing === null) return;
    const target = attention.flashing;
    const timers = [600, 900, 1500, 1800, 2400].map((delay, index) =>
      window.setTimeout(() => {
        setAttention((value) =>
          value.revision === attention.revision
            ? { ...value, flashing: index % 2 === 0 ? null : target }
            : value,
        );
      }, delay),
    );
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [attention.revision]);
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
      sourceIds: [] as readonly string[],
      matchIndices: [] as readonly number[],
      matchAnchor: null,
    }),
    [session],
  );
  // Hide foreign-session state during render, before effects can abort the old Worker.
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
      sourceIds: [] as readonly string[],
      matchIndices: [] as readonly number[],
      matchAnchor: null,
    });
  };
  const clear = () => select([], 'replace');
  const cancel = () => {
    invalidate();
    setState({ ...current, status: 'Cancelled', progress: 0 });
  };
  const run = async () => {
    invalidate();
    // Generation guards settings/selection changes; session identity also guards geometry replaced before effect cleanup.
    const token = generation.current,
      abort = new AbortController();
    controller.current = abort;
    setState({
      ...current,
      result: null,
      status: 'Searching',
      progress: 0,
      focused: null,
      sourceIds: current.ids,
      matchIndices: [],
      matchAnchor: null,
    });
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
      setState({
        ...current,
        result,
        status,
        progress: 1,
        focused: null,
        sourceIds: current.ids,
        matchIndices: [],
        matchAnchor: null,
      });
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
    hovered: attention.result === current.result ? attention.hovered : null,
    flashing: attention.result === current.result ? attention.flashing : null,
    hover: (hovered: number | null) =>
      setAttention((value) => ({ ...value, result: current.result, hovered })),
    select,
    clear,
    cancel,
    run,
    setTolerance: (value: string) => {
      invalidate();
      setTolerance(value);
      setState({ ...current, result: null, status: '', focused: null });
    },
    // Keep correspondence evidence while selecting a whole verified search; normal canvas
    // selection invalidates the result and would lose the pair groups needed by stencil edits.
    selectAllMatches: (includeSource = false) => {
      if (current.result?.status !== 'complete') return;
      const ids = [
        ...new Set([
          ...(includeSource ? current.sourceIds : []),
          ...current.result.matches.flatMap((match) => match.itemIds),
        ]),
      ];
      setState({
        ...current,
        ids,
        matchIndices: current.result.matches.map((_, index) => index),
        matchAnchor: 0,
      });
    },
    focus: (focused: number, modifiers: SelectionModifiers = {}) => {
      if (!current.result) return;
      const chosen = selectOrdered(
        current.result.matches.map((_, index) => index),
        current.matchIndices,
        current.matchAnchor,
        focused,
        modifiers,
      );
      // Selected match rows may overlap; publish the union of their artwork IDs while retaining row selection separately.
      const ids = [
        ...new Set(chosen.ids.flatMap((index) => current.result?.matches[index]?.itemIds ?? [])),
      ];
      setState({ ...current, focused, ids, matchIndices: chosen.ids, matchAnchor: chosen.anchor });
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      setAttention((value) => ({
        ...value,
        result: current.result,
        flashing: reducedMotion ? null : focused,
        revision: value.revision + 1,
      }));
    },
  };
}
export type PatternSelection = ReturnType<typeof usePatternSelection>;
