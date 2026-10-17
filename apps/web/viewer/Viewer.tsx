'use client';

import {
  type GeometryDocument,
  marqueeItems,
  SelectionIndex,
  selectionItems,
  unionBounds,
} from '@gerber-studio/geometry';
import { drawGeometry, strokeGeometry } from '@gerber-studio/renderer';
import type {
  BoardDocument,
  BoundsMm,
  DrawingArray,
  DrawingDefinition,
  DrawingPrimitive,
  PointMm,
} from '@gerber-studio/shared';
import { type Ref, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { primitiveVertices, resolveDrawingDefinitions } from '../artwork/drawing';
import { artworkSubset } from '../artwork/geometry';
import { breakPath, extendPath, trimPath } from '../artwork/path-editing';
import { type ReplacementOverlay, ReplacementPanel } from '../artwork/ReplacementPanel';
import { type ArtworkEditing, isEditingText } from '../artwork/types';
import { LibraryPanel } from '../library/LibraryPanel';
import type { LibraryRevision, LibraryRule } from '../library/model';
import type { Preferences } from '../preferences/settings';
import { type ProjectView, restorePins, serialisePins } from '../project/codec';
import { ArrayPanel } from './ArrayPanel';
import { CommandLine, type CommandLineHandle } from './CommandLine';
import { type ComparisonOverlay, ComparisonPanel } from './ComparisonPanel';
import { ContextMenu } from './ContextMenu';
import {
  type Camera,
  fitCamera,
  initialCamera,
  measurement,
  panCamera,
  screenToWorld,
  worldToScreen,
  zoomCamera,
} from './camera';
import { type CoordinateFrame, parseCoordinate, toLocal, worldFrame } from './coordinates';
import { DCodesPanel } from './DCodesPanel';
import { DrawingDimensions } from './DrawingDimensions';
import { DrawingPanel } from './DrawingPanel';
import { DrawingToolbar } from './DrawingToolbar';
import { DrawingVertexGrips } from './DrawingVertexGrips';
import { DynamicDrawingInput, type DynamicDrawingInputHandle } from './DynamicDrawingInput';
import { dcodeHighlightColour, drawDcodeHighlights } from './dcode-highlight';
import {
  constrainDrawingPoint,
  type DrawingInput,
  type DrawingKind,
  drawingDimension,
  drawingLengthPoint,
  drawingPoint,
  drawingPrompt,
  drawingTools,
  finishPolyline,
  lockedDrawingPoint,
} from './drawing-input';
import { cycleGrid, defaultGrid, drawGrid, gridDisplaySpacing, gridPlan } from './grid';
import { InspectorPanel } from './InspectorPanel';
import {
  type InspectPick,
  inspectionHits,
  inspectionLayers,
  type RelatedCriterion,
  relatedSources,
  relatedValue,
} from './inspection';
import { type MeasurementKind, MeasurementPanel } from './MeasurementPanel';
import { type MenuAction, MenuBar } from './MenuBar';
import { MovePanel, type MoveTarget } from './MovePanel';
import { centreHit, type SnapTarget, snapPoint } from './measurements';
import {
  defaultNavigation,
  keyChord,
  navigationMenuShortcut,
  navigationProfiles,
  pointerNavigation,
  resolveNavigationKey,
  wheelPixels,
  wheelZoomFactor,
} from './navigation';
import { drawOrigin } from './origin';
import { PaneBoundary } from './PaneBoundary';
import { PanelGroup } from './PanelGroup';
import { PatternPanel } from './PatternPanel';
import { pairAlternatives, suppliedPairComponents } from './pair-matching';
import type { PinnedMeasurement } from './pinned-measurements';
import { StencilChecksPanel } from './StencilChecksPanel';
import { StencilPanel } from './StencilPanel';
import { StencilReviewHost, StencilReviewProvider } from './StencilReviewDock';
import {
  crossingItems,
  type SelectionOperation,
  selectionOperation,
  selectionRectangle,
} from './selection';
import { drawPairConnectors, drawSelectionCorners, highlightColours } from './selection-highlight';
import { type SnapMode, type SnapOverride, snapLabels, snapModes } from './snap-geometry';
import { drawSnapMarker } from './snap-marker';
import { availableToolTabs } from './tool-context';
import { useClearance } from './useClearance';
import { usePatternSelection } from './usePatternSelection';
import { useViewCamera } from './useViewCamera';
import styles from './Viewer.module.css';

// External imports and clipboard UI delegate camera/placement actions to the viewer owner.
export interface ViewerCommands {
  fit: (bounds: BoundsMm) => void;
  paste: (layerId?: string | null) => void;
}

// Real geometric snaps retain their exact world location. Constraints only modify unsnapped line/vertex picks.
function constrainDraftTarget(
  target: SnapTarget | null,
  input: DrawingInput | null,
  ortho: boolean,
  increment: number,
): SnapTarget | null {
  const base = input?.points.at(-1);
  if (
    !target ||
    !input ||
    !base ||
    input.kind === 'rectangle' ||
    input.kind === 'circle' ||
    target.mode
  )
    return target;
  return {
    ...target,
    point: constrainDrawingPoint(target.point, base, input.frame, ortho, increment),
  };
}

// Consumes canonical board geometry without modifying it; editing is delegated to the session owner.
export function Viewer({
  board,
  preferences,
  onPreferences,
  onShowPreferences,
  onInspect,
  activeLayerId = null,
  menuHost,
  applicationMenus = [],
  editing,
  initialProjectView,
  onProjectView,
  handleRef,
  stencilOperationRequest,
}: {
  stencilOperationRequest?: { layerId: string; operationId: string; nonce: string } | null;
  handleRef?: Ref<ViewerCommands>;
  board: BoardDocument<GeometryDocument>;
  preferences?: Preferences;
  onPreferences?: (patch: Partial<Preferences>) => void;
  onShowPreferences?: () => void;
  editing?: ArtworkEditing;
  onInspect: (id: string) => void;
  activeLayerId?: string | null;
  menuHost?: HTMLElement | null;
  applicationMenus?: readonly { label: string; actions: readonly MenuAction[] }[];
  initialProjectView?: ProjectView | undefined;
  onProjectView?: (view: ProjectView) => void;
}) {
  // UCS is a session drafting frame; canonical geometry and exports always stay in WCS.
  const [frame, setFrame] = useState<CoordinateFrame>(worldFrame);
  const lastPoint = useRef<PointMm>({ x: 0, y: 0 });
  const [coordinatePrompt, setCoordinatePrompt] = useState<'origin' | 'angle' | null>(null);
  // A prompt owns the selected immutable layer; changing layers/geometry invalidates unfinished drawing.
  const [drawingInput, setDrawingInput] = useState<
    | (DrawingInput & { layerId: string; geometry: GeometryDocument; polarity: 'dark' | 'clear' })
    | null
  >(null);
  const [drawingWidth, setDrawingWidth] = useState(1);
  const dynamicInput = useRef<DynamicDrawingInputHandle>(null);
  const [dynamicLock, setDynamicLock] = useState<{
    points: readonly PointMm[];
    values: readonly string[];
    diameter: boolean;
  } | null>(null);
  const [pathOperation, setPathOperation] = useState<{
    kind: 'trim' | 'extend' | 'break';
    selected: DrawingDefinition;
    boundary: DrawingDefinition;
    layerId: string;
    owner: GeometryDocument;
  } | null>(null);
  const [drawingSelection, setDrawingSelection] = useState<{ layerId: string; id: string } | null>(
    null,
  );
  const [ortho, setOrtho] = useState(false);
  const [arrayKind, setArrayKind] = useState<DrawingArray['kind']>('rectangular');
  const [polarIncrement, setPolarIncrement] = useState(0);
  const lastPolarIncrement = useRef(45);
  const setIncrement = (angle: number) => {
    setPolarIncrement(angle);
    if (angle > 0) lastPolarIncrement.current = angle;
  };
  const [drawingPolarity, setDrawingPolarity] = useState<'dark' | 'clear'>('dark');
  const [comparison, setComparison] = useState<ComparisonOverlay | null>(null);
  const [dcodeHighlights, setDcodeHighlights] = useState<readonly InspectPick[]>([]);
  const [localOrigin, setLocalOrigin] = useState(true);
  const showOrigin = preferences?.showOrigin ?? localOrigin;
  const setShowOrigin = (value: boolean) => {
    setLocalOrigin(value);
    onPreferences?.({ showOrigin: value });
  };
  const originActions: readonly MenuAction[] = [
    {
      label: 'Set UCS origin',
      run: () => {
        setDrawingInput(null);
        setPlacement(null);
        setProcedure(null);
        setSnapOverride(null);
        setZoomTool(null);
        setCoordinatePrompt('origin');
        canvas.current?.focus();
      },
    },
    { label: 'World coordinate system', run: () => setFrame(worldFrame) },
    { label: 'Show origin', checked: showOrigin, run: () => setShowOrigin(!showOrigin) },
    {
      label: 'Go to origin',
      run: () => setCamera((current) => ({ ...current, centre: frame.origin })),
    },
  ];
  const [localGrid, setLocalGrid] = useState(defaultGrid);
  const grid = preferences?.grid ?? localGrid;
  const setGrid = (value: typeof defaultGrid) => {
    setLocalGrid(value);
    onPreferences?.({ grid: value });
  };
  const gridActions: readonly MenuAction[] = [
    {
      label: 'Grid',
      checked: grid.enabled,
      run: () => setGrid(cycleGrid(grid)),
    },
    { label: 'Grid options…', disabled: !onShowPreferences, run: () => onShowPreferences?.() },
  ];
  const [localWidth, setLocalWidth] = useState(280);
  const rightWidth = preferences?.rightWidth ?? localWidth;
  const setRightWidth = (width: number) => {
    setLocalWidth(width);
    onPreferences?.({ rightWidth: width });
  };
  const [dockTab, setDockTab] = useState('matching');
  const libraryReturnTab = useRef('matching');
  const canvas = useRef<HTMLCanvasElement>(null);
  const [viewport, setViewport] = useState({ width: 800, height: 600 });
  const viewportMeasured = useRef(false);
  // Only an empty workspace arms automatic fitting. Existing/restored projects retain their camera.
  const fitFirstArtwork = useRef(board.layers.length === 0);
  const {
    camera,
    setCamera,
    previous: previousView,
    canPrevious,
    endGesture,
  } = useViewCamera(initialProjectView?.camera ?? initialCamera);
  const [zoomTool, setZoomTool] = useState<'window' | 'realtime' | null>(null);
  const navigation = preferences?.navigation ?? defaultNavigation;
  const profile = navigationProfiles[navigation.profile];
  const pendingKey = useRef<{ chord: string; time: number } | null>(null);
  const commandLine = useRef<CommandLineHandle>(null);
  const lastMiddle = useRef<{ point: PointMm; time: number } | null>(null);
  const suppressContext = useRef(false);
  const [mode, setMode] = useState<'pan' | 'measure' | 'inspect' | 'select'>('select');
  // Tool changes reveal their controls; tab changes keep canvas interaction in the matching tool mode.
  useEffect(() => {
    setDockTab((previous) =>
      mode === 'measure'
        ? 'measure'
        : mode === 'inspect'
          ? 'inspect'
          : ['array', 'drawing', 'replacement', 'move', 'comparison', 'dcodes'].includes(previous)
            ? previous
            : 'matching',
    );
  }, [mode]);
  const [cursor, setCursor] = useState<PointMm>({ x: 0, y: 0 });
  const [localCrosshair, setLocalCrosshair] = useState(true);
  const crosshair = preferences?.crosshair ?? localCrosshair;
  const setCrosshair = (value: boolean) => {
    setLocalCrosshair(value);
    onPreferences?.({ crosshair: value });
  };
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [navigationNotice, setNavigationNotice] = useState('');
  const closeContextMenu = (restoreFocus: boolean) => {
    setContextMenu(null);
    if (restoreFocus) canvas.current?.focus();
  };
  const [targets, setTargets] = useState<readonly SnapTarget[]>([]);
  const points = useMemo(() => targets.map((target) => target.point), [targets]);
  const [measurementKind, setMeasurementKind] = useState<MeasurementKind>('point');
  const clearance = useClearance(measurementKind === 'clearance', targets);
  const renderedPoints = useMemo(
    () => (clearance.result ? [clearance.result.a, clearance.result.b] : points),
    [clearance.result, points],
  );
  const [localSnapModes, setLocalSnapModes] = useState<readonly SnapMode[]>([
    'geometric-center',
    'center',
    'endpoint',
    'nearest',
  ]);
  const runningSnaps = preferences?.snapModes ?? localSnapModes;
  const setRunningSnaps = (modes: readonly SnapMode[]) => {
    setLocalSnapModes(modes);
    onPreferences?.({ snapModes: modes });
  };
  const [snapCycle, setSnapCycle] = useState(0);
  const [snapOverride, setSnapOverride] = useState<SnapOverride | null>(null);
  // Procedural point acquisition temporarily holds input; no intermediate point edits artwork.
  const [procedure, setProcedure] = useState<{
    kind: 'm2p' | 'from';
    first: PointMm | null;
  } | null>(null);
  const [overrideMenu, setOverrideMenu] = useState(false);
  const [localSnapping, setLocalSnapping] = useState(true);
  const snapping = preferences?.snapping ?? localSnapping;
  const setSnapping = (value: boolean) => {
    setLocalSnapping(value);
    onPreferences?.({ snapping: value });
  };
  const [targetLayer, setTargetLayer] = useState('');
  const [drawMs, setDrawMs] = useState(0);
  const [replacementOverlay, setReplacementOverlay] = useState<ReplacementOverlay | null>(null);
  const [stencilTemplateRequest, setStencilTemplateRequest] =
    useState<Parameters<typeof StencilPanel>[0]['templateRequest']>(null);
  const [stencilTargetRequest, setStencilTargetRequest] = useState<{
    owner: GeometryDocument;
    mode: 'resolved' | 'flashes';
    targets: readonly string[];
    nonce: string;
  } | null>(null);
  const [stencilCandidatePicker, setStencilCandidatePicker] = useState(false);
  const [stencilCandidates, setStencilCandidates] = useState<InspectPick[]>([]);
  const [pendingStencilOperation, setPendingStencilOperation] = useState(stencilOperationRequest);
  useEffect(() => {
    setPendingStencilOperation(stencilOperationRequest);
    if (stencilOperationRequest) setDockTab('stencil');
  }, [stencilOperationRequest]);
  const [librarySource, setLibrarySource] = useState<LibraryRevision | null>(null);
  const [libraryRule, setLibraryRule] = useState<LibraryRule | null>(null);
  const [replacementPick, setReplacementPick] = useState<((point: PointMm) => void) | null>(null);
  // A hidden replacement tab may retain its anchor picker, but cannot consume another tool's gestures.
  const activeReplacementPick = dockTab === 'replacement' ? replacementPick : null;
  // Store the pick callback as a state value; passing it directly would make React invoke it as an updater.
  const setBoardPick = useMemo(
    () => (handler: ((point: PointMm) => void) | null) => setReplacementPick(() => handler),
    [],
  );
  const [pins, setPins] = useState<readonly PinnedMeasurement[]>(() =>
    initialProjectView ? restorePins(initialProjectView, board) : [],
  );
  const nextPin = useRef(Math.max(0, ...pins.map((pin) => pin.id)) + 1);
  // Publish only durable viewer data. Project replacement remounts this viewer to clear transient tools,
  // selections and pending searches while initialising the restored camera/measurement owners once.
  useEffect(() => {
    onProjectView?.({ ...initialProjectView, camera, pins: serialisePins(pins) });
  }, [camera, pins, initialProjectView, onProjectView]);
  const inspection = useMemo(() => inspectionLayers(board), [board]);
  const measurementLayers = useMemo(
    () => (targetLayer ? inspection.filter(({ layer }) => layer.id === targetLayer) : inspection),
    [inspection, targetLayer],
  );
  const measurementTarget = useMemo(
    () =>
      mode === 'measure'
        ? measurementKind === 'point'
          ? snapping || snapOverride
            ? snapPoint(measurementLayers, cursor, 8 / camera.pixelsPerMm, {
                index: snapCycle,
                modes: runningSnaps,
                override: snapOverride,
                base: lastPoint.current,
                nodes: [
                  frame.origin,
                  ...pins.flatMap((pin) => pin.targets.map((target) => target.point)),
                ],
                insertions: editing?.clipboardBase ? [editing.clipboardBase] : [],
              })
            : { point: cursor, label: 'Free point', pick: null }
          : centreHit(measurementLayers, cursor, 8 / camera.pixelsPerMm)
        : null,
    [
      mode,
      measurementKind,
      snapping,
      snapOverride,
      snapCycle,
      runningSnaps,
      pins,
      frame,
      editing?.clipboardBase,
      measurementLayers,
      cursor,
      camera.pixelsPerMm,
    ],
  );
  useEffect(() => {
    // Geometry identity invalidates measurements after edits; free points have no layer owner to invalidate.
    const valid = (target: SnapTarget) =>
      !target.pick ||
      inspection.some(
        ({ layer }) =>
          layer.id === target.pick?.layer.id && layer.geometry === target.pick.layer.geometry,
      );
    setPins((current) =>
      current.every((pin) => pin.targets.every(valid))
        ? current
        : current.filter((pin) => pin.targets.every(valid)),
    );
    setTargets((current) =>
      current.some(
        (target) =>
          target.pick &&
          !inspection.some(
            ({ layer }) =>
              layer.id === target.pick?.layer.id && layer.geometry === target.pick.layer.geometry,
          ),
      )
        ? []
        : current,
    );
    if (targetLayer && !inspection.some(({ layer }) => layer.id === targetLayer))
      setTargetLayer('');
  }, [inspection, targetLayer]);
  const clearMeasurement = () => setTargets([]);
  const pinMeasurement = () => {
    if (
      targets.length !== 2 ||
      pins.length >= 100 ||
      (measurementKind === 'clearance' && !clearance.result)
    )
      return;
    const id = nextPin.current++;
    setPins((current) => [
      ...current,
      {
        id,
        label: `M${id}`,
        kind: measurementKind,
        targets,
        clearance: measurementKind === 'clearance' ? clearance.result : null,
      },
    ]);
  };
  const changeMeasurement = (kind: MeasurementKind) => {
    setMeasurementKind(kind);
    clearMeasurement();
    activateTool('measure');
  };
  const [itemHighlight, setItemHighlight] = useState<{
    owner: GeometryDocument | null | undefined;
    id: string;
  } | null>(null);
  const [alignmentPick, setAlignmentPick] = useState<{
    owner: GeometryDocument;
    layerId: string;
    ids: string;
  } | null>(null);
  const [alignmentCandidates, setAlignmentCandidates] = useState<readonly InspectPick[]>([]);
  const [pickedAlignment, setPickedAlignment] = useState<MoveTarget | null>(null);
  const [alignmentHighlight, setAlignmentHighlight] = useState<MoveTarget | null>(null);
  const acceptAlignment = (pick: InspectPick) => {
    if (
      !pick.item ||
      !pick.layer.geometry ||
      !board.layers.some(
        (layer) => layer.id === pick.layer.id && layer.geometry === pick.layer.geometry,
      )
    )
      return;
    const target = { layerId: pick.layer.id, itemId: pick.item.id, owner: pick.layer.geometry };
    setNavigationNotice('Alignment target selected.');
    setPickedAlignment(target);
    setAlignmentHighlight(target);
    setAlignmentPick(null);
    setAlignmentCandidates([]);
  };
  const highlightAlignment = (pick: InspectPick) => {
    if (pick.item && pick.layer.geometry)
      setAlignmentHighlight({
        layerId: pick.layer.id,
        itemId: pick.item.id,
        owner: pick.layer.geometry,
      });
  };
  const [inspected, setInspected] = useState<{
    key: string;
    geometry: GeometryDocument | null;
  } | null>(null);
  const [inspectPoint, setInspectPoint] = useState<PointMm | null>(null);
  const [relatedQuery, setRelatedQuery] = useState<{
    source: InspectPick;
    criterion: RelatedCriterion;
  } | null>(null);
  const relatedPicks = useMemo(
    () =>
      relatedQuery &&
      inspection.some(
        ({ layer }) =>
          layer.id === relatedQuery.source.layer.id &&
          layer.geometry === relatedQuery.source.layer.geometry,
      )
        ? relatedSources(relatedQuery.source, inspection, relatedQuery.criterion)
        : [],
    [inspection, relatedQuery],
  );
  const inspectHits = inspectPoint ? inspectionHits(inspection, inspectPoint) : [];
  const inspectedPick =
    inspection
      .flatMap((layer) => [...layer.artwork, ...layer.sources])
      .find((pick) => pick.key === inspected?.key && pick.layer.geometry === inspected.geometry) ??
    null;
  const pickInspection = (pick: InspectPick) => {
    setRelatedQuery(null);
    setInspected({ key: pick.key, geometry: pick.layer.geometry });
    onInspect(pick.layer.id);
  };
  const findRelated = (pick: InspectPick, criterion: RelatedCriterion) => {
    pickInspection(pick);
    setRelatedQuery({ source: pick, criterion });
    activateTool('inspect');
  };
  const clearInspection = () => {
    setInspected(null);
    setRelatedQuery(null);
  };
  // Snapshot screen position/camera once; every move is relative to that immutable gesture baseline.
  const drag = useRef<{
    start: PointMm;
    camera: Camera;
    kind: 'pan' | 'zoom';
    pointerId: number;
    button: number;
    moved: boolean;
  } | null>(null);
  const selectionDrag = useRef<{
    start: PointMm;
    world: PointMm;
    operation: SelectionOperation;
  } | null>(null);
  const [marquee, setMarquee] = useState<{ start: PointMm; end: PointMm } | null>(null);
  const zoomWindow = useRef<{ start: PointMm; world: PointMm; pointerId: number } | null>(null);
  const activateTool = (tool: typeof mode) => {
    setPathOperation(null);
    setDrawingInput(null);
    selectionDrag.current = null;
    setMarquee(null);
    setPlacement(null);
    setCoordinatePrompt(null);
    setProcedure(null);
    setSnapOverride(null);
    setZoomTool(null);
    zoomWindow.current = null;
    setMode(tool);
    canvas.current?.focus();
  };
  const activeLayer = board.layers.find((layer) => layer.id === activeLayerId);
  // One-shot entry requests must not replay when returning to a layer with a newer local draft.
  useEffect(() => {
    setStencilTargetRequest(null);
    setPendingStencilOperation((request) => (request?.layerId === activeLayerId ? request : null));
    setStencilCandidatePicker(false);
  }, [activeLayerId]);

  const selectableGeometry =
    activeLayer?.visible && activeLayer.opacity > 0 && activeLayer.state === 'ready'
      ? activeLayer.geometry
      : null;
  // Layer plus immutable geometry define a selection session; replacing either invalidates item IDs/searches.
  const session = useMemo(() => {
    try {
      return {
        items: selectableGeometry ? selectionItems(selectableGeometry) : [],
        layerId: activeLayerId,
        error: null,
      };
    } catch (error) {
      return {
        items: [],
        layerId: activeLayerId,
        error: error instanceof Error ? error.message : 'Selection geometry unavailable.',
      };
    }
  }, [selectableGeometry, activeLayerId]);
  const pairComponents = useMemo(
    () =>
      selectableGeometry
        ? suppliedPairComponents(selectableGeometry, session.items)
        : new Map<string, string>(),
    [selectableGeometry, session.items],
  );
  const patternSelection = usePatternSelection(session, pairComponents);
  const selectedDrawing =
    drawingSelection?.layerId === activeLayerId
      ? activeLayer?.drawings?.find((definition) => definition.id === drawingSelection.id)
      : undefined;
  // Parametric definitions and resolved material are separate selection contexts; switching explicitly clears the other.
  const selectDrawing = (id: string | null) => {
    if (id && activeLayerId) {
      patternSelection.clear();
      setDrawingSelection({ layerId: activeLayerId, id });
    } else setDrawingSelection(null);
  };
  // Hit-test original operands, including clear cutters; resolved union IDs cannot identify overlaps.
  const drawingPicks = useMemo(() => {
    const resolved = resolveDrawingDefinitions(activeLayer?.drawings ?? []);
    return (activeLayer?.drawings ?? [])
      .filter((d) => d.enabled)
      .map((definition) => {
        const geometry = resolved.get(definition.id) as GeometryDocument;
        return { definition, geometry, index: new SelectionIndex(selectionItems(geometry)) };
      });
  }, [activeLayer?.drawings]);
  const overlap = useRef<{ point: PointMm; ids: readonly string[]; index: number } | null>(null);
  const cycleDrawing = (point: PointMm, direction = 1): boolean => {
    const ids = drawingPicks
      .filter((pick) => pick.index.hit(point))
      .map((pick) => pick.definition.id);
    if (!ids.length) return false;
    const previous = overlap.current;
    const index =
      previous &&
      Math.hypot(previous.point.x - point.x, previous.point.y - point.y) * camera.pixelsPerMm < 4 &&
      previous.ids.join('|') === ids.join('|')
        ? (previous.index + direction + ids.length) % ids.length
        : 0;
    overlap.current = { point, ids, index };
    selectDrawing(ids[index] ?? null);
    setDockTab('drawing');
    setNavigationNotice(
      `Shape ${index + 1}/${ids.length} · ${drawingPicks.find((pick) => pick.definition.id === ids[index])?.definition.primitive.kind} · Tab cycles`,
    );
    return true;
  };
  const setPatternTolerance = patternSelection.setTolerance;
  const defaultTolerance = preferences?.matchingTolerance;
  const appliedTolerance = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (defaultTolerance !== undefined && appliedTolerance.current !== defaultTolerance) {
      appliedTolerance.current = defaultTolerance;
      setPatternTolerance(String(defaultTolerance));
    }
  }, [defaultTolerance, setPatternTolerance]);
  const selection = {
    ...patternSelection,
    select: (ids: readonly string[], operation: SelectionOperation) => {
      setDrawingSelection(null);
      patternSelection.select(ids, operation);
    },
    clear: () => {
      setDrawingSelection(null);
      patternSelection.clear();
    },
    setTolerance: (value: string) => {
      setPatternTolerance(value);
      const number = Number(value);
      if (value && Number.isFinite(number) && number >= 0.000003 && number <= 1)
        onPreferences?.({ matchingTolerance: number });
    },
  };
  const selectedMaterialIds = new Set(selection.ids);
  const pickingAlignment =
    !!alignmentPick &&
    dockTab === 'move' &&
    alignmentPick.owner === selectableGeometry &&
    alignmentPick.layerId === activeLayerId &&
    alignmentPick.ids === selection.ids.join('|');
  const selectedInspectPick = inspection
    .find((layer) => layer.layer.id === activeLayerId)
    ?.artwork.find((pick) => pick.item && selectedMaterialIds.has(pick.item.id));
  // Capture immutable owners at command start; later selection changes cannot retarget an edit.
  const [placement, setPlacement] = useState<{
    kind: 'move' | 'copy' | 'copybase' | 'paste';
    layerId: string | null;
    geometry: GeometryDocument | null | undefined;
    ids: readonly string[];
    base: PointMm | null;
    source?: GeometryDocument | undefined;
    pending?: boolean;
  } | null>(null);
  const startPlacement = (
    kind: 'move' | 'copy' | 'copybase' | 'paste',
    targetId = activeLayerId,
  ) => {
    setDrawingInput(null);
    const target = board.layers.find((layer) => layer.id === targetId);
    setPathOperation(null);
    if (!editing || editing.disabled) throw new Error('Artwork editing is unavailable.');
    if (
      kind === 'paste'
        ? !(editing.hasClipboard ?? editing.canPaste) ||
          target?.state !== 'ready' ||
          !target.geometry
        : !selection.ids.length || !session.layerId || !selectableGeometry
    )
      throw new Error(
        kind === 'paste' ? 'Copy artwork and choose a ready layer first.' : 'Select objects first.',
      );
    setCoordinatePrompt(null);
    setZoomTool(null);
    setMode('select');
    setPlacement({
      kind,
      layerId: kind === 'paste' ? targetId : session.layerId,
      geometry: kind === 'paste' ? target?.geometry : selectableGeometry,
      ids: [...selection.ids],
      base: null,
      source:
        kind === 'copy' && selectableGeometry
          ? artworkSubset(selectableGeometry, selection.ids)
          : undefined,
    });
    canvas.current?.focus();
  };
  useImperativeHandle(handleRef, () => ({
    fit: (bounds) => setCamera(fitCamera(bounds, viewport)),
    paste: (layerId = activeLayerId) => {
      try {
        startPlacement('paste', layerId);
      } catch (error) {
        setNavigationNotice(error instanceof Error ? error.message : String(error));
      }
    },
  }));
  const startDrawing = (kind: DrawingKind) => {
    setPathOperation(null);
    if (!editing?.onDrawings || editing.disabled || !activeLayerId || !selectableGeometry)
      throw new Error('Choose a visible ready layer before drawing.');
    if (!(drawingWidth > 0) || !Number.isFinite(drawingWidth))
      throw new Error('Specify a positive drawing width in mm.');
    setPlacement(null);
    setCoordinatePrompt(null);
    setProcedure(null);
    setSnapOverride(null);
    setZoomTool(null);
    setMode('select');
    setDrawingInput({
      kind,
      points: [],
      width: drawingWidth,
      sides: kind === 'polygon' ? 0 : 6,
      frame,
      layerId: activeLayerId,
      geometry: selectableGeometry,
      polarity: drawingPolarity,
    });
    setDockTab('drawing');
    canvas.current?.focus();
  };
  const commitDrawing = (primitive: DrawingPrimitive) => {
    if (
      !drawingInput ||
      !editing?.onDrawings ||
      editing.disabled ||
      drawingInput.layerId !== activeLayerId ||
      drawingInput.geometry !== selectableGeometry
    )
      throw new Error('Drawing cancelled: layer or geometry changed.');
    const definition: DrawingDefinition = {
      id: crypto.randomUUID(),
      enabled: true,
      polarity: drawingInput.polarity,
      primitive,
    };
    void editing.onDrawings(drawingInput.layerId, drawingInput.geometry, [
      ...(activeLayer?.drawings ?? []),
      definition,
    ]);
    selectDrawing(definition.id);
    setDrawingInput(null);
  };
  const startArray = (kind: DrawingArray['kind']) => {
    setPathOperation(null);
    if (!availablePanels.includes('array') || editing?.disabled)
      throw new Error('Select material or an editable shape before applying an array.');
    setDrawingInput(null);
    setPlacement(null);
    setCoordinatePrompt(null);
    setProcedure(null);
    setSnapOverride(null);
    setZoomTool(null);
    setArrayKind(kind);
    setDockTab('array');
  };
  const acceptDraftPoint = (point: PointMm) => {
    if (pathOperation) {
      if (
        editing?.disabled ||
        pathOperation.layerId !== activeLayerId ||
        pathOperation.owner !== selectableGeometry ||
        !editing?.onDrawings
      ) {
        setPathOperation(null);
        throw new Error('Path edit cancelled: layer or geometry changed.');
      }
      const { selected, boundary, kind } = pathOperation;
      const primitives =
        kind === 'break'
          ? breakPath(selected.primitive, point)
          : kind === 'trim'
            ? trimPath(selected.primitive, boundary.primitive, point)
            : [extendPath(selected.primitive, boundary.primitive, point)];
      // Splitting a referenced operand would invalidate Boolean identity; require dissolving its result first.
      if (
        primitives.length !== 1 &&
        activeLayer?.drawings?.some((d) => d.boolean?.operands.includes(selected.id))
      )
        throw new Error('Dissolve the dependent Boolean before splitting this operand.');
      void editing.onDrawings(
        pathOperation.layerId,
        pathOperation.owner,
        (activeLayer?.drawings ?? []).flatMap((d) =>
          d.id === selected.id
            ? primitives.map((primitive, i) => ({
                ...selected,
                id: i ? crypto.randomUUID() : selected.id,
                primitive,
              }))
            : [d],
        ),
      );
      setPathOperation(null);
      return;
    }
    if (drawingInput) {
      if (
        editing?.disabled ||
        drawingInput.layerId !== activeLayerId ||
        drawingInput.geometry !== selectableGeometry
      ) {
        setDrawingInput(null);
        throw new Error('Drawing cancelled: layer or geometry changed.');
      }
      const next = drawingPoint(drawingInput, point);
      if (next.primitive) commitDrawing(next.primitive);
      else if (next.input) setDrawingInput({ ...drawingInput, ...next.input });
      lastPoint.current = point;
      return;
    }
    if (coordinatePrompt) {
      lastPoint.current = point;
      setFrame(
        coordinatePrompt === 'angle'
          ? {
              ...frame,
              angle:
                (Math.atan2(point.y - frame.origin.y, point.x - frame.origin.x) * 180) / Math.PI,
            }
          : { ...frame, origin: point },
      );
      setCoordinatePrompt(null);
      return;
    }
    if (!placement || !editing) return;
    if (placement.pending)
      throw new Error('COPY is processing; wait before choosing another destination.');
    if (
      editing.disabled ||
      placement.layerId !== activeLayerId ||
      placement.geometry !== selectableGeometry
    ) {
      setPlacement(null);
      throw new Error('Placement cancelled: layer or geometry changed.');
    }
    lastPoint.current = point;
    if (placement.kind === 'paste') {
      editing.onPasteAt?.(point);
      setPlacement(null);
      return;
    }
    if (!placement.layerId || !placement.geometry) return;
    if (placement.kind === 'copybase') {
      editing.onCopyBase?.(placement.layerId, placement.geometry, placement.ids, point);
      setPlacement(null);
      return;
    }
    if (!placement.base) {
      setPlacement({ ...placement, base: point });
      return;
    }
    const offset = { x: point.x - placement.base.x, y: point.y - placement.base.y };
    if (placement.kind === 'copy' && editing.onCopyAt) {
      const pending = { ...placement, pending: true };
      setPlacement(pending);
      // Capture a prompt identity: Escape, another command or project replacement must never resurrect it.
      const finish = (geometry: GeometryDocument | undefined) =>
        setPlacement((current) =>
          current === pending
            ? geometry
              ? { ...pending, geometry, pending: false }
              : null
            : current,
        );
      try {
        const result = editing.onCopyAt(
          placement.layerId,
          placement.geometry,
          placement.ids,
          offset,
          placement.source,
        );
        void Promise.resolve(result).then(finish, (error: unknown) => {
          setPlacement((current) => (current === pending ? null : current));
          setNavigationNotice(error instanceof Error ? error.message : String(error));
        });
      } catch (error) {
        setPlacement(null);
        throw error;
      }
    } else {
      editing.onMove?.(placement.layerId, placement.geometry, placement.ids, offset);
      setPlacement(null);
    }
  };
  const acceptInputPoint = (point: PointMm) => {
    setSnapOverride(null);
    if (procedure) {
      if (!procedure.first) {
        setProcedure({ ...procedure, first: point });
        lastPoint.current = point;
        return;
      }
      if (procedure.kind === 'm2p')
        point = { x: (procedure.first.x + point.x) / 2, y: (procedure.first.y + point.y) / 2 };
      setProcedure(null);
    }
    if (pathOperation || drawingInput || placement || coordinatePrompt) acceptDraftPoint(point);
    else if (activeReplacementPick) {
      lastPoint.current = point;
      activeReplacementPick(point);
    } else if (mode === 'measure') {
      lastPoint.current = point;
      commitPoint(point, false);
    } else
      throw new Error('Start MOVE, COPY, COPYBASE, PASTE, UCS or DIST before specifying a point.');
  };
  const pickSnap = (point: PointMm, layers = inspection): SnapTarget => {
    const target: SnapTarget =
      snapping || snapOverride
        ? snapPoint(layers, point, 8 / camera.pixelsPerMm, {
            index: snapCycle,
            modes: runningSnaps,
            override: snapOverride,
            base: placement?.base ?? lastPoint.current,
            nodes: [
              frame.origin,
              ...pins.flatMap((pin) => pin.targets.map((target) => target.point)),
            ],
            insertions: editing?.clipboardBase ? [editing.clipboardBase] : [],
          })
        : { point, label: 'Free point', pick: null };
    const constrained =
      constrainDraftTarget(target, procedure ? null : drawingInput, ortho, polarIncrement) ??
      target;
    const locked =
      drawingInput && dynamicLock?.points === drawingInput.points
        ? lockedDrawingPoint(
            drawingInput,
            dynamicLock.values,
            dynamicLock.diameter,
            constrained.point,
          )
        : null;
    return locked ? { ...constrained, point: locked, label: 'Locked dimensions' } : constrained;
  };
  const draftSnap = useMemo(
    () =>
      constrainDraftTarget(
        drawingInput || placement || coordinatePrompt || procedure || activeReplacementPick
          ? snapping || snapOverride
            ? snapPoint(inspection, cursor, 8 / camera.pixelsPerMm, {
                index: snapCycle,
                modes: runningSnaps,
                override: snapOverride,
                base: placement?.base ?? lastPoint.current,
                nodes: [
                  frame.origin,
                  ...pins.flatMap((pin) => pin.targets.map((target) => target.point)),
                ],
                insertions: editing?.clipboardBase ? [editing.clipboardBase] : [],
              })
            : { point: cursor, label: 'Free point', pick: null }
          : null,
        procedure ? null : drawingInput,
        ortho,
        polarIncrement,
      ),
    [
      drawingInput,
      ortho,
      polarIncrement,
      placement,
      coordinatePrompt,
      procedure,
      activeReplacementPick,
      snapping,
      snapOverride,
      snapCycle,
      inspection,
      cursor,
      camera.pixelsPerMm,
      runningSnaps,
      pins,
      frame.origin,
      editing?.clipboardBase,
    ],
  );
  // Cycle ownership follows the point prompt and immutable geometry, never a stale candidate list.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset intentionally observes prompt/geometry identity; the callback only writes cycle state.
  useEffect(
    () => setSnapCycle(0),
    [
      snapOverride,
      runningSnaps,
      board,
      placement?.base,
      procedure?.first,
      coordinatePrompt,
      targets.length,
    ],
  );
  const overrideActions: readonly MenuAction[] = [
    ...[...snapModes, 'extension', 'parallel', 'apparent-intersection'].map((value) => {
      const mode = value as SnapMode;
      return {
        label: snapLabels[mode],
        run: () => {
          setSnapOverride(mode);
          canvas.current?.focus();
        },
      };
    }),
    {
      label: 'Mid Between 2 Points (M2P)',
      run: () => {
        setProcedure({ kind: 'm2p', first: null });
        canvas.current?.focus();
      },
    },
    {
      label: 'From',
      run: () => {
        setProcedure({ kind: 'from', first: null });
        canvas.current?.focus();
      },
    },
    {
      label: 'None',
      run: () => {
        setSnapOverride('none');
        setProcedure(null);
      },
    },
  ];
  const placementActions: readonly MenuAction[] = [
    {
      label: 'Move with reference',
      disabled: !editing || editing.disabled || !selection.ids.length,
      run: () => startPlacement('move'),
    },
    {
      label: 'Copy with reference',
      disabled: !editing || editing.disabled || !selection.ids.length,
      run: () => startPlacement('copy'),
    },
    {
      label: 'Copy with base point',
      disabled: !editing || editing.disabled || !selection.ids.length,
      run: () => startPlacement('copybase'),
    },
    {
      label: 'Paste at point',
      disabled: !editing?.canPaste || editing.disabled,
      run: () => startPlacement('paste'),
    },
  ];
  const artworkActions: readonly MenuAction[] = editing
    ? [
        ...placementActions,
        {
          label: 'Copy artwork',
          disabled: editing.disabled || !selection.ids.length,
          run: () => {
            if (session.layerId && selectableGeometry)
              editing.onAction('copy', session.layerId, selectableGeometry, selection.ids);
          },
        },
        {
          label: 'Cut artwork',
          disabled: editing.disabled || !selection.ids.length,
          run: () => {
            if (session.layerId && selectableGeometry)
              editing.onAction('cut', session.layerId, selectableGeometry, selection.ids);
          },
        },
      ]
    : [];
  const transferActions: readonly MenuAction[] = editing
    ? [
        {
          label: 'Copy to new layer',
          disabled: editing.disabled || editing.canCreate === false || !selection.ids.length,
          run: () => {
            if (session.layerId && selectableGeometry)
              editing.onAction('copyToNew', session.layerId, selectableGeometry, selection.ids);
          },
        },
        {
          label: 'Move to new layer',
          disabled: editing.disabled || editing.canCreate === false || !selection.ids.length,
          run: () => {
            if (session.layerId && selectableGeometry)
              editing.onAction('moveToNew', session.layerId, selectableGeometry, selection.ids);
          },
        },
      ]
    : [];
  const editActions: readonly MenuAction[] = editing
    ? [
        ...(editing.historyActions ?? []),
        ...artworkActions,
        ...transferActions,
        {
          label: 'Move artwork',
          disabled: editing.disabled || !selection.ids.length || !editing.onMove,
          run: () => setDockTab('move'),
        },
        {
          label: 'Delete artwork',
          disabled: editing.disabled || !selection.ids.length,
          run: () => {
            if (session.layerId && selectableGeometry)
              editing.onAction('delete', session.layerId, selectableGeometry, selection.ids);
          },
        },
        {
          label: 'Paste artwork',
          disabled: editing.disabled || !editing.canPaste,
          run: () => startPlacement('paste'),
        },
        {
          label: 'Paste at original coordinates',
          disabled: editing.disabled || !editing.canPaste,
          run: () => editing.onPaste?.(),
        },
      ]
    : [];
  const selectionIndex = useMemo(() => new SelectionIndex(session.items), [session]);
  // A gesture cannot cross an active-layer or geometry replacement.
  // biome-ignore lint/correctness/useExhaustiveDependencies: session identity is the invalidation boundary.
  useEffect(() => {
    selectionDrag.current = null;
    setMarquee(null);
  }, [session]);
  const bounds = unionBounds([
    board.boundsMm,
    replacementOverlay?.owner === selectableGeometry && replacementOverlay.layerId === activeLayerId
      ? replacementOverlay.preview.geometry.boundsMm
      : null,
  ]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: profile identity intentionally cancels the previous profile's gesture.
  useEffect(() => {
    // Profile changes cannot reinterpret a gesture already in flight; release capture and keep the camera.
    const gesture = drag.current;
    if (gesture && canvas.current?.hasPointerCapture(gesture.pointerId))
      canvas.current.releasePointerCapture(gesture.pointerId);
    drag.current = null;
    selectionDrag.current = null;
    lastMiddle.current = null;
    pendingKey.current = null;
    setMarquee(null);
    setZoomTool(null);
    zoomWindow.current = null;
    endGesture();
  }, [navigation.profile, endGesture]);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      viewportMeasured.current = true;
      setViewport({ width: element.clientWidth, height: element.clientHeight });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!board.layers.length) {
      fitFirstArtwork.current = true;
      return;
    }
    if (
      !fitFirstArtwork.current ||
      !viewportMeasured.current ||
      viewport.width <= 48 ||
      viewport.height <= 48
    )
      return;
    // Fit the complete settled batch in the shared world frame; failures/empty files do not consume it.
    const loaded = unionBounds(
      board.layers
        .filter((layer) => layer.state === 'ready' && layer.geometry)
        .map((layer) => layer.geometry?.boundsMm ?? null),
    );
    if (!loaded) return;
    fitFirstArtwork.current = false;
    setCamera(fitCamera(loaded, viewport));
  }, [board, viewport, setCamera]);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      if (drag.current || zoomWindow.current) return;
      const rect = element.getBoundingClientRect();
      const anchor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      const delta = wheelPixels(event, viewport.height);
      if (profile.wheel === 'scroll' && !event.ctrlKey && !event.metaKey) {
        setCamera(
          (current) =>
            panCamera(
              current,
              event.shiftKey ? -(delta.y || delta.x) : -delta.x,
              event.shiftKey ? 0 : -delta.y,
            ),
          'wheel',
        );
        return;
      }
      setCamera(
        (current) => zoomCamera(current, viewport, anchor, wheelZoomFactor(navigation, delta.y)),
        'wheel',
      );
    };
    // Wheel zoom needs a non-passive listener so the canvas can suppress document scrolling.
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [viewport, navigation, profile.wheel, setCamera]);
  useEffect(() => {
    const element = canvas.current,
      context = element?.getContext('2d');
    if (!element || !context) return;
    // Backing pixels provide sharp rendering; pointer maths and the camera remain in CSS pixels.
    const ratio = window.devicePixelRatio || 1;
    element.width = Math.round(viewport.width * ratio);
    element.height = Math.round(viewport.height * ratio);
    context.clearRect(0, 0, element.width, element.height);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawGrid(context, camera, viewport, grid, frame);
    context.setTransform(
      ratio * camera.pixelsPerMm,
      0,
      0,
      -ratio * camera.pixelsPerMm,
      ratio * (viewport.width / 2 - camera.centre.x * camera.pixelsPerMm),
      ratio * (viewport.height / 2 + camera.centre.y * camera.pixelsPerMm),
    );
    // Both styles trace the same canonical contours, including hole boundaries; no exporter state changes.
    const start = performance.now();
    for (const layer of board.layers)
      if (layer.visible && layer.geometry && layer.opacity > 0) {
        const paintArtwork = layer.viewMode === 'outlines' ? strokeGeometry : drawGeometry;
        context.globalAlpha = layer.opacity;
        context.lineWidth = 1 / camera.pixelsPerMm;
        // A preview belongs to one active geometry snapshot; never paint it over a newer or different layer.
        const replacement =
          replacementOverlay?.layerId === layer.id &&
          layer.id === activeLayerId &&
          replacementOverlay.owner === layer.geometry
            ? replacementOverlay
            : null;
        if (replacement) {
          if (replacement.view === 'result')
            paintArtwork(context, replacement.preview.geometry, layer.colour);
          else {
            paintArtwork(context, replacement.preview.unchanged, '#aab1bc');
            paintArtwork(context, replacement.preview.removed, '#ff9b9b');
            context.globalAlpha = 0.65 * layer.opacity;
            paintArtwork(context, replacement.preview.inserted, '#8ee1bf');
            context.globalAlpha = layer.opacity;
            context.lineWidth = 1.5 / camera.pixelsPerMm;
            strokeGeometry(context, replacement.preview.inserted, '#8ee1bf');
          }
        } else paintArtwork(context, layer.geometry, layer.colour);
      }
    setDrawMs(performance.now() - start);
    const selected = new Set(selection.ids),
      source = new Set(selection.result ? selection.sourceIds : []),
      matches = new Set(selection.result?.matches.flatMap((match) => match.itemIds) ?? []);
    const highlighted = selection.hovered ?? selection.focused;
    const focused = new Set(
      highlighted === null ? [] : (selection.result?.matches[highlighted]?.itemIds ?? []),
    );
    const flashing = new Set(
      selection.flashing === null
        ? []
        : (selection.result?.matches[selection.flashing]?.itemIds ?? []),
    );
    context.globalAlpha = 1;
    // Selection fills would obscure the replacement's removed/inserted colours while its overlay is active.
    if (
      dockTab === 'move' &&
      alignmentHighlight &&
      board.layers.some(
        (layer) =>
          layer.visible &&
          layer.opacity > 0 &&
          layer.id === alignmentHighlight.layerId &&
          layer.geometry === alignmentHighlight.owner,
      )
    ) {
      const target = selectionItems(alignmentHighlight.owner).find(
        (item) => item.id === alignmentHighlight.itemId,
      );
      if (target) {
        context.lineWidth = 3 / camera.pixelsPerMm;
        strokeGeometry(context, target.geometry, highlightColours.hover);
      }
    }
    for (const item of replacementOverlay?.owner === selectableGeometry ? [] : session.items) {
      const chosen = selected.has(item.id),
        isSource = source.has(item.id),
        hovered =
          focused.has(item.id) ||
          (dockTab === 'matching' &&
            itemHighlight?.owner === selectableGeometry &&
            itemHighlight?.id === item.id),
        flash = flashing.has(item.id);
      if (!chosen && !isSource && !matches.has(item.id) && !hovered) continue;
      context.setLineDash?.([]);
      if (chosen || hovered || flash) {
        context.lineWidth = (flash ? 7 : 5) / camera.pixelsPerMm;
        strokeGeometry(context, item.geometry, highlightColours.contrast);
      }
      if (activeLayer?.viewMode !== 'outlines' && (chosen || matches.has(item.id)))
        drawGeometry(
          context,
          item.geometry,
          flash
            ? highlightColours.light
            : chosen
              ? highlightColours.selected
              : hovered
                ? highlightColours.hover
                : highlightColours.match,
        );
      context.lineWidth = (chosen ? 1.5 : hovered || flash ? 2.5 : 2) / camera.pixelsPerMm;
      context.setLineDash?.(
        chosen || isSource || hovered ? [] : [4 / camera.pixelsPerMm, 3 / camera.pixelsPerMm],
      );
      strokeGeometry(
        context,
        item.geometry,
        isSource
          ? highlightColours.source
          : hovered
            ? highlightColours.hover
            : chosen || flash
              ? highlightColours.light
              : highlightColours.matchOutline,
      );
      if (chosen) drawSelectionCorners(context, item.bounds, camera.pixelsPerMm);
    }
    context.setLineDash?.([]);
    // Pair membership is an interaction overlay owned by this geometry session.
    // It never enters canonical artwork, replacement operands or exports.
    if (selection.pairReview) {
      const hoveredPair = selection.pairReview.pairs.find((pair) => pair.key === selection.hovered);
      drawPairConnectors(
        context,
        session.items,
        selection.pairReview.pairs
          .filter((pair) => !selection.pairReview?.selectedKeys.has(pair.key))
          .map((pair) => pair.ids),
        camera.pixelsPerMm,
        'candidate',
      );
      if (hoveredPair) {
        const conflicts = new Set(pairAlternatives(hoveredPair, selection.pairReview.membership));
        drawPairConnectors(
          context,
          session.items,
          selection.pairReview.pairs
            .filter((pair) => conflicts.has(pair.key))
            .map((pair) => pair.ids),
          camera.pixelsPerMm,
          'conflict',
        );
      }
      drawPairConnectors(context, session.items, selection.acceptedPairs, camera.pixelsPerMm);
      if (hoveredPair)
        drawPairConnectors(context, session.items, [hoveredPair.ids], camera.pixelsPerMm, 'hover');
    }
    // Geometry ownership prevents historical highlights surviving an edit or layer switch.
    drawDcodeHighlights(
      context,
      dcodeHighlights
        .filter(
          (pick) => pick.layer.id === activeLayerId && pick.layer.geometry === selectableGeometry,
        )
        .map((pick) => pick.geometry),
      camera.pixelsPerMm,
      dcodeHighlightColour(
        board.layers
          .filter((layer) => layer.visible && layer.opacity > 0 && layer.geometry)
          .map((layer) => layer.colour),
      ),
    );
    if (mode === 'inspect' && relatedPicks.length) {
      context.lineWidth = 2 / camera.pixelsPerMm;
      context.setLineDash?.([4 / camera.pixelsPerMm, 3 / camera.pixelsPerMm]);
      for (const pick of relatedPicks) strokeGeometry(context, pick.geometry, '#67e8f9');
      context.setLineDash?.([]);
    }
    if (inspectedPick && mode === 'inspect') {
      context.lineWidth = 2 / camera.pixelsPerMm;
      context.setLineDash?.(
        inspectedPick.metadata ? [4 / camera.pixelsPerMm, 3 / camera.pixelsPerMm] : [],
      );
      strokeGeometry(context, inspectedPick.geometry, '#67e8f9');
      context.setLineDash?.([]);
    }
    // Render comparison independently of visibility; hidden operand layers remain valid comparison inputs.
    if (
      comparison &&
      board.layers.some((layer) => layer.geometry === comparison.a) &&
      board.layers.some((layer) => layer.geometry === comparison.b)
    ) {
      context.globalAlpha = 0.9;
      drawGeometry(context, comparison.onlyA, '#ff7070');
      drawGeometry(context, comparison.onlyB, '#67e8f9');
      context.globalAlpha = 1;
      context.lineWidth = 2 / camera.pixelsPerMm;
      strokeGeometry(context, comparison.onlyA, '#ff7070');
      strokeGeometry(context, comparison.onlyB, '#67e8f9');
    }
    context.lineWidth = 1;
    // Draw labels/crosshairs in CSS-pixel space after artwork so zoom does not scale the interaction markers.
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (showOrigin) drawOrigin(context, camera, viewport, frame);
    context.globalAlpha = 1;
    for (const pin of pins) {
      const a = pin.clearance?.a ?? pin.targets[0]?.point,
        b = pin.clearance?.b ?? pin.targets[1]?.point;
      if (!a || !b) continue;
      const first = worldToScreen(a, camera, viewport),
        second = worldToScreen(b, camera, viewport);
      const crossing = !zoomTool && b.x < a.x;
      context.strokeStyle = crossing ? '#6cdb99' : '#8ab6ed';
      context.setLineDash(crossing ? [5, 3] : []);
      context.beginPath();
      context.moveTo(first.x, first.y);
      context.lineTo(second.x, second.y);
      context.arc(second.x, second.y, 3, 0, 2 * Math.PI);
      context.stroke();
      context.fillStyle = '#ffd166';
      context.font = '12px Arial';
      context.fillText?.(
        pin.label || `M${pin.id}`,
        (first.x + second.x) / 2 + 5,
        (first.y + second.y) / 2 - 5,
      );
    }
    if (marquee) {
      const a = worldToScreen(marquee.start, camera, viewport),
        b = worldToScreen(marquee.end, camera, viewport);
      context.strokeStyle = '#ffd166';
      context.beginPath();
      context.rect(
        Math.min(a.x, b.x),
        Math.min(a.y, b.y),
        Math.abs(b.x - a.x),
        Math.abs(b.y - a.y),
      );
      context.stroke();
    }
    const position = worldToScreen(
      draftSnap?.point ?? measurementTarget?.point ?? cursor,
      camera,
      viewport,
    );
    context.setLineDash([]);
    context.strokeStyle = '#ffffff';
    context.lineWidth = 1;
    if (crosshair) {
      context.beginPath();
      context.moveTo(position.x - 10, position.y);
      context.lineTo(position.x + 10, position.y);
      context.moveTo(position.x, position.y - 10);
      context.lineTo(position.x, position.y + 10);
      context.stroke();
    }
    const liveSnap: SnapTarget | null = draftSnap ?? measurementTarget;
    // Highlight the editable operand independently of its Boolean material contribution.
    const selectedOperand = drawingPicks.find((pick) => pick.definition.id === selectedDrawing?.id);
    if (selectedOperand) {
      context.setTransform(
        camera.pixelsPerMm,
        0,
        0,
        -camera.pixelsPerMm,
        viewport.width / 2 - camera.centre.x * camera.pixelsPerMm,
        viewport.height / 2 + camera.centre.y * camera.pixelsPerMm,
      );
      context.lineWidth = 2 / camera.pixelsPerMm;
      strokeGeometry(context, selectedOperand.geometry, '#ffd166');
      context.setTransform(1, 0, 0, 1, 0, 0);
    }
    if (liveSnap?.mode) {
      context.strokeStyle = '#ffd166';
      drawSnapMarker(context, position, liveSnap.mode);
      context.fillStyle = '#ffd166';
      context.font = '11px monospace';
      context.fillText?.(
        `${liveSnap.label}${(liveSnap.candidateCount ?? 0) > 1 ? ` · ${(liveSnap.candidateIndex ?? 0) + 1}/${liveSnap.candidateCount} (Tab)` : ''}`,
        position.x + 12,
        position.y - 12,
      );
    }
    if (drawingInput?.points.length) {
      const candidate =
        dynamicLock?.points === drawingInput.points
          ? lockedDrawingPoint(
              drawingInput,
              dynamicLock.values,
              dynamicLock.diameter,
              draftSnap?.point ?? cursor,
            )
          : null;
      // This transient centreline is not exportable material; physical width resolves in the Worker.
      context.strokeStyle = '#ffd166';
      context.beginPath();
      let points = drawingInput.points;
      let closed = false;
      if (drawingInput.kind === 'rectangle' || drawingInput.kind === 'polygon') {
        try {
          const primitive = drawingPoint(
            drawingInput,
            candidate ?? draftSnap?.point ?? cursor,
          ).primitive;
          if (primitive) {
            points = primitiveVertices(primitive);
            closed = true;
          }
        } catch {
          /* A zero-sized transient corner has no drawable outline. */
        }
      }
      points.forEach((point, index) => {
        const p = worldToScreen(point, camera, viewport);
        if (index === 0) context.moveTo(p.x, p.y);
        else context.lineTo(p.x, p.y);
      });
      if (drawingInput.kind === 'circle') {
        const centre = drawingInput.points[0];
        if (centre) {
          const p = worldToScreen(centre, camera, viewport);
          const radius =
            Math.hypot(
              (candidate ?? draftSnap?.point ?? cursor).x - centre.x,
              (candidate ?? draftSnap?.point ?? cursor).y - centre.y,
            ) * camera.pixelsPerMm;
          context.beginPath();
          context.arc(p.x, p.y, radius, 0, 2 * Math.PI);
        }
      } else if (closed) context.closePath();
      else {
        const endpoint = candidate ? worldToScreen(candidate, camera, viewport) : position;
        context.lineTo(endpoint.x, endpoint.y);
      }
      context.stroke();
    }
    if (placement?.base) {
      const base = worldToScreen(placement.base, camera, viewport);
      context.strokeStyle = '#ffd166';
      context.beginPath();
      context.moveTo(base.x, base.y);
      context.lineTo(position.x, position.y);
      context.stroke();
    }
    if (renderedPoints.length) {
      const first = renderedPoints[0];
      if (first) {
        const a = worldToScreen(first, camera, viewport),
          b = worldToScreen(
            renderedPoints[1] ?? measurementTarget?.point ?? cursor,
            camera,
            viewport,
          );
        context.strokeStyle = '#ffffff';
        context.beginPath();
        context.arc(a.x, a.y, 4, 0, 2 * Math.PI);
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
        context.stroke();
        if (renderedPoints[1]) {
          context.beginPath();
          context.arc(b.x, b.y, 4, 0, 2 * Math.PI);
          context.stroke();
        }
      }
    }
  }, [
    activeLayer?.viewMode,
    showOrigin,
    frame,
    grid,
    comparison,
    dcodeHighlights,
    board,
    camera,
    viewport,
    cursor,
    crosshair,
    renderedPoints,
    pins,
    session,
    selection.ids,
    selection.sourceIds,
    selection.result,
    selection.focused,
    selection.hovered,
    selection.flashing,
    selection.pairReview,
    selection.acceptedPairs,
    marquee,
    zoomTool,
    inspectedPick,
    relatedPicks,
    mode,
    measurementTarget,
    draftSnap,
    placement?.base,
    replacementOverlay,
    drawingInput,
    dynamicLock,
    selectableGeometry,
    alignmentHighlight,
    itemHighlight,
    dockTab,
    activeLayerId,
    drawingPicks,
    selectedDrawing,
  ]);
  const screen = (event: { clientX: number; clientY: number }): PointMm => {
    const rect = canvas.current?.getBoundingClientRect();
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  };
  const commitPoint = (point: PointMm, applySnapping = true) => {
    if (mode === 'measure') {
      const target =
        measurementKind === 'point'
          ? (snapping || snapOverride) && applySnapping
            ? pickSnap(point, measurementLayers)
            : { point, label: 'Free point', pick: null }
          : centreHit(measurementLayers, point, 8 / camera.pixelsPerMm);
      if (
        snapOverride &&
        applySnapping &&
        target &&
        (target.label === 'Free point' || target.label.startsWith('Snap limit'))
      ) {
        setNavigationNotice(`No ${snapLabels[snapOverride]} within snap radius.`);
        return;
      }
      if (target) lastPoint.current = target.point;
      if (
        target &&
        !(
          measurementKind === 'clearance' &&
          targets.length === 1 &&
          targets[0]?.pick?.key === target.pick?.key
        )
      )
        setTargets((current) =>
          current.length === 1 && current[0] ? [current[0], target] : [target],
        );
    }
    if (mode === 'measure') setSnapOverride(null);
    if (mode === 'inspect') {
      const hits = inspectionHits(inspection, point);
      // A repeat click is measured in screen pixels, keeping overlap cycling consistent at every zoom.
      const repeat =
        inspectPoint &&
        Math.hypot(point.x - inspectPoint.x, point.y - inspectPoint.y) * camera.pixelsPerMm <= 4;
      const index = repeat ? hits.findIndex((pick) => pick.key === inspectedPick?.key) : -1;
      const pick = hits[(index + 1) % hits.length];
      setInspectPoint(point);
      if (pick) pickInspection(pick);
      else clearInspection();
    }
  };
  const zoom = (factor: number) =>
    setCamera((current) =>
      zoomCamera(current, viewport, { x: viewport.width / 2, y: viewport.height / 2 }, factor),
    );
  const beginZoomTool = (tool: 'window' | 'realtime') => {
    setDrawingInput(null);
    setPlacement(null);
    setCoordinatePrompt(null);
    setProcedure(null);
    setSnapOverride(null);
    selectionDrag.current = null;
    zoomWindow.current = null;
    setMarquee(null);
    setZoomTool(tool);
    canvas.current?.focus();
  };
  const availablePanels = availableToolTabs({
    library: true,
    material: session.items.length > 0,
    selected: !!selectedInspectPick,
    drawing: !!activeLayer?.drawings?.length || !!drawingInput,
    selectedDrawing: !!selectedDrawing,
    canMove: !!editing?.onMove,
    canStencil: !!(editing?.onStencil || editing?.onReplacement),
    canArray: !!(
      (selectedInspectPick && editing?.onArray) ||
      (selectedDrawing && editing?.onDrawings)
    ),
    canReplace: !!editing?.onReplacement,
    replacements: !!activeLayer?.artworkReplacements?.length,
    replacementPending: !!activeReplacementPick || !!replacementOverlay || !!librarySource,
    inspected: mode === 'inspect' && !!inspectedPick,
    measuring: mode === 'measure',
    measurements: !!targets.length || !!pins.length,
    dCodes: !!activeLayer?.parseResult?.commands.some(
      (command) =>
        command.kind === 'parameter' &&
        (command.parameter.code === 'AD' ||
          (command.parameter.code === 'AB' && command.parameter.aperture !== undefined)),
    ),
    comparableLayers: board.layers.filter(
      (layer) => layer.state === 'ready' && layer.geometry?.boundsMm,
    ).length,
  });
  const selectedBounds = unionBounds(
    session.items.filter((item) => selection.ids.includes(item.id)).map((item) => item.bounds),
  );
  const zoomActions: readonly MenuAction[] = [
    { label: 'Zoom window', run: () => beginZoomTool('window') },
    {
      label: 'Zoom selected',
      disabled: !selectedBounds,
      run: () => {
        if (selectedBounds) setCamera(fitCamera(selectedBounds, viewport));
      },
    },
    { label: 'Zoom previous', disabled: !canPrevious, run: previousView },
    { label: 'Zoom realtime', run: () => beginZoomTool('realtime') },
  ];
  const a = points[0],
    b = points[1],
    measure = a && b ? measurement(a, b) : null;
  const measurementText = navigationNotice
    ? navigationNotice
    : zoomTool
      ? `Zoom ${zoomTool}: drag ${zoomTool === 'window' ? 'an area' : 'up/down'}; Escape cancels`
      : measurementKind === 'clearance' && targets.length === 2
        ? clearance.busy
          ? 'Calculating clearance…'
          : (clearance.error ??
            (clearance.result
              ? `${clearance.result.distance.toFixed(3)} mm · ${clearance.result.relation === 'gap' ? 'edge clearance' : clearance.result.relation === 'overlap' ? 'overlapping' : 'contact / overlap within tolerance'}`
              : 'No clearance result'))
        : measure
          ? `${measure.distance.toFixed(3)} mm · ΔX ${measure.dx.toFixed(3)} · ΔY ${measure.dy.toFixed(3)}`
          : points.length
            ? 'Choose second point'
            : 'No measurement';
  const localCursor = toLocal(cursor, frame);
  const coordinateText = `${frame === worldFrame ? 'WCS' : 'UCS'} X ${localCursor.x.toFixed(3)} · Y ${localCursor.y.toFixed(3)} mm`;
  const renderText = `${camera.pixelsPerMm.toFixed(2)} px/mm · draw ${drawMs.toFixed(2)} ms`;
  const gridSpacingText = grid.enabled
    ? `${gridDisplaySpacing(gridPlan(camera, viewport, grid)?.stepMm ?? grid.spacingMm, grid.units)} ${grid.units}`
    : '—';
  return (
    <StencilReviewProvider>
      <div
        className={styles.viewer}
        data-external-menus={!!menuHost}
        onCopyCapture={(event) => {
          // Portal controls own their input; library actions must never edit background artwork.
          if (event.target instanceof Element && event.target.closest('dialog')) return;
          const action = artworkActions.find((entry) => entry.label === 'Copy artwork');
          if (!isEditingText(event.target) && action && !action.disabled) {
            event.preventDefault();
            action.run();
          }
        }}
        onCutCapture={(event) => {
          // Portal controls own their input; library actions must never edit background artwork.
          if (event.target instanceof Element && event.target.closest('dialog')) return;
          const action = artworkActions.find((entry) => entry.label === 'Cut artwork');
          if (!isEditingText(event.target) && action && !action.disabled) {
            event.preventDefault();
            action.run();
          }
        }}
        onKeyDownCapture={(event) => {
          // Portal controls own their input; library actions must never edit background artwork.
          if (event.target instanceof Element && event.target.closest('dialog')) return;
          if (
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey &&
            !event.shiftKey &&
            (event.key === 'F8' || event.key === 'F10')
          ) {
            event.preventDefault();
            event.stopPropagation();
            if (event.key === 'F8') setOrtho((value) => !value);
            else setIncrement(polarIncrement ? 0 : lastPolarIncrement.current);
            return;
          }
          // Keep Delete native in text fields; artwork deletion uses the same menu/history transaction.
          if (event.key === 'Delete' && !isEditingText(event.target)) {
            const action = editActions.find((entry) => entry.label === 'Delete artwork');
            if (action && !action.disabled) {
              event.preventDefault();
              action.run();
            }
            return;
          }
          if (!(event.ctrlKey || event.metaKey) || event.altKey || isEditingText(event.target))
            return;
          const key = event.key.toLowerCase();
          if (
            key === 'c' &&
            event.shiftKey &&
            editing &&
            !editing.disabled &&
            selection.ids.length
          ) {
            event.preventDefault();
            startPlacement('copybase');
            return;
          }
          const action = artworkActions.find(
            (entry) =>
              entry.label === (key === 'c' ? 'Copy artwork' : key === 'x' ? 'Cut artwork' : ''),
          );
          if (action && !action.disabled) {
            event.preventDefault();
            action.run();
          }
        }}
      >
        <MenuBar
          shortcutFor={(label) => navigationMenuShortcut(navigation, label)}
          host={menuHost ?? null}
          menus={[
            ...applicationMenus,
            {
              label: 'Snaps',
              actions: [
                {
                  label: 'Object Snap Override',
                  run: () => {
                    // Menu access avoids browsers reserving Shift-right-click for their own menu.
                    const rect = canvas.current?.getBoundingClientRect();
                    if (!rect) return;
                    setOverrideMenu(true);
                    setContextMenu({
                      x: rect.left + rect.width / 2,
                      y: rect.top + rect.height / 2,
                    });
                  },
                },
                { label: 'Snap to geometry', checked: snapping, run: () => setSnapping(!snapping) },
                ...snapModes.map((mode) => ({
                  label: snapLabels[mode],
                  checked: runningSnaps.includes(mode),
                  run: () =>
                    setRunningSnaps(
                      runningSnaps.includes(mode)
                        ? runningSnaps.filter((entry) => entry !== mode)
                        : [...runningSnaps, mode],
                    ),
                })),
              ],
            },
            ...(artworkActions.length ? [{ label: 'Edit', actions: editActions }] : []),
            {
              label: 'View',
              actions: [
                ...gridActions,
                ...originActions,
                {
                  label: 'Fit all',
                  run: () => setCamera(fitCamera(bounds, viewport)),
                  disabled: !bounds,
                },
                { label: 'Pan', run: () => activateTool('pan') },
                { label: 'Compare layers', run: () => setDockTab('comparison') },
                { label: 'D-code definitions', run: () => setDockTab('dcodes') },
                { label: 'Zoom in', run: () => zoom(1.5) },
                { label: 'Zoom out', run: () => zoom(1 / 1.5) },
                ...zoomActions,
                { label: 'Crosshair', checked: crosshair, run: () => setCrosshair(!crosshair) },
              ],
            },
            {
              label: 'Inspect',
              actions: [
                { label: 'Inspect artwork', run: () => activateTool('inspect') },
                ...(['dcode', 'net', 'component'] as const).map((criterion) => ({
                  label: `Same ${criterion === 'dcode' ? 'D-code' : criterion}`,
                  disabled: !inspectedPick || relatedValue(inspectedPick, criterion) === null,
                  run: () => {
                    if (inspectedPick) findRelated(inspectedPick, criterion);
                  },
                })),
                {
                  label: 'Next overlapping item',
                  disabled: inspectHits.length < 2,
                  run: () => {
                    const next =
                      inspectHits[
                        (inspectHits.findIndex((pick) => pick.key === inspectedPick?.key) + 1) %
                          inspectHits.length
                      ];
                    if (next) pickInspection(next);
                    activateTool('inspect');
                  },
                },
                {
                  label: 'Clear inspection',
                  disabled: !inspectedPick,
                  run: () => clearInspection(),
                },
                { label: 'Select pattern', run: () => activateTool('select') },
              ],
            },
            {
              label: 'Measure',
              actions: [
                { label: 'Point distance', run: () => changeMeasurement('point') },
                { label: 'Centre distance', run: () => changeMeasurement('centre') },
                { label: 'Edge clearance', run: () => changeMeasurement('clearance') },
                {
                  label: 'Pin measurement',
                  run: pinMeasurement,
                  disabled:
                    targets.length !== 2 ||
                    (measurementKind === 'clearance' && !clearance.result) ||
                    pins.length >= 100,
                },
                {
                  label: 'Clear pinned measurements',
                  run: () => setPins([]),
                  disabled: !pins.length,
                },
                { label: 'Snap to geometry', checked: snapping, run: () => setSnapping(!snapping) },
                { label: 'Clear measurement', run: clearMeasurement, disabled: !points.length },
              ],
            },
          ]}
        />
        <DrawingToolbar
          disabled={!editing?.onDrawings || editing.disabled || !selectableGeometry}
          arrayDisabled={!!editing?.disabled || !availablePanels.includes('array')}
          active={drawingInput?.kind}
          start={(kind) => {
            try {
              startDrawing(kind);
            } catch (error) {
              setNavigationNotice(error instanceof Error ? error.message : String(error));
            }
          }}
          width={drawingWidth}
          onWidth={(value) => {
            setDrawingWidth(value);
            setDrawingInput((current) => (current ? { ...current, width: value } : null));
          }}
          polarity={drawingPolarity}
          onPolarity={(value) => {
            setDrawingPolarity(value);
            setDrawingInput((current) => (current ? { ...current, polarity: value } : null));
          }}
          ortho={ortho}
          onOrtho={setOrtho}
          increment={polarIncrement}
          onIncrement={setIncrement}
          onRectArray={() => startArray('rectangular')}
          onPolarArray={() => startArray('polar')}
        />
        {contextMenu && (
          <ContextMenu
            shortcutFor={(label) => navigationMenuShortcut(navigation, label)}
            position={contextMenu}
            onClose={closeContextMenu}
            label={overrideMenu ? 'Object Snap Override' : 'Canvas actions'}
            actions={
              overrideMenu
                ? overrideActions
                : [
                    {
                      label: 'Modify stencil',
                      disabled: !selection.ids.length || !editing?.onReplacement,
                      run: () => {
                        if (!activeLayer?.geometry) return;
                        setStencilCandidatePicker(false);
                        setStencilTargetRequest({
                          owner: activeLayer.geometry,
                          mode: 'resolved',
                          targets: [...selection.ids],
                          nonce: crypto.randomUUID(),
                        });
                        setDockTab('stencil');
                      },
                    },
                    {
                      label: 'Choose source flash for stencil…',
                      disabled: !stencilCandidates.length || !editing?.onReplacement,
                      run: () => {
                        setStencilCandidatePicker(true);
                        setDockTab('stencil');
                      },
                    },
                    ...editActions,
                    {
                      label: 'Fit all',
                      run: () => setCamera(fitCamera(bounds, viewport)),
                      disabled: !bounds,
                    },
                    { label: 'Zoom in', run: () => zoom(1.5) },
                    { label: 'Zoom out', run: () => zoom(1 / 1.5) },
                    ...zoomActions,
                    ...(['pan', 'measure', 'inspect', 'select'] as const).map((tool) => ({
                      label:
                        tool === 'pan'
                          ? 'Pan'
                          : tool === 'measure'
                            ? 'Measure'
                            : tool === 'inspect'
                              ? 'Inspect'
                              : 'Select',
                      checked: mode === tool,
                      run: () => activateTool(tool),
                    })),
                    { label: 'Crosshair', checked: crosshair, run: () => setCrosshair(!crosshair) },
                  ]
            }
          />
        )}
        <div
          className={styles.workspace}
          style={{
            gridTemplateColumns: availablePanels.length
              ? `minmax(0, 1fr) 6px ${dockTab === 'stencil' ? Math.max(rightWidth, 340) : rightWidth}px`
              : 'minmax(0, 1fr)',
          }}
          data-selecting={mode === 'select'}
        >
          {selectedDrawing &&
            !drawingInput &&
            !pathOperation &&
            editing?.onDrawings &&
            activeLayer?.geometry && (
              <DrawingVertexGrips
                key={`grips:${activeLayer.id}:${selectedDrawing.id}`}
                definition={selectedDrawing}
                disabled={editing.disabled}
                screen={(point) => worldToScreen(point, camera, viewport)}
                world={(event) => pickSnap(screenToWorld(screen(event), camera, viewport)).point}
                save={(value) =>
                  editing.onDrawings?.(
                    activeLayer.id,
                    activeLayer.geometry as GeometryDocument,
                    (activeLayer.drawings ?? []).map((d) => (d.id === value.id ? value : d)),
                  ) ?? Promise.resolve(false)
                }
              />
            )}
          {selectedDrawing &&
          !selectedDrawing.boolean &&
          !drawingInput &&
          editing?.onDrawings &&
          activeLayer?.geometry ? (
            <DrawingDimensions
              key={`dimensions:${activeLayer.id}:${selectedDrawing.id}`}
              definition={selectedDrawing}
              position={{ x: 8, y: 8 }}
              disabled={editing.disabled}
              save={(value) =>
                editing.onDrawings?.(
                  activeLayer.id,
                  activeLayer.geometry as GeometryDocument,
                  (activeLayer.drawings ?? []).map((d) => (d.id === value.id ? value : d)),
                ) ?? Promise.resolve(false)
              }
            />
          ) : null}
          {drawingInput?.points.length && !procedure ? (
            <DynamicDrawingInput
              key={`${drawingInput.kind}:${drawingInput.points.length}`}
              input={drawingInput}
              inputRef={dynamicInput}
              onDraft={(values, diameter) =>
                setDynamicLock({ points: drawingInput.points, values, diameter })
              }
              onCancel={() => {
                setDrawingInput(null);
                canvas.current?.focus();
              }}
              cursor={draftSnap?.point ?? cursor}
              position={{
                x: Math.min(worldToScreen(cursor, camera, viewport).x, viewport.width - 240),
                y: Math.min(worldToScreen(cursor, camera, viewport).y, viewport.height - 90),
              }}
              onPoint={acceptInputPoint}
              onPrimitive={commitDrawing}
            />
          ) : null}
          <canvas
            ref={canvas}
            tabIndex={0}
            aria-label={`Gerber canvas: ${profile.label} controls; ${profile.note} Right click or Shift+F10 opens actions; Alt+right click or Ctrl+Shift+F10 opens snap overrides; arrows navigate; plus/minus zoom; Escape cancels`}
            title={`${profile.note} Snap overrides: Alt+right click (all browsers), Shift+right click (except Firefox), or Ctrl+Shift+F10.`}
            data-navigation-profile={navigation.profile}
            data-zoom-tool={zoomTool ?? ''}
            data-snap-mode={(draftSnap ?? measurementTarget)?.mode ?? ''}
            data-snap-index={(draftSnap ?? measurementTarget)?.candidateIndex ?? 0}
            data-snap-count={(draftSnap ?? measurementTarget)?.candidateCount ?? 0}
            data-snap-x={(draftSnap ?? measurementTarget)?.point.x}
            data-snap-y={(draftSnap ?? measurementTarget)?.point.y}
            data-scale={camera.pixelsPerMm}
            data-centre-x={camera.centre.x}
            data-centre-y={camera.centre.y}
            data-draw-ms={drawMs}
            data-selected-count={selection.ids.length}
            data-match-count={selection.result?.matches.length ?? 0}
            onContextMenu={(event) => {
              event.preventDefault();
              if (suppressContext.current) {
                suppressContext.current = false;
                return;
              }
              if (drag.current || selectionDrag.current) return;
              // Firefox reserves Shift-right-click and skips this event. Alt-right-click
              // reaches the cancellable contextmenu path, so only the application menu opens.
              const snapMenu = event.shiftKey || event.altKey;
              setOverrideMenu(snapMenu);
              if (
                !snapMenu &&
                !drawingInput &&
                !placement &&
                !coordinatePrompt &&
                mode === 'select'
              ) {
                const hit = selectionIndex.hit(screenToWorld(screen(event), camera, viewport));
                if (hit && !selection.ids.includes(hit.id)) selection.select([hit.id], 'replace');
              }
              const point = screenToWorld(screen(event), camera, viewport);
              setStencilCandidates(
                inspectionHits(inspection, point).filter(
                  (p) =>
                    p.layer.id === activeLayerId &&
                    p.sourceIndex !== null &&
                    !!p.metadata?.flash &&
                    p.operandPolarity === 'dark',
                ),
              );
              setContextMenu({ x: event.clientX, y: event.clientY });
            }}
            onPointerDown={(event) => {
              if (drag.current || zoomWindow.current) return;
              const gesture = pointerNavigation(navigation.profile, event);
              if (event.button !== 0 && !gesture) return;
              event.currentTarget.focus();
              event.currentTarget.setPointerCapture(event.pointerId);
              endGesture();
              setNavigationNotice('');
              if (event.button === 0 && zoomTool === 'window') {
                zoomWindow.current = {
                  start: screen(event),
                  world: screenToWorld(screen(event), camera, viewport),
                  pointerId: event.pointerId,
                };
              } else if (
                gesture ||
                (event.button === 0 && zoomTool === 'realtime') ||
                // Pending point acquisition owns left clicks even when the previous idle tool was Pan.
                (mode === 'pan' &&
                  !activeReplacementPick &&
                  !pickingAlignment &&
                  !coordinatePrompt &&
                  !drawingInput &&
                  !placement &&
                  !procedure)
              ) {
                event.preventDefault();
                selectionDrag.current = null;
                setMarquee(null);
                suppressContext.current = false;
                drag.current = {
                  start: screen(event),
                  camera,
                  kind: gesture ?? (zoomTool === 'realtime' ? 'zoom' : 'pan'),
                  pointerId: event.pointerId,
                  button: event.button,
                  moved: false,
                };
              } else if (
                !activeReplacementPick &&
                !pickingAlignment &&
                !coordinatePrompt &&
                !drawingInput &&
                !placement &&
                !procedure &&
                mode === 'select' &&
                selectableGeometry
              )
                selectionDrag.current = {
                  start: screen(event),
                  world: screenToWorld(screen(event), camera, viewport),
                  operation: selectionOperation(event, navigation.profile),
                };
            }}
            onPointerMove={(event) => {
              const p = screen(event);
              if (drag.current && drag.current.pointerId === event.pointerId) {
                if (Math.hypot(p.x - drag.current.start.x, p.y - drag.current.start.y) >= 4)
                  drag.current.moved = true;
                if (drag.current.button === 2 && drag.current.moved) suppressContext.current = true;
                setCamera(
                  drag.current.kind === 'zoom'
                    ? zoomCamera(
                        drag.current.camera,
                        viewport,
                        drag.current.start,
                        Math.exp((drag.current.start.y - p.y) * 0.01 * navigation.zoomSpeed),
                      )
                    : panCamera(
                        drag.current.camera,
                        p.x - drag.current.start.x,
                        p.y - drag.current.start.y,
                      ),
                  'gesture',
                );
              }
              const nextCursor = screenToWorld(p, camera, viewport);
              if (
                Math.hypot(nextCursor.x - cursor.x, nextCursor.y - cursor.y) * camera.pixelsPerMm >
                2
              )
                setSnapCycle(0);
              setCursor(nextCursor);
              if (zoomWindow.current)
                setMarquee({
                  start: zoomWindow.current.world,
                  end: screenToWorld(p, camera, viewport),
                });
              if (
                selectionDrag.current &&
                Math.hypot(
                  p.x - selectionDrag.current.start.x,
                  p.y - selectionDrag.current.start.y,
                ) >= 4
              )
                setMarquee({
                  start: selectionDrag.current.world,
                  end: screenToWorld(p, camera, viewport),
                });
            }}
            onPointerUp={(event) => {
              if (
                zoomWindow.current &&
                event.pointerId === zoomWindow.current.pointerId &&
                event.button === 0
              ) {
                const gesture = zoomWindow.current,
                  p = screen(event);
                if (Math.hypot(p.x - gesture.start.x, p.y - gesture.start.y) >= 4)
                  setCamera(
                    fitCamera(
                      selectionRectangle(gesture.world, screenToWorld(p, camera, viewport)),
                      viewport,
                    ),
                  );
                zoomWindow.current = null;
                setMarquee(null);
                setZoomTool(null);
                if (event.currentTarget.hasPointerCapture(event.pointerId))
                  event.currentTarget.releasePointerCapture(event.pointerId);
                return;
              }
              if (drag.current) {
                // Pointer capture may outlive the initiating button when another button is held. Finish
                // only when all buttons are up, regardless of which button produced the final release.
                if (event.pointerId !== drag.current.pointerId || event.buttons !== 0) return;
                if (event.button === 1 && profile.doubleMiddleFit && !drag.current.moved) {
                  const p = screen(event),
                    now = performance.now(),
                    previous = lastMiddle.current;
                  if (
                    previous &&
                    now - previous.time < 350 &&
                    Math.hypot(p.x - previous.point.x, p.y - previous.point.y) < 4
                  ) {
                    if (bounds) setCamera(fitCamera(bounds, viewport));
                    lastMiddle.current = null;
                  } else lastMiddle.current = { point: p, time: now };
                } else lastMiddle.current = null;
                drag.current = null;
                endGesture();
                if (event.currentTarget.hasPointerCapture(event.pointerId))
                  event.currentTarget.releasePointerCapture(event.pointerId);
                return;
              }
              if (event.button !== 0) return;
              if (pickingAlignment) {
                // Inspect resolved material across visible layers; never guess between overlapping hits.
                const candidates = inspectionHits(
                  inspection,
                  screenToWorld(screen(event), camera, viewport),
                ).filter((pick) => !!pick.item);
                if (candidates.length === 1 && candidates[0]) acceptAlignment(candidates[0]);
                else {
                  setAlignmentCandidates(candidates);
                  setNavigationNotice(
                    candidates.length
                      ? 'Choose an overlapping alignment target in Move.'
                      : 'No target material here; pick again.',
                  );
                }
                selectionDrag.current = null;
                setMarquee(null);
                if (event.currentTarget.hasPointerCapture(event.pointerId))
                  event.currentTarget.releasePointerCapture(event.pointerId);
                return;
              }
              if (pathOperation) {
                try {
                  acceptDraftPoint(screenToWorld(screen(event), camera, viewport));
                } catch (error) {
                  setNavigationNotice(String(error));
                }
                selectionDrag.current = null;
                setMarquee(null);
                if (event.currentTarget.hasPointerCapture(event.pointerId))
                  event.currentTarget.releasePointerCapture(event.pointerId);
                return;
              }
              if (
                drawingInput ||
                coordinatePrompt ||
                placement ||
                procedure ||
                activeReplacementPick
              ) {
                const target = pickSnap(screenToWorld(screen(event), camera, viewport));
                const point = target.point;
                try {
                  if (
                    snapOverride &&
                    (target.label === 'Free point' || target.label.startsWith('Snap limit'))
                  )
                    throw new Error(
                      `No ${snapLabels[snapOverride]} within snap radius; pick again or cancel override.`,
                    );
                  acceptInputPoint(point);
                } catch (error) {
                  setNavigationNotice(error instanceof Error ? error.message : String(error));
                }
                selectionDrag.current = null;
                setMarquee(null);
              } else if (mode === 'select') {
                // Direction is screen-relative: left-to-right contains; right-to-left intersects actual
                // material. The 4 CSS-pixel threshold remains independent of zoom and physical units.
                const gesture = selectionDrag.current;
                if (gesture) {
                  const position = screen(event),
                    world = screenToWorld(position, camera, viewport);
                  try {
                    if (
                      Math.hypot(position.x - gesture.start.x, position.y - gesture.start.y) < 4 &&
                      gesture.operation !== 'remove' &&
                      cycleDrawing(world)
                    ) {
                      selectionDrag.current = null;
                      setMarquee(null);
                      if (event.currentTarget.hasPointerCapture(event.pointerId))
                        event.currentTarget.releasePointerCapture(event.pointerId);
                      return;
                    }
                    const hits =
                      Math.hypot(position.x - gesture.start.x, position.y - gesture.start.y) >= 4
                        ? (position.x < gesture.start.x ? crossingItems : marqueeItems)(
                            session.items,
                            selectionRectangle(gesture.world, world),
                          )
                        : (() => {
                            const hit = selectionIndex.hit(world);
                            return hit ? [hit.id] : [];
                          })();
                    selection.select(hits, gesture.operation);
                  } catch (error) {
                    // Resource failure leaves the previous selection intact; never publish a partial hit set.
                    setNavigationNotice(
                      error instanceof Error ? error.message : 'Selection failed.',
                    );
                  }
                }
                selectionDrag.current = null;
                setMarquee(null);
              } else if (mode !== 'pan')
                commitPoint(screenToWorld(screen(event), camera, viewport));
              drag.current = null;
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                event.currentTarget.releasePointerCapture(event.pointerId);
            }}
            onPointerCancel={() => {
              drag.current = null;
              selectionDrag.current = null;
              setMarquee(null);
              zoomWindow.current = null;
              endGesture();
            }}
            onLostPointerCapture={() => {
              drag.current = null;
              selectionDrag.current = null;
              setMarquee(null);
              zoomWindow.current = null;
              endGesture();
            }}
            onBlur={() => {
              drag.current = null;
              selectionDrag.current = null;
              pendingKey.current = null;
              setMarquee(null);
              zoomWindow.current = null;
              endGesture();
            }}
            onAuxClick={(event) => {
              if (event.button === 1) event.preventDefault();
            }}
            onKeyDown={(event) => {
              if (
                drawingInput?.points.length &&
                !event.ctrlKey &&
                !event.altKey &&
                !event.metaKey &&
                /^[\d.+-]$/.test(event.key)
              ) {
                event.preventDefault();
                dynamicInput.current?.begin(event.key);
                return;
              }
              if (
                event.key === 'Tab' &&
                mode === 'select' &&
                !drawingInput &&
                !placement &&
                cycleDrawing(cursor, event.shiftKey ? -1 : 1)
              ) {
                event.preventDefault();
                return;
              }
              const activeSnap = draftSnap ?? measurementTarget;
              if (event.key === 'Tab' && (activeSnap?.candidateCount ?? 0) > 1) {
                event.preventDefault();
                setSnapCycle((current) => current + (event.shiftKey ? -1 : 1));
                return;
              }
              if (event.key === 'Tab' && drawingInput?.points.length) {
                event.preventDefault();
                dynamicInput.current?.focus();
                return;
              }
              if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                event.preventDefault();
                // Ctrl+Shift+F10 provides override access without the browser's reserved pointer chord.
                // Ordinary keyboard context access still resets the last pointer menu mode.
                setOverrideMenu(event.ctrlKey && event.shiftKey && event.key === 'F10');
                const rect = event.currentTarget.getBoundingClientRect();
                setContextMenu({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
                return;
              }
              // AutoCAD's Z Enter hands the option prompt to the command input; direct Z W/Z P
              // sequences remain available as faster canvas shortcuts using the same menu actions.
              if (
                navigation.profile === 'autocad' &&
                (event.key === 'Enter' || event.key === ' ') &&
                pendingKey.current?.chord === 'Z' &&
                performance.now() - pendingKey.current.time < 1200
              ) {
                event.preventDefault();
                pendingKey.current = null;
                commandLine.current?.zoomOptions();
                return;
              }
              const resolved = resolveNavigationKey(
                navigation,
                keyChord(event),
                pendingKey.current,
                performance.now(),
              );
              pendingKey.current = resolved.pending;
              if (resolved.handled) {
                event.preventDefault();
                if (resolved.action === 'fit' && bounds) setCamera(fitCamera(bounds, viewport));
                else if (resolved.action === 'grid') setGrid({ ...grid, enabled: !grid.enabled });
                else if (resolved.action === 'snap') setSnapping(!snapping);
                else if (resolved.action === 'previous') previousView();
                else if (resolved.action === 'window') beginZoomTool('window');
                else if (resolved.action === 'selected' && selectedBounds)
                  setCamera(fitCamera(selectedBounds, viewport));
                else if (resolved.action === 'zoomIn' || resolved.action === 'zoomOut')
                  setCamera((current) =>
                    zoomCamera(
                      current,
                      viewport,
                      navigation.profile === 'altium'
                        ? worldToScreen(cursor, current, viewport)
                        : { x: viewport.width / 2, y: viewport.height / 2 },
                      resolved.action === 'zoomIn' ? 1.5 : 1 / 1.5,
                    ),
                  );
                return;
              }
              // Unassigned modified keys belong to the browser/application, not the canvas fallback.
              if (event.ctrlKey || event.metaKey || event.altKey) return;
              // Keyboard motion is screen-relative; Shift provides a one-pixel fine step without changing physical geometry.
              const delta = event.shiftKey ? 1 : 20;
              const x = event.key === 'ArrowLeft' ? -delta : event.key === 'ArrowRight' ? delta : 0,
                y = event.key === 'ArrowUp' ? -delta : event.key === 'ArrowDown' ? delta : 0;
              if (x || y) {
                event.preventDefault();
                if (mode === 'pan') setCamera((current) => panCamera(current, x, y));
                else
                  setCursor((current) => ({
                    x: current.x + x / camera.pixelsPerMm,
                    y: current.y - y / camera.pixelsPerMm,
                  }));
              } else if (['Escape', 'Enter'].includes(event.key)) {
                event.preventDefault();
                if (event.key === 'Escape') {
                  if (alignmentPick) {
                    setAlignmentPick(null);
                    setAlignmentCandidates([]);
                    setNavigationNotice('Target pick cancelled.');
                    return;
                  }
                  setCoordinatePrompt(null);
                  setDrawingInput(null);
                  setPathOperation(null);
                  setPlacement(null);
                  setSnapOverride(null);
                  setProcedure(null);
                  if (zoomTool || zoomWindow.current) {
                    const id = drag.current?.pointerId ?? zoomWindow.current?.pointerId;
                    drag.current = null;
                    setZoomTool(null);
                    zoomWindow.current = null;
                    setMarquee(null);
                    endGesture();
                    if (id !== undefined && event.currentTarget.hasPointerCapture(id))
                      event.currentTarget.releasePointerCapture(id);
                    return;
                  }
                  if (drag.current) {
                    const id = drag.current.pointerId;
                    drag.current = null;
                    endGesture();
                    if (event.currentTarget.hasPointerCapture(id))
                      event.currentTarget.releasePointerCapture(id);
                    return;
                  }
                  if (activeReplacementPick) {
                    setReplacementPick(null);
                    return;
                  }
                  if (selectionDrag.current) {
                    selectionDrag.current = null;
                    setMarquee(null);
                  } else if (selection.status === 'Searching') selection.cancel();
                  else if (mode === 'select' || selection.ids.length || selection.result)
                    selection.clear();
                  else if (mode === 'inspect') clearInspection();
                  else clearMeasurement();
                } else if (
                  drawingInput?.kind === 'polyline' &&
                  drawingInput.points.length >= 2 &&
                  !procedure
                ) {
                  try {
                    commitDrawing(finishPolyline(drawingInput, false));
                  } catch (error) {
                    setNavigationNotice(error instanceof Error ? error.message : String(error));
                  }
                } else if (
                  pathOperation ||
                  drawingInput ||
                  placement ||
                  coordinatePrompt ||
                  procedure ||
                  activeReplacementPick
                ) {
                  const target = pickSnap(cursor);
                  if (
                    snapOverride &&
                    (target.label === 'Free point' || target.label.startsWith('Snap limit'))
                  )
                    setNavigationNotice(
                      'No matching snap; choose another point or cancel override.',
                    );
                  else
                    try {
                      acceptInputPoint(target.point);
                    } catch (error) {
                      setNavigationNotice(error instanceof Error ? error.message : String(error));
                    }
                } else if (mode === 'select') {
                  const hit = selectionIndex.hit(cursor);
                  selection.select(
                    hit ? [hit.id] : [],
                    selectionOperation(event, navigation.profile),
                  );
                } else commitPoint(cursor);
              }
            }}
          />
          <StencilReviewHost />
          {availablePanels.length > 0 && (
            <PaneBoundary
              label="Resize right pane"
              side="right"
              width={rightWidth}
              onWidth={setRightWidth}
            />
          )}
          <PanelGroup
            label="Tool panels"
            navigation="selector"
            active={dockTab}
            available={availablePanels}
            onActive={(tab) => {
              if (tab === 'library' && dockTab !== 'library') libraryReturnTab.current = dockTab;
              setPathOperation(null);
              setDrawingInput(null);
              setPlacement(null);
              setCoordinatePrompt(null);
              setProcedure(null);
              setSnapOverride(null);
              setAlignmentPick(null);
              setAlignmentCandidates([]);
              setDockTab(tab);
              if (tab === 'drawing')
                selectDrawing(selectedDrawing?.id ?? activeLayer?.drawings?.at(-1)?.id ?? null);
              if (tab === 'inspect' && selectedInspectPick) pickInspection(selectedInspectPick);
              setMode(tab === 'measure' ? 'measure' : tab === 'inspect' ? 'inspect' : 'select');
            }}
            tabs={[
              {
                id: 'stencilChecks',
                label: 'Checks',
                content: (
                  <StencilChecksPanel
                    layer={activeLayer}
                    onFinding={(ids, point) => {
                      selection.select(ids, 'replace');
                      setCursor(point);
                      const bounds = unionBounds(
                        session.items
                          .filter((item) => ids.includes(item.id))
                          .map((item) => item.bounds),
                      );
                      if (bounds) setCamera(fitCamera(bounds, viewport));
                    }}
                  />
                ),
              },
              {
                id: 'stencil',
                label: 'Stencil',
                content: (
                  <StencilPanel
                    active={dockTab === 'stencil'}
                    targetRequest={stencilTargetRequest}
                    operationRequest={
                      pendingStencilOperation?.layerId === activeLayerId
                        ? pendingStencilOperation
                        : null
                    }
                    candidates={
                      stencilCandidatePicker
                        ? stencilCandidates.filter(
                            (pick) =>
                              pick.layer.id === activeLayerId &&
                              pick.layer.geometry === activeLayer?.geometry,
                          )
                        : []
                    }
                    onCandidate={(pick) => {
                      if (!pick.layer.geometry || pick.sourceIndex === null) return;
                      setStencilTargetRequest({
                        owner: pick.layer.geometry,
                        mode: 'flashes',
                        targets: [String(pick.sourceIndex)],
                        nonce: crypto.randomUUID(),
                      });
                      setStencilCandidatePicker(false);
                      setStencilCandidates([]);
                    }}
                    onCandidateHover={(pick) => {
                      if (!pick?.layer.geometry) {
                        setReplacementOverlay(null);
                        return;
                      }
                      const geometry = pick.geometry;
                      setReplacementOverlay({
                        layerId: pick.layer.id,
                        owner: pick.layer.geometry,
                        view: 'result',
                        preview: {
                          geometry,
                          removed: geometry,
                          inserted: geometry,
                          unchanged: geometry,
                          removalMask: geometry,
                          sets: 1,
                          warnings: [],
                          minimumGapMm: null,
                        },
                      });
                    }}
                    templateRequest={stencilTemplateRequest}
                    layers={board.layers}
                    onFit={(geometry) => setCamera(fitCamera(geometry.boundsMm, viewport))}
                    layer={activeLayer}
                    selection={selection}
                    ids={selection.ids}
                    editing={editing}
                    onOverlay={setReplacementOverlay}
                  />
                ),
              },
              {
                id: 'array',
                label: 'Array',
                content: (
                  <ArrayPanel
                    layer={activeLayer}
                    ids={selection.ids}
                    editing={editing}
                    kind={arrayKind}
                    onKind={setArrayKind}
                    frame={frame}
                    drawingId={selectedDrawing?.id}
                    onDrawingSelected={selectDrawing}
                  />
                ),
              },
              {
                id: 'drawing',
                label: 'Draw',
                content: (
                  <DrawingPanel
                    layer={activeLayer}
                    editing={editing}
                    selectedId={selectedDrawing?.id}
                    onSelected={selectDrawing}
                    onPathOperation={(kind, selected, boundary) => {
                      if (!activeLayer?.geometry) return;
                      setPathOperation({
                        kind,
                        selected,
                        boundary,
                        layerId: activeLayer.id,
                        owner: activeLayer.geometry,
                      });
                      setDrawingInput(null);
                      setNavigationNotice(
                        kind === 'break'
                          ? 'Pick an interior break point.'
                          : kind === 'trim'
                            ? 'Pick the path portion to remove.'
                            : 'Pick the endpoint to extend.',
                      );
                      canvas.current?.focus();
                    }}
                  />
                ),
              },
              {
                id: 'move',
                label: 'Move',
                content: (
                  <>
                    <MovePanel
                      candidates={
                        pickingAlignment &&
                        alignmentCandidates.length > 1 && (
                          <section aria-label="Alignment target candidates">
                            <p>Overlapping targets</p>
                            {alignmentCandidates.map((pick, index) => (
                              <button
                                key={pick.key}
                                type="button"
                                onFocus={() => highlightAlignment(pick)}
                                onMouseEnter={() => highlightAlignment(pick)}
                                onClick={() => acceptAlignment(pick)}
                              >
                                Target {index + 1} · {pick.layer.displayName} ·{' '}
                                {pick.item?.centre.x.toFixed(3)}, {pick.item?.centre.y.toFixed(3)}{' '}
                                mm
                              </button>
                            ))}
                          </section>
                        )
                      }
                      pickedTarget={pickedAlignment}
                      onHighlight={setAlignmentHighlight}
                      picking={pickingAlignment}
                      onCancelPick={() => {
                        setNavigationNotice('Target pick cancelled.');
                        setAlignmentPick(null);
                        setAlignmentCandidates([]);
                      }}
                      onPickTarget={() => {
                        if (!selectableGeometry || !activeLayerId) return;
                        setAlignmentPick({
                          owner: selectableGeometry,
                          layerId: activeLayerId,
                          ids: selection.ids.join('|'),
                        });
                        setAlignmentCandidates([]);
                        setMode('select');
                        setZoomTool(null);
                        canvas.current?.focus();
                      }}
                      board={board}
                      geometry={selectableGeometry}
                      ids={selection.ids}
                      disabled={!editing?.onMove || !!editing?.disabled}
                      onMove={(offset) => {
                        if (session.layerId && selectableGeometry)
                          editing?.onMove?.(
                            session.layerId,
                            selectableGeometry,
                            selection.ids,
                            offset,
                          );
                      }}
                    />
                  </>
                ),
              },
              {
                id: 'comparison',
                label: 'Compare',
                content: <ComparisonPanel board={board} onOverlay={setComparison} />,
              },
              {
                id: 'dcodes',
                label: 'D-codes',
                content: (
                  <DCodesPanel
                    key={activeLayerId}
                    layer={activeLayer}
                    sources={
                      inspection.find((entry) => entry.layer.id === activeLayerId)?.sources ?? []
                    }
                    onHighlight={setDcodeHighlights}
                    ratio={preferences?.dcodeSplit}
                    onRatio={(ratio) => onPreferences?.({ dcodeSplit: ratio })}
                  />
                ),
              },
              {
                id: 'matching',
                label: 'Matching',
                content: (
                  <PatternPanel
                    key={activeLayerId}
                    items={session.items}
                    componentCount={pairComponents.size}
                    name={selectableGeometry ? (activeLayer?.displayName ?? null) : null}
                    error={session.error}
                    selection={selection}
                    onItemHighlight={(id) =>
                      setItemHighlight(id ? { owner: selectableGeometry, id } : null)
                    }
                    actions={editActions}
                    onFocus={(index, modifiers) => {
                      const match = selection.result?.matches[index];
                      if (!match) return;
                      selection.focus(index, modifiers);
                      const point = session.items.find(
                        (item) => item.id === match.correspondence[0],
                      )?.centre;
                      if (point) setCursor(point);
                    }}
                  />
                ),
              },
              {
                id: 'library',
                label: 'Library',
                content: (
                  <LibraryPanel
                    active={dockTab === 'library'}
                    onOpen={() => setDockTab('library')}
                    onReturn={() => setDockTab(libraryReturnTab.current)}
                    layer={activeLayer ?? null}
                    ids={selection.ids}
                    onStencil={(revision, entryId) => {
                      if (revision.stencil) {
                        setStencilTemplateRequest({
                          template: revision.stencil,
                          pin: { entryId, revisionId: revision.id, name: revision.name },
                        });
                        setDockTab('stencil');
                      }
                    }}
                    onUse={(revision) => {
                      setLibraryRule(null);
                      setLibrarySource(revision);
                      setDockTab('replacement');
                    }}
                    onRule={(rule, revision) => {
                      setLibraryRule(rule);
                      setLibrarySource(revision);
                      setDockTab('replacement');
                    }}
                  />
                ),
              },
              {
                id: 'replacement',
                label: 'Replace',
                content:
                  editing?.onReplacement && activeLayer && selectableGeometry ? (
                    <ReplacementPanel
                      key={activeLayer.id}
                      layer={activeLayer}
                      selection={selection}
                      librarySource={librarySource}
                      libraryRule={libraryRule}
                      editing={editing}
                      onOverlay={setReplacementOverlay}
                      onPick={setBoardPick}
                      onFit={(geometry) =>
                        setCamera(
                          fitCamera(unionBounds([board.boundsMm, geometry.boundsMm]), viewport),
                        )
                      }
                    />
                  ) : (
                    <p className={styles.emptyPanel}>Choose a visible layer to replace artwork.</p>
                  ),
              },
              {
                id: 'inspect',
                label: 'Inspect',
                content: (
                  <InspectorPanel
                    pick={inspectedPick}
                    hits={inspectHits}
                    layers={inspection}
                    onPick={pickInspection}
                    onClear={() => clearInspection()}
                    related={
                      relatedQuery && relatedPicks.length
                        ? { criterion: relatedQuery.criterion, picks: relatedPicks }
                        : null
                    }
                    onRelated={findRelated}
                    onClearRelated={() => setRelatedQuery(null)}
                  />
                ),
              },
              {
                id: 'measure',
                label: 'Measure',
                content: (
                  <MeasurementPanel
                    cursor={cursor}
                    onCursor={setCursor}
                    onAddPoint={() => commitPoint(cursor, false)}
                    kind={measurementKind}
                    onKind={changeMeasurement}
                    layers={inspection}
                    targetLayer={targetLayer}
                    onLayer={setTargetLayer}
                    snapping={snapping}
                    onSnapping={setSnapping}
                    targets={targets}
                    hover={measurementTarget}
                    onClear={clearMeasurement}
                    clearance={clearance}
                    pins={pins}
                    onPin={pinMeasurement}
                    onRemovePin={(id) =>
                      setPins((current) => current.filter((pin) => pin.id !== id))
                    }
                    onRenamePin={(id, label) =>
                      setPins((current) =>
                        current.map((pin) => (pin.id === id ? { ...pin, label } : pin)),
                      )
                    }
                    onClearPins={() => setPins([])}
                  />
                ),
              },
            ]}
          />
        </div>
        <CommandLine
          handleRef={commandLine}
          prompt={
            pathOperation
              ? `${pathOperation.kind.toUpperCase()}: pick path portion/endpoint or enter coordinates`
              : drawingInput && !procedure && !snapOverride
                ? drawingPrompt(drawingInput)
                : procedure
                  ? `${procedure.kind === 'm2p' ? 'M2P' : 'FROM'}: ${!procedure.first ? 'pick reference point' : procedure.kind === 'm2p' ? 'pick second point' : 'enter @offset or pick destination'}`
                  : snapOverride
                    ? `Object Snap Override: ${snapLabels[snapOverride]} — pick point`
                    : coordinatePrompt
                      ? coordinatePrompt === 'angle'
                        ? 'UCS: specify rotation angle in degrees'
                        : 'UCS: specify origin (pick or #x,y), or Z / World'
                      : placement
                        ? placement.pending
                          ? 'COPY: processing accepted destination…'
                          : `${placement.kind.toUpperCase()}: specify ${placement.kind === 'paste' || placement.base ? (placement.kind === 'copy' ? 'destination (Enter finishes)' : 'destination') : 'base point'} (pick, #x,y or @dx,dy)`
                        : ''
          }
          onCancel={() => {
            setDrawingInput(null);
            setCoordinatePrompt(null);
            setPlacement(null);
            setSnapOverride(null);
            setProcedure(null);
          }}
          onCommand={(command) => {
            const words = command.trim().split(/\s+/),
              name = words[0]?.toUpperCase();
            try {
              if (drawingInput?.kind === 'polyline' && /^(C|CLOSE)$/i.test(command)) {
                commitDrawing(finishPolyline(drawingInput, true));
                return 'Polyline closed.';
              }
              if (name === 'ARRAYRECT' || name === 'ARRAY') {
                startArray('rectangular');
                return 'Set array source, counts and pitches in the Array dock.';
              }
              if (name === 'ARRAYPOLAR') {
                startArray('polar');
                return 'Set array source, centre, count and sweep in the Array dock.';
              }
              const drawingCommand: Record<string, DrawingKind> = {
                // Aliases start complete tools; prompt options are handled before this command table.
                LINE: 'line',
                L: 'line',
                POLYLINE: 'polyline',
                PLINE: 'polyline',
                PL: 'polyline',
                RECTANGLE: 'rectangle',
                RECTANG: 'rectangle',
                REC: 'rectangle',
                CIRCLE: 'circle',
                C: 'circle',
                POLYGON: 'polygon',
                POL: 'polygon',
              };
              const kind = drawingCommand[name ?? ''];
              if (kind && drawingTools.includes(kind)) {
                startDrawing(kind);
                return drawingPrompt({
                  kind,
                  points: [],
                  width: drawingWidth,
                  sides: kind === 'polygon' ? 0 : 6,
                  frame,
                });
              }
              if (name === 'ORTHO') {
                if (words.length > 2 || (words[1] && !/^(ON|OFF)$/i.test(words[1])))
                  throw new Error('Use ORTHO [ON/OFF].');
                const value = words[1] ? words[1].toUpperCase() === 'ON' : !ortho;
                setOrtho(value);
                return `Ortho ${value ? 'on' : 'off'}.`;
              }
              if (name === 'POLAR') {
                const value = /^OFF$/i.test(words[1] ?? '')
                  ? 0
                  : Number(words[1] ?? (polarIncrement ? 0 : lastPolarIncrement.current));
                if (words.length > 2 || ![0, 15, 30, 45, 90].includes(value))
                  throw new Error('Use POLAR 15/30/45/90 or OFF.');
                setIncrement(value);
                return `Polar increment ${value} degrees.`;
              }
              if (drawingInput && /^(W|WIDTH)$/i.test(name ?? '')) {
                const width = Number(words[1]);
                if (
                  words.length !== 2 ||
                  !Number.isFinite(width) ||
                  width <= 0 ||
                  width > 1_000_000
                )
                  throw new Error('Use WIDTH positive-mm.');
                setDrawingInput({ ...drawingInput, width });
                setDrawingWidth(width);
                return `Drawing width ${width} mm.`;
              }
              if (
                drawingInput?.points.length &&
                (drawingInput.kind === 'rectangle' || drawingInput.kind === 'circle') &&
                /^(D|DIMENSIONS|DIAMETER)$/i.test(name ?? '')
              ) {
                const input = {
                  ...drawingInput,
                  dimensionMode:
                    drawingInput.kind === 'circle' ? ('diameter' as const) : ('rectangle' as const),
                };
                if (words.length === 1) {
                  setDrawingInput(input);
                  return drawingPrompt(input);
                }
                commitDrawing(drawingDimension(input, words.slice(1).join(' ')));
                return 'Dimensions accepted.';
              }
              if (name === 'HELP')
                return 'Drawing: LINE/L, PLINE/PL (Enter finishes, C closes), RECTANGLE/REC (D width,height), CIRCLE/C (radius or D diameter), POLYGON/POL (sides, centre, circumradius); WIDTH mm; ORTHO ON/OFF (F8), POLAR 15/30/45/90/OFF (F10). Typed points: #x,y, @dx,dy, @distance<angle; UCS/WCS, MOVE/COPY/COPYBASE/PASTECLIP/PASTEORIG and snap modifiers remain available.';
              if (drawingInput && !command.trim()) {
                if (drawingInput.kind !== 'polyline') return drawingPrompt(drawingInput);
                commitDrawing(finishPolyline(drawingInput, false));
                return 'Polyline finished.';
              }
              if (!command.trim()) {
                if (placement?.kind === 'copy' && placement.base) {
                  setPlacement(null);
                  return 'COPY finished.';
                }
                return 'Specify a point or press Escape to cancel.';
              }
              if (coordinatePrompt === 'angle') {
                const angle = Number(command);
                if (!Number.isFinite(angle))
                  throw new Error('Enter a finite rotation angle in degrees.');
                setFrame({ ...frame, angle: angle % 360 });
                setCoordinatePrompt(null);
                return `UCS angle ${angle} degrees.`;
              }
              if (coordinatePrompt === 'origin' && /^(Z|WORLD|W)$/i.test(name ?? '')) {
                if (name === 'Z') {
                  setCoordinatePrompt('angle');
                  return 'Specify rotation angle in degrees.';
                }
                setFrame(worldFrame);
                setCoordinatePrompt(null);
                return 'WCS restored.';
              }
              const aliases: Record<string, SnapMode> = {
                END: 'endpoint',
                MID: 'midpoint',
                CEN: 'center',
                GCEN: 'geometric-center',
                QUA: 'quadrant',
                INT: 'intersection',
                PER: 'perpendicular',
                TAN: 'tangent',
                NEA: 'nearest',
                NOD: 'node',
                INS: 'insertion',
                EXT: 'extension',
                PAR: 'parallel',
                APP: 'apparent-intersection',
              };
              const snapMode =
                aliases[name ?? ''] ??
                ([...snapModes, 'extension', 'parallel', 'apparent-intersection'].find(
                  (value) => value.toUpperCase() === name,
                ) as SnapMode | undefined);
              if (snapMode && words.length === 1) {
                setSnapOverride(snapMode);
                return `Override: ${snapLabels[snapMode]}; pick next point.`;
              }
              if (name === 'M2P' || name === 'MTP' || name === 'FROM') {
                setProcedure({ kind: name === 'FROM' ? 'from' : 'm2p', first: null });
                return 'Specify reference point.';
              }
              if (name === 'NONE') {
                setSnapOverride('none');
                setProcedure(null);
                return 'Snapping disabled for the next point only.';
              }
              const placementCommands: Record<string, 'move' | 'copy' | 'copybase' | 'paste'> = {
                MOVE: 'move',
                M: 'move',
                COPY: 'copy',
                CO: 'copy',
                COPYBASE: 'copybase',
                PASTE: 'paste',
                PASTECLIP: 'paste',
              };
              if (name === 'INSERT')
                return 'INSERT requires a block/drawing source and is not supported. Use PASTECLIP for clipboard artwork, or import artwork files.';
              if (name === 'PASTEORIG') {
                if (!editing || editing.disabled || !editing.canPaste)
                  throw new Error('Clipboard paste is unavailable.');
                editing.onPaste?.();
                return 'Pasted at original world coordinates.';
              }
              const operation = placementCommands[name ?? ''];
              if (operation && words.length === 1) {
                startPlacement(operation);
                return 'Specify reference point on canvas or enter coordinates.';
              }
              if (drawingInput?.kind === 'polygon' && !drawingInput.sides) {
                const sides = Number(command);
                if (!Number.isInteger(sides) || sides < 3 || sides > 256)
                  throw new Error('Polygon needs 3–256 sides.');
                setDrawingInput({ ...drawingInput, sides });
                return 'Specify polygon centre.';
              }
              if (
                drawingInput?.kind === 'rectangle' &&
                drawingInput.dimensionMode === 'rectangle'
              ) {
                commitDrawing(drawingDimension(drawingInput, command));
                return 'Rectangle dimensions accepted.';
              }
              if (
                drawingInput &&
                (drawingInput.kind === 'line' || drawingInput.kind === 'polyline') &&
                drawingInput.points.length &&
                !procedure &&
                !/[,<]/.test(command) &&
                Number.isFinite(Number(command))
              ) {
                acceptInputPoint(
                  drawingLengthPoint(drawingInput, command, draftSnap?.point ?? cursor),
                );
                return 'Length accepted.';
              }
              if (
                (drawingInput?.kind === 'circle' || drawingInput?.kind === 'polygon') &&
                drawingInput.points.length &&
                !procedure &&
                !/[,<]/.test(command)
              ) {
                commitDrawing(drawingDimension(drawingInput, command));
                return `${drawingInput.kind.toUpperCase()} accepted.`;
              }
              if (
                pathOperation ||
                (drawingInput && !/^(UCS|WCS)$/i.test(name ?? '')) ||
                placement ||
                procedure ||
                (activeReplacementPick && /[,<]/.test(command))
              ) {
                acceptInputPoint(parseCoordinate(command, frame, lastPoint.current));
                return 'Point accepted.';
              }
              if (name === 'UCS' || name === 'WCS') {
                setDrawingInput(null);
                if (name === 'WCS' || /^W(ORLD)?$/i.test(words[1] ?? '')) {
                  setFrame(worldFrame);
                  setCoordinatePrompt(null);
                  return 'WCS restored.';
                }
                if (words.length === 1 || /^O(RIGIN)?$/i.test(words[1] ?? '')) {
                  setCoordinatePrompt('origin');
                  return 'Specify UCS origin by point entry or canvas pick.';
                }
                if (/^Z$/i.test(words[1] ?? '') && words.length === 3) {
                  const angle = Number(words[2]);
                  if (!Number.isFinite(angle))
                    throw new Error('UCS Z requires a finite angle in degrees.');
                  setFrame({ ...frame, angle: angle % 360 });
                  return `UCS angle ${angle} degrees.`;
                }
                if (words.length !== 2)
                  throw new Error('Use UCS, UCS x,y, UCS Z angle, or UCS WORLD.');
                const origin = parseCoordinate(words[1] ?? '', frame, lastPoint.current);
                setFrame({ ...frame, origin });
                lastPoint.current = origin;
                return 'UCS origin set.';
              }
              if (coordinatePrompt) {
                acceptInputPoint(parseCoordinate(command, frame, lastPoint.current));
                return 'UCS origin set.';
              }
              if (mode === 'measure' && /[,<]/.test(command)) {
                acceptInputPoint(parseCoordinate(command, frame, lastPoint.current));
                return 'Measurement point accepted.';
              }
              if (name === 'HELP')
                return 'Snaps: END/MID/CEN/GCEN/QUA/INT/PER/TAN/NEA/NOD/EXT/PAR/APP; M2P/FROM/NONE; MOVE/COPY: base then destination; COPYBASE: clipboard reference; PASTE/PASTECLIP: destination; PASTEORIG: original world placement; UCS [x,y / Z degrees / WORLD], WCS; points: #x,y absolute UCS, @dx,dy relative UCS, @distance<degrees. All lengths in mm.';
              return null;
            } catch (error) {
              return error instanceof Error ? error.message : String(error);
            }
          }}
          onZoomScale={zoom}
          actions={[
            ...applicationMenus.flatMap((menu) => menu.actions),
            ...editActions,
            ...gridActions,
            ...originActions,
            ...zoomActions,
            { label: 'Compare layers', run: () => setDockTab('comparison') },
            { label: 'D-code definitions', run: () => setDockTab('dcodes') },
            {
              label: 'Fit all',
              disabled: !bounds,
              run: () => setCamera(fitCamera(bounds, viewport)),
            },
            { label: 'Pan', run: () => activateTool('pan') },
            { label: 'Select pattern', run: () => activateTool('select') },
            { label: 'Inspect artwork', run: () => activateTool('inspect') },
            { label: 'Point distance', run: () => changeMeasurement('point') },
          ]}
        />
        <fieldset className={styles.readout} aria-label="Viewer status bar">
          <button
            type="button"
            aria-label="Toggle world origin"
            aria-pressed={showOrigin}
            onClick={() => setShowOrigin(!showOrigin)}
          >
            Origin
          </button>
          <button
            type="button"
            aria-label="Toggle grid"
            title="Cycle grid: Off → mm → in → Off"
            aria-pressed={grid.enabled}
            onClick={() => setGrid(cycleGrid(grid))}
          >
            Grid {grid.enabled ? grid.units : 'off'}
          </button>
          <output
            className={styles.readoutField}
            aria-label="Displayed grid spacing"
            title={gridSpacingText}
          >
            {gridSpacingText}
          </output>
          <fieldset
            className={styles.coordinates}
            aria-label="Cursor coordinates"
            title={coordinateText}
          >
            <span>X {localCursor.x.toFixed(3)} · </span>
            <span>
              Y {localCursor.y.toFixed(3)} mm {frame === worldFrame ? 'WCS' : 'UCS'}
            </span>
          </fieldset>
          <output
            className={styles.readoutField}
            aria-label="Measured distance"
            title={measurementText}
          >
            {measurementText}
          </output>
          <span className={styles.renderStats} title={renderText}>
            <span>{camera.pixelsPerMm.toFixed(2)} px/mm · </span>
            <span>draw {drawMs.toFixed(2)} ms</span>
          </span>
        </fieldset>
      </div>
    </StencilReviewProvider>
  );
}
