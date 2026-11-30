import type { MatchingResult, SelectionItem } from '@gerber-studio/geometry';
import { useEffect, useMemo, useRef, useState } from 'react';
import { defaultPreferences } from '../preferences/settings';
import { type SelectionModifiers, selectOrdered } from '../selection/ordered';
import { searchInWorker } from './matching-worker';
import {
  defaultPairFilters,
  disjointPairs,
  filterPairs,
  matchingPairs,
  type PairFilters,
  pairMembership,
  proposePairs,
} from './pair-matching';
import { applySelection, type SelectionOperation } from './selection';
import { finiteNumberText, useSessionSetting } from './session-setting';

// Session identity binds item IDs to one active layer/geometry snapshot; callers memoise that boundary.
export interface SelectionSession {
  readonly items: readonly SelectionItem[];
  readonly layerId: string | null;
  readonly error: string | null;
}
const emptyComponents = new Map<string, string>();
export function usePatternSelection(
  session: SelectionSession,
  components: ReadonlyMap<string, string> = emptyComponents,
  defaultTolerance = defaultPreferences.matchingTolerance,
) {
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
    sourceSelected: boolean;
    pairFilters: PairFilters;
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
    sourceSelected: false,
    pairFilters: defaultPairFilters,
  });
  // A tool override lasts for this tab. Preferences supply the default in a fresh session.
  const [toleranceOverride, setTolerance] = useSessionSetting<string | null>(
    'matching.tolerance',
    null,
    (value) =>
      value !== null && finiteNumberText(value) && Number(value) > 0.000002 && Number(value) <= 1,
  );
  const tolerance = toleranceOverride ?? String(defaultTolerance);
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
      sourceSelected: false,
      pairFilters: defaultPairFilters,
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
    const ids = applySelection(current.ids, hits, operation);
    setState({
      owner: session,
      ids,
      result: null,
      status: '',
      progress: 0,
      focused: null,
      sourceIds: [] as readonly string[],
      matchIndices: [] as readonly number[],
      matchAnchor: null,
      sourceSelected: false,
      pairFilters: defaultPairFilters,
    });
    return ids;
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
      sourceSelected: false,
      pairFilters: defaultPairFilters,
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
        sourceSelected: true,
        pairFilters: defaultPairFilters,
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
  const pairData = useMemo(() => {
    const pairs = matchingPairs(current.result, current.sourceIds);
    const filtered = filterPairs(pairs, session.items, current.pairFilters, components);
    return { pairs, ...filtered, membership: pairMembership(pairs) };
  }, [current.result, current.sourceIds, current.pairFilters, session.items, components]);
  const pairReview = useMemo(() => {
    if (!pairData.pairs.length) return null;
    const keys = [...(current.sourceSelected ? [-1] : []), ...current.matchIndices];
    const selectedKeys = new Set(keys);
    const accepted = pairData.pairs.filter((pair) => selectedKeys.has(pair.key));
    const occupied = new Map(
      accepted.flatMap((pair) => pair.ids.map((id) => [id, pair.key] as const)),
    );
    const eligibleKeys = new Set(pairData.eligible.map((pair) => pair.key));
    const blocked = new Map(
      pairData.pairs.map((pair) => [
        pair.key,
        [
          ...new Set(
            pair.ids.flatMap((id) =>
              occupied.has(id) && occupied.get(id) !== pair.key ? [occupied.get(id) as number] : [],
            ),
          ),
        ],
      ]),
    );
    const proposal = proposePairs(pairData.eligible, keys);
    const proposedKeys = new Set(proposal);
    return {
      ...pairData,
      keys,
      selectedKeys,
      accepted,
      occupied,
      blocked,
      eligibleKeys,
      proposal,
      proposed: pairData.eligible.filter((pair) => proposedKeys.has(pair.key)),
      overlaps: [...pairData.membership.values()].some((members) => members.length > 1),
      available: pairData.eligible.filter(
        (pair) => !selectedKeys.has(pair.key) && !blocked.get(pair.key)?.length,
      ).length,
      excluded: pairData.eligible.filter(
        (pair) => !selectedKeys.has(pair.key) && !!blocked.get(pair.key)?.length,
      ).length,
    };
  }, [pairData, current.sourceSelected, current.matchIndices]);
  const acceptedPairs = useMemo(
    () => pairReview?.accepted.map((pair) => pair.ids) ?? [],
    [pairReview],
  );
  // A search has one shape by definition. Retain each selected occurrence's complete membership.
  const matchedGroups = useMemo(
    () =>
      current.result
        ? [
            ...(current.sourceSelected ? [current.sourceIds] : []),
            ...current.matchIndices.flatMap((index) => {
              const match = current.result?.matches[index];
              return match ? [match.itemIds] : [];
            }),
          ]
        : [],
    [current.result, current.sourceSelected, current.sourceIds, current.matchIndices],
  );
  const publishPairs = (keys: readonly number[], extra: Partial<typeof current> = {}) => {
    const wanted = new Set(keys);
    const accepted = pairData.pairs.filter((pair) => wanted.has(pair.key));
    setState({
      ...current,
      ...extra,
      ids: [...new Set(accepted.flatMap((pair) => pair.ids))],
      sourceSelected: wanted.has(-1),
      matchIndices: keys.filter((key) => key >= 0),
    });
  };
  return {
    ...current,
    pairReview,
    acceptedPairs,
    matchedGroups,
    setPairFilters: (filters: PairFilters) => {
      // Filters cannot leave hidden targets accepted for an edit. They never
      // destroy geometric evidence; removing a filter restores its candidate rows.
      const filtered = filterPairs(pairData.pairs, session.items, filters, components);
      const eligible = new Set(filtered.eligible.map((pair) => pair.key));
      publishPairs(
        (pairReview?.keys ?? []).filter((key) => eligible.has(key)),
        { pairFilters: filters, focused: null },
      );
    },
    toggleSourcePair: () => {
      if (!pairReview?.eligibleKeys.has(-1)) return;
      publishPairs(
        disjointPairs(
          pairData.eligible,
          current.sourceSelected
            ? pairReview.keys.filter((key) => key !== -1)
            : [-1, ...pairReview.keys],
        ),
      );
    },
    clearPairChoices: () => publishPairs([]),
    selectNonOverlapping: () => {
      if (current.result?.status === 'complete' && pairReview) publishPairs(pairReview.proposal);
    },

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
      if (pairReview) {
        const locked =
          includeSource && pairReview.eligibleKeys.has(-1)
            ? [-1, ...pairReview.keys]
            : pairReview.keys;
        publishPairs(proposePairs(pairData.eligible, disjointPairs(pairData.eligible, locked)));
        return;
      }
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
        sourceSelected: includeSource,
      });
    },
    focus: (focused: number, modifiers: SelectionModifiers = {}) => {
      if (!current.result) return;
      const chosen = selectOrdered(
        current.result.matches.map((_, index) => index),
        current.matchIndices,
        current.matchAnchor,
        focused,
        pairReview && !modifiers.shiftKey ? { ...modifiers, ctrlKey: true } : modifiers,
      );
      if (pairReview) {
        if (!pairReview.eligibleKeys.has(focused)) return;
        const priority = [
          ...(chosen.ids.includes(focused) ? [focused] : []),
          ...(current.sourceSelected ? [-1] : []),
          ...current.matchIndices.filter((key) => chosen.ids.includes(key)),
          ...chosen.ids,
        ];
        publishPairs(disjointPairs(pairData.eligible, priority), {
          focused,
          matchAnchor: chosen.anchor,
        });
      } else {
        // Selected match rows may overlap; publish the union of their artwork IDs while retaining row selection separately.
        const ids = [
          ...new Set(chosen.ids.flatMap((index) => current.result?.matches[index]?.itemIds ?? [])),
        ];
        setState({
          ...current,
          focused,
          ids,
          matchIndices: chosen.ids,
          matchAnchor: chosen.anchor,
          sourceSelected: false,
        });
      }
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
