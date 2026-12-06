'use client';

import {
  type GeometryDocument,
  marqueeItems,
  SelectionIndex,
  type SelectionItem,
  selectionItems,
  unionBounds,
} from '@gerber-studio/geometry';
import { drawGeometry, strokeGeometry, strokePreviewHairlines } from '@gerber-studio/renderer';
import type {
  BoardDocument,
  BoundsMm,
  DrawingArray,
  DrawingDefinition,
  DrawingPrimitive,
  PointMm,
} from '@gerber-studio/shared';
import {
  type Ref,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { primitiveVertices, resolveDrawingDefinitions } from '../artwork/drawing';
import { artworkSubset } from '../artwork/geometry';
import { gerberAnchors, gerberPadCentre } from '../artwork/gerber-anchors';
import { mirrorTransform } from '../artwork/mirror';
import { breakPath, extendPath, trimPath } from '../artwork/path-editing';
import {
  type LibrarySearchRequest,
  type ReplacementMatchReview,
  type ReplacementOverlay,
  ReplacementPanel,
} from '../artwork/ReplacementPanel';
import {
  type ArtworkEditing,
  type ArtworkSelection,
  isEditingText,
  type PlacementKind,
} from '../artwork/types';
import { recordFirstDraw } from '../import/timing';
import { LibraryPanel } from '../library/LibraryPanel';
import type { LibraryRevision, LibraryRule } from '../library/model';
import { CentroidImportPanel } from '../pick-and-place/CentroidImportPanel';
import { type CentroidOperation, CentroidPanel } from '../pick-and-place/CentroidPanel';
import {
  type CentroidTransform,
  centroidMirror,
  centroidSelection,
  countCentroidGroupShapes,
  transformCentroids,
} from '../pick-and-place/geometry';
import {
  defaultMapLeaderLayout,
  drawCentroidMap,
  fitCentroidMap,
  layoutCentroidMap,
  type MapLeaderLayout,
} from '../pick-and-place/leader-map';
import { mapArtworkBounds, mapRouteObstacles } from '../pick-and-place/leader-routing';
import {
  type Centroid,
  type CentroidSet,
  type CentroidSideFilter,
  centroidBounds,
  type DesignatorLocatorKey,
  locateDesignators,
  matchesCentroidSide,
  noCentroidSets,
  validPadRadius,
} from '../pick-and-place/model';
import {
  type CentroidEmphasis,
  type CentroidHit,
  centroidHitRadius,
  drawCentroids,
  drawLocatedCentroids,
  drawPadRadius,
  hitCentroid,
} from '../pick-and-place/overlay';
import {
  type CentroidUnit,
  type CentroidUnitSource,
  centroidGerberBounds,
  convertCentroidUnits,
  suggestCentroidUnit,
} from '../pick-and-place/units';
import type { Preferences } from '../preferences/settings';
import { type ProjectView, restorePins, serialisePins } from '../project/pins';
import { TipsEnabled, Tooltip } from '../ui/Tooltip';
import { type TooltipPoint, tooltipHoverDelay } from '../ui/tooltip-placement';
import { ArrayPanel } from './ArrayPanel';
import { CentroidTooltip } from './CentroidTooltip';
import { CommandLine, type CommandLineAction, type CommandLineHandle } from './CommandLine';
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
import { GerberAnchorDialog } from './GerberAnchorDialog';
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
  commandFocusShortcut,
  defaultNavigation,
  effectiveBindings,
  keyChord,
  moveToNewLayerShortcut,
  navigationMenuShortcut,
  navigationProfiles,
  pointerNavigation,
  resolveNavigationKey,
  stencilPresetSlots,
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
import { StencilPresetPicker } from './StencilPresetPicker';
import { StencilReviewHost, StencilReviewProvider } from './StencilReviewDock';
import {
  applySelection,
  crossingItems,
  type SelectionOperation,
  selectionOperation,
  selectionRectangle,
} from './selection';
import { drawGroupConnectors, drawSelectionCorners, highlightColours } from './selection-highlight';
import { oneOf, useSessionSetting } from './session-setting';
import { type SnapMode, type SnapOverride, snapLabels, snapModes } from './snap-geometry';
import { drawSnapMarker } from './snap-marker';
import {
  findStencilRecipes,
  rememberStencilRecipe,
  type SavedStencilPreset,
  useStencilRecipeCatalogue,
  useStencilRecipePreferences,
} from './stencil-recipe-access';
import { ToolGlyph } from './ToolGlyph';
import { toolTabIds, unavailableToolTabs } from './tool-context';
import { useClearance } from './useClearance';
import { type SelectionSession, usePatternSelection } from './usePatternSelection';
import { useViewCamera } from './useViewCamera';
import styles from './Viewer.module.css';

type PointPlacement = PlacementKind | 'copybase' | 'paste' | 'mirror';
const mirrorOptions = [
  { label: 'Keep originals', value: 'NO' },
  { label: 'Replace originals', value: 'YES' },
];
const defaultPadRadius = '0.5';
const noLocatedDesignators: ReadonlySet<DesignatorLocatorKey> = new Set();
const noCentroidPreviews: readonly Centroid[] = [];
const orthoHint = 'Shift toggles Ortho';
const canvasRepeatHint = 'Space repeats the last eligible command when idle.';
const canvasTransferHint = `${moveToNewLayerShortcut} moves selected artwork to a new layer when idle.`;
const placementCommandNames: Record<PointPlacement, string> = {
  move: 'MOVE',
  copy: 'COPY',
  moveToNew: 'MOVENEW',
  copyToNew: 'COPYNEW',
  copybase: 'COPYBASE',
  paste: 'PASTE',
  mirror: 'MIRROR',
};

type SelectionScope = 'selected' | 'visible';
type LayerSelection = {
  layerId: string;
  geometry: GeometryDocument;
  items: readonly SelectionItem[];
  fromLayerMenu?: boolean;
};

type CentroidPick = CentroidOperation & { owner: CentroidSet; base?: PointMm };

function centroidPlacement(pick: CentroidPick, point: PointMm): CentroidTransform {
  if (pick.kind === 'rotate')
    return { angle: (pick.degrees * Math.PI) / 180, origin: point, destination: point };
  if (!pick.base) throw new Error('Pick a centroid or mirror start point first.');
  if (pick.kind === 'mirror') return centroidMirror(pick.base, point);
  return { angle: 0, origin: pick.base, destination: point };
}

function fitCentroidBounds(extent: BoundsMm): BoundsMm {
  // A lone centroid has zero extent. Give it a small physical neighbourhood for useful zoom.
  if (extent.min.x !== extent.max.x || extent.min.y !== extent.max.y) return extent;
  return {
    min: { x: extent.min.x - 0.5, y: extent.min.y - 0.5 },
    max: { x: extent.max.x + 0.5, y: extent.max.y + 0.5 },
  };
}

// Workspace controls delegate camera, placement and object selection to the viewer owner.
export interface ViewerCommands {
  fit: (bounds: BoundsMm) => void;
  focusCommandLine: () => void;
  paste: (layerId?: string | null) => void;
  selectLayerObjects: (layerId: string) => void;
}

const propertyTitles = {
  array: 'Array',
  drawing: 'Draw',
  move: 'Move',
  measure: 'Measurement',
  stencilChecks: 'Stencil checks',
};

// Consumes canonical board geometry without modifying it; editing is delegated to the session owner.
export function Viewer({
  board,
  centroidSets = noCentroidSets,
  centroidUnitSources,
  onCentroidChange,
  onImportCentroids,
  onExportCentroidMap,
  preferences,
  onPreferences,
  onShowPreferences,
  onInspect,
  activeLayerId = null,
  selectedLayerIds,
  onObjectSelectionChange,
  menuHost,
  selectionStatusHost,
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
  centroidSets?: readonly CentroidSet[];
  centroidUnitSources?: Pick<WeakMap<readonly Centroid[], CentroidUnitSource>, 'get'>;
  onCentroidChange?: (
    owner: CentroidSet,
    next: CentroidSet | null,
    unitSource?: CentroidUnitSource,
  ) => void;
  onImportCentroids?: (() => void) | undefined;
  onExportCentroidMap?: (
    format: 'svg' | 'pdf',
    points: readonly Centroid[],
    sourceName: string,
    side: CentroidSideFilter,
    layout: MapLeaderLayout,
  ) => void;
  preferences?: Preferences;
  onPreferences?: (patch: Partial<Preferences>) => void;
  onShowPreferences?: () => void;
  editing?: ArtworkEditing;
  onInspect: (id: string) => void;
  activeLayerId?: string | null;
  selectedLayerIds?: readonly string[];
  onObjectSelectionChange?: (hasSelection: boolean) => void;
  menuHost?: HTMLElement | null;
  selectionStatusHost?: HTMLElement | null;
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
  const [drawingWidth, setDrawingWidth] = useSessionSetting(
    'draw.width',
    1,
    (value) => Number.isFinite(value) && value > 0 && value <= 1_000_000,
  );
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
  const [ortho, setOrtho] = useSessionSetting(
    'draw.ortho',
    false,
    (value) => typeof value === 'boolean',
  );
  const [shiftHeld, setShiftHeld] = useState(false);
  useEffect(() => {
    // Shift also controls the canvas preview when focus is in the command field.
    const update = (event: KeyboardEvent) => {
      if (event.key === 'Shift') setShiftHeld(event.shiftKey);
    };
    // A release outside the window may never dispatch a keyup here.
    const reset = () => setShiftHeld(false);
    window.addEventListener('keydown', update);
    window.addEventListener('keyup', update);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', update);
      window.removeEventListener('keyup', update);
      window.removeEventListener('blur', reset);
    };
  }, []);
  const [arrayKind, setArrayKind] = useSessionSetting<DrawingArray['kind']>(
    'array.kind',
    'rectangular',
    oneOf('rectangular', 'polar'),
  );
  const [polarIncrement, setPolarIncrement] = useSessionSetting<number>(
    'draw.polar',
    0,
    oneOf<number>(0, 15, 30, 45, 90),
  );
  const [lastPolarIncrement, setLastPolarIncrement] = useSessionSetting<number>(
    'draw.lastPolar',
    45,
    oneOf<number>(15, 30, 45, 90),
  );
  const setIncrement = (angle: number) => {
    setPolarIncrement(angle);
    if (angle > 0) setLastPolarIncrement(angle);
  };
  const [drawingPolarity, setDrawingPolarity] = useSessionSetting<'dark' | 'clear'>(
    'draw.polarity',
    'dark',
    oneOf('dark', 'clear'),
  );
  const [comparison, setComparison] = useState<ComparisonOverlay | null>(null);
  // Definition spans distinguish redefined tools; the geometry owner invalidates picks after editing.
  const [dcodeSelections, setDcodeSelections] = useState(
    new Map<
      string,
      {
        owner: GeometryDocument | null;
        offset: number;
        picks: readonly InspectPick[];
      }
    >(),
  );
  useEffect(() => {
    setDcodeSelections((saved) => {
      if (!saved.size) return saved;
      const current = new Map(saved);
      for (const [id, selection] of saved)
        if (!board.layers.some((layer) => layer.id === id && layer.geometry === selection.owner))
          current.delete(id);
      return current.size === saved.size ? saved : current;
    });
  }, [board.layers]);
  const [localOrigin, setLocalOrigin] = useState(true);
  const showOrigin = preferences?.showOrigin ?? localOrigin;
  const setShowOrigin = (value: boolean) => {
    setLocalOrigin(value);
    onPreferences?.({ showOrigin: value });
  };
  const originActions: readonly CommandLineAction[] = [
    {
      label: 'Set UCS origin',
      command: 'UCS',
      run: () => {
        setCentroidGesture(null);
        setDrawingInput(null);
        setPlacement(null);
        setProcedure(null);
        setSnapOverride(null);
        setZoomTool(null);
        setCoordinatePrompt('origin');
        canvas.current?.focus();
      },
    },
    { label: 'World coordinate system', command: 'WCS', run: () => setFrame(worldFrame) },
    { label: 'Show origin', checked: showOrigin, run: () => setShowOrigin(!showOrigin) },
    {
      label: 'Go to origin',
      run: () => setCamera((current) => ({ ...current, centre: frame.origin })),
    },
  ];
  const [localGrid, setLocalGrid] = useState(defaultGrid);
  const [showStencilGuides, setShowStencilGuides] = useState(false);
  const stencilGuideAction: MenuAction = {
    label: 'Stencil guides',
    checked: showStencilGuides,
    run: () => setShowStencilGuides((visible) => !visible),
  };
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
  const [dockTab, setDockTab] = useSessionSetting<string>(
    'dock.tool',
    'matching',
    oneOf<string>(...toolTabIds),
  );
  const [propertiesTool, setPropertiesTool] = useSessionSetting<
    'array' | 'drawing' | 'move' | 'measure' | 'stencilChecks' | ''
  >('dock.propertiesTool', '', oneOf('', 'array', 'drawing', 'move', 'measure', 'stencilChecks'));
  const [propertiesRequest, setPropertiesRequest] = useState<object | null>(null);
  const openProperties = useCallback(
    (tool: Exclude<typeof propertiesTool, ''>) => {
      setPropertiesTool(tool);
      setDockTab('properties');
      setPropertiesRequest({});
    },
    [setPropertiesTool, setDockTab],
  );
  const showingMove = dockTab === 'properties' && propertiesTool === 'move';
  const [centroidFile, setCentroidFile] = useState<string>();
  const activeCentroids = centroidSets.find(({ id }) => id === centroidFile) ?? centroidSets.at(-1);
  const [centroidGesture, setCentroidGesture] = useState<CentroidPick | null>(null);
  // A prompt owns the immutable file and cannot target another file after a switch or edit.
  const centroidPick =
    centroidGesture?.owner === activeCentroids &&
    activeCentroids?.visible &&
    !editing?.disabled &&
    dockTab === 'centroids'
      ? centroidGesture
      : null;
  useEffect(() => {
    if (centroidGesture && !centroidPick) setCentroidGesture(null);
  }, [centroidGesture, centroidPick]);
  const pickingCentroidBase = centroidPick?.kind === 'move' && !centroidPick.base;
  const [centroidAngles, setCentroidAngles] = useSessionSetting(
    'centroids.arrows',
    false,
    (value) => typeof value === 'boolean',
  );
  const [centroidSide, setCentroidSide] = useSessionSetting<CentroidSideFilter>(
    'centroids.side',
    'both',
    oneOf('both', 'top', 'bottom'),
  );
  const [designatorsOnly, setDesignatorsOnly] = useSessionSetting(
    'centroids.designatorsOnly',
    false,
    (value) => typeof value === 'boolean',
  );
  const [leaderLayout, setLeaderLayout] = useSessionSetting<MapLeaderLayout>(
    'centroids.leaderLayout',
    defaultMapLeaderLayout,
    (value) => value === 'obstacle-aware' || value === 'straight',
  );
  const [centroidMapMode, setCentroidMapMode] = useSessionSetting(
    'centroids.mapMode',
    false,
    (value) => typeof value === 'boolean',
  );
  const [showPadRadius, setShowPadRadius] = useSessionSetting(
    'centroids.showPadRadius',
    true,
    (value) => typeof value === 'boolean',
  );
  const [locator, setLocator] = useState<{
    fileId: string;
    side: CentroidSideFilter;
    keys: ReadonlySet<DesignatorLocatorKey>;
    flash: boolean;
  } | null>(null);
  const locatedDesignators =
    activeCentroids?.visible &&
    locator?.fileId === activeCentroids.id &&
    locator.side === centroidSide
      ? locator.keys
      : noLocatedDesignators;
  const locatedCentroids = useMemo(
    () =>
      activeCentroids && locatedDesignators.size
        ? locateDesignators(activeCentroids, locatedDesignators, centroidSide)
        : [],
    [activeCentroids, locatedDesignators, centroidSide],
  );
  const [designatorHover, setDesignatorHover] = useState<{
    owner: CentroidSet;
    side: CentroidSideFilter;
    key: DesignatorLocatorKey;
  } | null>(null);
  // Hover owns a rendered file and side. Dropping that scope also drops its temporary ring.
  const previewDesignator =
    dockTab === 'centroids' &&
    !centroidPick &&
    activeCentroids?.visible &&
    designatorHover?.owner === activeCentroids &&
    designatorHover.side === centroidSide
      ? designatorHover
      : null;
  useEffect(() => {
    if (designatorHover && !previewDesignator) setDesignatorHover(null);
  }, [designatorHover, previewDesignator]);
  const previewCentroids = useMemo(
    () =>
      previewDesignator
        ? locateDesignators(
            previewDesignator.owner,
            new Set([previewDesignator.key]),
            previewDesignator.side,
          )
        : [],
    [previewDesignator],
  );
  useEffect(() => {
    if (!locator?.flash) return;
    // A subsequent pick restarts the pulse and owns its timeout.
    const timer = setTimeout(() => {
      setLocator((current) => (current === locator ? { ...locator, flash: false } : current));
    }, 650);
    return () => clearTimeout(timer);
  }, [locator]);
  // Radius edits belong to the active file. A newly imported file starts at the default.
  const [editedPadRadius, setEditedPadRadius] = useState<{
    fileId: string;
    value: string;
  }>();
  const padRadiusInput =
    editedPadRadius && editedPadRadius.fileId === activeCentroids?.id
      ? editedPadRadius.value
      : defaultPadRadius;
  const padRadius = Number(padRadiusInput);
  // Preview and hit testing use the same selected occurrences in world millimetres.
  const padPositions = useMemo(
    () => locatedCentroids.map(({ position }) => position),
    [locatedCentroids],
  );
  const tipsEnabled = useContext(TipsEnabled);
  const [centroidHover, setCentroidHover] = useState<CentroidHit | null>(null);
  const centroidPointer = useRef<TooltipPoint>(null);
  const [centroidTooltip, setCentroidTooltip] = useState<{
    hit: CentroidHit;
    pointer: TooltipPoint | null;
  } | null>(null);
  useEffect(() => {
    if (!tipsEnabled) {
      setCentroidTooltip(null);
      return;
    }
    if (!centroidHover) return;
    const timer = setTimeout(
      () => setCentroidTooltip({ hit: centroidHover, pointer: centroidPointer.current }),
      tooltipHoverDelay,
    );
    return () => clearTimeout(timer);
  }, [centroidHover, tipsEnabled]);
  const libraryReturnTab = useRef('matching');
  const canvas = useRef<HTMLCanvasElement>(null);
  const centroidMapCanvas = useRef<HTMLCanvasElement>(null);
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
  const [mode, setMode] = useSessionSetting<'pan' | 'measure' | 'inspect' | 'select'>(
    'canvas.mode',
    'select',
    oneOf('pan', 'measure', 'inspect', 'select'),
  );
  // A restored Measure mode may come from a session that stored the retired Measure tab.
  useEffect(() => {
    if (mode === 'measure') openProperties('measure');
  }, [mode, openProperties]);
  const [cursor, setCursor] = useState<PointMm>({ x: 0, y: 0 });
  const [localCrosshair, setLocalCrosshair] = useState(true);
  const crosshair = preferences?.crosshair ?? localCrosshair;
  const setCrosshair = (value: boolean) => {
    setLocalCrosshair(value);
    onPreferences?.({ crosshair: value });
  };
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    kind: 'canvas' | 'snap' | 'stencil-presets';
  } | null>(null);
  const [navigationNotice, setNavigationNotice] = useState('');
  const closeContextMenu = (restoreFocus: boolean) => {
    setContextMenu(null);
    if (restoreFocus) canvas.current?.focus();
  };
  const [targets, setTargets] = useState<readonly SnapTarget[]>([]);
  const points = useMemo(() => targets.map((target) => target.point), [targets]);
  const [measurementKind, setMeasurementKind] = useSessionSetting<MeasurementKind>(
    'measure.kind',
    'point',
    oneOf('point', 'centre', 'clearance'),
  );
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
  const [localSnapping, setLocalSnapping] = useState(true);
  const snapping = preferences?.snapping ?? localSnapping;
  const setSnapping = (value: boolean) => {
    setLocalSnapping(value);
    onPreferences?.({ snapping: value });
  };
  const [targetLayer, setTargetLayer] = useState('');
  const [drawMs, setDrawMs] = useState(0);
  const [replacementOverlay, setReplacementOverlay] = useState<ReplacementOverlay | null>(null);
  const [replacementMatchReview, setReplacementMatchReview] =
    useState<ReplacementMatchReview | null>(null);
  const [stencilTemplateRequest, setStencilTemplateRequest] =
    useState<Parameters<typeof StencilPanel>[0]['templateRequest']>(null);
  const [lastStencilEdit, setLastStencilEdit] =
    useState<Parameters<NonNullable<Parameters<typeof StencilPanel>[0]['onAppliedTemplate']>>[0]>();
  const [stencilPresetPicker, setStencilPresetPicker] = useState(false);
  const stencilCatalogue = useStencilRecipeCatalogue(!!editing?.onReplacement);
  const stencilRecipePreferences = useStencilRecipePreferences();
  const stencilPresets = useMemo(
    () => findStencilRecipes(stencilCatalogue.library, ''),
    [stencilCatalogue.library],
  );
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
  }, [stencilOperationRequest, setDockTab]);
  const [librarySource, setLibrarySource] = useState<LibraryRevision | null>(null);
  const [libraryRule, setLibraryRule] = useState<LibraryRule | null>(null);
  const [librarySearch, setLibrarySearch] = useState<LibrarySearchRequest | null>(null);
  const clearLibrarySearch = useCallback((handled: LibrarySearchRequest) => {
    setLibrarySearch((current) => (current === handled ? null : current));
  }, []);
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
  const [alignmentPick, setAlignmentPick] = useState<readonly ArtworkSelection[] | null>(null);
  const [alignmentCandidates, setAlignmentCandidates] = useState<readonly InspectPick[]>([]);
  const [pickedAlignment, setPickedAlignment] = useState<MoveTarget | null>(null);
  const [gerberAnchorTarget, setGerberAnchorTarget] = useState<{
    target: ArtworkSelection;
    initial: PointMm;
    centroid: PointMm;
  } | null>(null);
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
    pointMenu?: { x: number; y: number };
  } | null>(null);
  const selectionDrag = useRef<{
    start: PointMm;
    world: PointMm;
    operation: SelectionOperation;
  } | null>(null);
  const [marquee, setMarquee] = useState<{ start: PointMm; end: PointMm } | null>(null);
  // Retain the stored tab preference when widening the former marquee-only setting.
  const [selectionScope, setSelectionScope] = useSessionSetting<SelectionScope>(
    'select.marquee',
    'visible',
    oneOf('selected', 'visible'),
  );
  const zoomWindow = useRef<{ start: PointMm; world: PointMm; pointerId: number } | null>(null);
  const activateTool = (tool: typeof mode) => {
    setCentroidGesture(null);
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
    setAlignmentPick(null);
    setAlignmentCandidates([]);
    // Explicit tool changes reveal their controls while retaining the last Properties view for review.
    if (tool === 'measure') openProperties('measure');
    else if (tool === 'inspect') setDockTab(tool);
    else if (
      tool !== mode &&
      !['properties', 'replacement', 'comparison', 'dcodes', 'centroids'].includes(dockTab)
    )
      setDockTab('matching');
    canvas.current?.focus();
  };
  const activeLayer = board.layers.find((layer) => layer.id === activeLayerId);
  const rememberedDcode = activeLayer && dcodeSelections.get(activeLayer.id);
  const activeDcode =
    rememberedDcode && rememberedDcode.owner === activeLayer?.geometry
      ? rememberedDcode
      : undefined;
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
  const patternSelection = usePatternSelection(
    session,
    pairComponents,
    preferences?.matchingTolerance,
  );
  const visibleSelectionLayers = useMemo(
    () =>
      board.layers.filter(
        (layer) => layer.visible && layer.opacity > 0 && layer.state === 'ready' && layer.geometry,
      ),
    [board.layers],
  );
  const selectableLayers = useMemo(() => {
    if (selectionScope === 'visible') return visibleSelectionLayers;
    const selected = new Set(selectedLayerIds ?? (activeLayerId ? [activeLayerId] : []));
    return visibleSelectionLayers.filter((layer) => selected.has(layer.id));
  }, [activeLayerId, visibleSelectionLayers, selectionScope, selectedLayerIds]);
  const activeLayerSelectable = selectableLayers.some((layer) => layer.id === activeLayerId);
  // Matching consumes the active session. Picks on other layers retain their own layer and geometry.
  const [extraSelection, setExtraSelection] = useState<{
    owner: SelectionSession;
    layers: readonly LayerSelection[];
  } | null>(null);
  const extraLayers = useMemo(
    () =>
      extraSelection?.owner === session
        ? extraSelection.layers.filter((entry) =>
            // The layer menu explicitly targets a layer outside the canvas gesture scope.
            (entry.fromLayerMenu ? visibleSelectionLayers : selectableLayers).some(
              (layer) => layer.id === entry.layerId && layer.geometry === entry.geometry,
            ),
          )
        : [],
    [extraSelection, selectableLayers, session, visibleSelectionLayers],
  );
  useEffect(() => {
    // Drop invalid picks so unhiding, undoing or widening the scope cannot revive them.
    if (extraSelection && extraLayers.length !== extraSelection.layers.length)
      setExtraSelection(extraLayers.length ? { owner: session, layers: extraLayers } : null);
  }, [extraLayers, extraSelection, session]);
  const [radiusSelection, setRadiusSelection] = useState<{
    owner: SelectionSession;
    ids: readonly string[];
    positions: readonly PointMm[];
    radius: number;
    layers: readonly (LayerSelection & {
      groups: readonly (readonly string[])[];
      shared: ReadonlySet<string>;
    })[];
    message: string;
    warning: string;
  }>();
  // The active layer's membership survives visibility changes on unrelated layers.
  const currentRadiusSelection =
    radiusSelection?.owner === session && radiusSelection.ids === patternSelection.ids
      ? radiusSelection
      : undefined;
  useEffect(() => {
    if (radiusSelection && !currentRadiusSelection) setRadiusSelection(undefined);
  }, [radiusSelection, currentRadiusSelection]);
  const stencilRadiusGroups = currentRadiusSelection?.layers.find(
    (layer) => layer.layerId === activeLayerId,
  );
  const radiusResult =
    currentRadiusSelection?.positions === padPositions &&
    currentRadiusSelection.radius === padRadius &&
    currentRadiusSelection.layers.every((entry) =>
      selectableLayers.some(
        (layer) => layer.id === entry.layerId && layer.geometry === entry.geometry,
      ),
    )
      ? currentRadiusSelection
      : undefined;
  const selectedDrawing =
    drawingSelection?.layerId === activeLayerId
      ? activeLayer?.drawings?.find((definition) => definition.id === drawingSelection.id)
      : undefined;
  // Parametric definitions and resolved material are separate selection contexts; switching explicitly clears the other.
  const selectDrawing = (id: string | null) => {
    if (id && activeLayerId) {
      patternSelection.clear();
      setExtraSelection(null);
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
    if (!activeLayerSelectable) return false;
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
    openProperties('drawing');
    setNavigationNotice(
      `Shape ${index + 1}/${ids.length} · ${drawingPicks.find((pick) => pick.definition.id === ids[index])?.definition.primitive.kind} · Tab cycles`,
    );
    return true;
  };
  const selection = {
    ...patternSelection,
    select: (ids: readonly string[], operation: SelectionOperation) => {
      setDrawingSelection(null);
      if (operation === 'replace') setExtraSelection(null);
      return patternSelection.select(ids, operation);
    },
    clear: () => {
      setDrawingSelection(null);
      setExtraSelection(null);
      return patternSelection.clear();
    },
  };
  const selectLayerHits = (hits: readonly LayerSelection[], operation: SelectionOperation) => {
    const layers = new Map(
      operation === 'replace' ? [] : extraLayers.map((layer) => [layer.layerId, layer]),
    );
    let activeHits: readonly SelectionItem[] = [];
    for (const hit of hits) {
      if (!hit.items.length) continue;
      if (hit.layerId === activeLayerId) {
        activeHits = hit.items;
        continue;
      }
      const previousLayer = layers.get(hit.layerId);
      const previous = previousLayer?.items ?? [];
      const chosen = applySelection(
        previous.map((item) => item.id),
        hit.items.map((item) => item.id),
        operation,
      );
      if (chosen.length) {
        const items = new Map([...previous, ...hit.items].map((item) => [item.id, item]));
        layers.set(hit.layerId, {
          ...hit,
          fromLayerMenu: hit.fromLayerMenu || previousLayer?.fromLayerMenu || false,
          items: chosen.flatMap((id) => items.get(id) ?? []),
        });
      } else layers.delete(hit.layerId);
    }
    setDrawingSelection(null);
    const ids = patternSelection.select(
      activeHits.map((item) => item.id),
      operation,
    );
    setExtraSelection(layers.size ? { owner: session, layers: [...layers.values()] } : null);
    return ids;
  };
  const selectMarquee = (bounds: BoundsMm, crossing: boolean, operation: SelectionOperation) => {
    const candidates = selectableLayers.flatMap((layer) =>
      layer.geometry
        ? [{ layerId: layer.id, geometry: layer.geometry, items: selectionItems(layer.geometry) }]
        : [],
    );
    // Item IDs repeat across layers. Query with layer-qualified IDs in one pass so Crossing
    // applies its work budget to the entire gesture before any selection changes.
    const key = (index: number, id: string) => `${index}:${id}`;
    const hits = new Set(
      (crossing ? crossingItems : marqueeItems)(
        candidates.flatMap(({ items }, index) =>
          items.map((item) => ({ ...item, id: key(index, item.id) })),
        ),
        bounds,
      ),
    );
    selectLayerHits(
      candidates.map((entry, index) => ({
        ...entry,
        items: entry.items.filter((item) => hits.has(key(index, item.id))),
      })),
      operation,
    );
  };
  // Build point indexes on demand, keyed by immutable geometry shared by coincident copies.
  const pointIndexes = useRef(new WeakMap<GeometryDocument, SelectionIndex>());
  const pointIndex = (geometry: GeometryDocument) => {
    let index = pointIndexes.current.get(geometry);
    if (!index) {
      index = new SelectionIndex(selectionItems(geometry));
      pointIndexes.current.set(geometry, index);
    }
    return index;
  };
  const selectCentroidPads = () => {
    try {
      if (!activeCentroids?.visible || !selectableLayers.length)
        return 'Show a centroid file and choose artwork in the current Select mode.';
      if (!padPositions.length) return 'Select one or more designators.';
      const layers = selectableLayers.flatMap(({ id, geometry }) =>
        geometry ? [{ layerId: id, geometry }] : [],
      );
      const hits = centroidSelection(
        layers.map(({ geometry }) => pointIndex(geometry)),
        padPositions,
        padRadius,
      );
      const layerHits = layers.map((layer, index) => {
        const hit = hits[index];
        return {
          ...layer,
          items: hit?.items ?? [],
          groups: hit?.groups.map((group) => group.map(({ id }) => id)) ?? [],
          shared: hit?.shared ?? new Set<string>(),
        };
      });
      const groups = padPositions.map((_, index) => hits.flatMap((hit) => hit.groups[index] ?? []));
      const multiPad = groups.filter((group) => group.length > 1);
      const pairs = multiPad.filter((group) => group.length === 2).length;
      const shared = layerHits.reduce((sum, layer) => sum + layer.shared.size, 0);
      const shapes = countCentroidGroupShapes(multiPad, Number(patternSelection.tolerance));
      const ids = selectLayerHits(layerHits, 'replace');
      setRadiusSelection({
        owner: session,
        ids,
        positions: padPositions,
        radius: padRadius,
        layers: layerHits.filter((layer) => layer.items.length),
        message: `${multiPad.length} group${multiPad.length === 1 ? '' : 's'} · ${pairs} pair${pairs === 1 ? '' : 's'} · ${shapes === null ? 'unique shape count unavailable' : `${shapes} unique shape${shapes === 1 ? '' : 's'}`}`,
        warning: shared
          ? `Overlapping radius selections share ${shared} artwork object${shared === 1 ? '' : 's'}. Adjust the radius or designators and select again before applying a paired stencil modification.`
          : '',
      });
      return '';
    } catch (error) {
      return error instanceof Error ? error.message : 'Pad selection failed.';
    }
  };
  const pickSelection = (point: PointMm, operation: SelectionOperation, context = false) => {
    try {
      // Layers paint in board order. Start with the topmost eligible layer and fall through holes.
      for (const layer of [...selectableLayers].reverse()) {
        if (!layer.geometry) continue;
        const item = pointIndex(layer.geometry).hit(point);
        if (!item) continue;
        const alreadySelected =
          layer.id === activeLayerId
            ? selection.ids.includes(item.id)
            : extraLayers.some(
                (entry) =>
                  entry.layerId === layer.id && entry.items.some(({ id }) => id === item.id),
              );
        // Opening Canvas actions over a selected item preserves the rest of its selection.
        if (!context || !alreadySelected)
          selectLayerHits(
            [{ layerId: layer.id, geometry: layer.geometry, items: [item] }],
            operation,
          );
        return;
      }
      if (!context) selectLayerHits([], operation);
    } catch (error) {
      setNavigationNotice(error instanceof Error ? error.message : 'Selection failed.');
    }
  };
  const extraItems = useMemo(() => extraLayers.flatMap((layer) => layer.items), [extraLayers]);
  const activeIds = selection.ids;
  const selectedCount = activeIds.length + extraItems.length;
  const hasObjectSelection = selectedCount > 0;
  useEffect(() => {
    onObjectSelectionChange?.(hasObjectSelection);
  }, [hasObjectSelection, onObjectSelectionChange]);
  const selectedMaterialIds = new Set(activeIds);
  const selectedBounds = unionBounds(
    [...session.items.filter((item) => selectedMaterialIds.has(item.id)), ...extraItems].map(
      (item) => item.bounds,
    ),
  );
  const selectedArtwork = useMemo<readonly ArtworkSelection[]>(
    () => [
      ...(session.layerId && selectableGeometry && activeIds.length
        ? [{ layerId: session.layerId, geometry: selectableGeometry, ids: activeIds }]
        : []),
      ...extraLayers.map(({ layerId, geometry, items }) => ({
        layerId,
        geometry,
        ids: items.map((item) => item.id),
      })),
    ],
    [session.layerId, selectableGeometry, activeIds, extraLayers],
  );
  const pickingAlignment =
    !!alignmentPick &&
    showingMove &&
    alignmentPick.length === selectedArtwork.length &&
    alignmentPick.every((target, index) => {
      const current = selectedArtwork[index];
      return (
        current?.layerId === target.layerId &&
        current.geometry === target.geometry &&
        current.ids.join('|') === target.ids.join('|')
      );
    });
  const selectedInspectPick = inspection
    .find((layer) => layer.layer.id === activeLayerId)
    ?.artwork.find((pick) => pick.item && selectedMaterialIds.has(pick.item.id));
  // Capture immutable owners at command start; later selection changes cannot retarget an edit.
  const [placement, setPlacement] = useState<{
    kind: PointPlacement;
    activeLayerId: string | null;
    targets: readonly ArtworkSelection[];
    base: PointMm | null;
    mirrorEnd?: PointMm;
    source?: readonly GeometryDocument[];
    pending?: boolean;
  } | null>(null);
  const startPlacement = (kind: PointPlacement, targetId = activeLayerId) => {
    if (!editing || editing.disabled) throw new Error('Artwork editing is unavailable.');
    if ((kind === 'moveToNew' || kind === 'copyToNew') && editing.canCreate === false)
      throw new Error('Remove a layer before creating a new layer.');
    let targets = selectedArtwork;
    if (kind === 'paste') {
      const target = board.layers.find((layer) => layer.id === targetId);
      if (
        !(editing.hasClipboard ?? editing.canPaste) ||
        target?.state !== 'ready' ||
        !target.geometry
      )
        throw new Error('Copy artwork and choose a ready layer first.');
      targets = [{ layerId: target.id, geometry: target.geometry, ids: [] }];
    } else {
      const action =
        kind === 'copybase'
          ? editing.onCopyBase
          : kind === 'mirror'
            ? editing.onMirror
            : editing.onPlace;
      if (!action) throw new Error('Artwork editing is unavailable.');
      if (!selectedArtwork.length) throw new Error('Select objects first.');
    }
    setCentroidGesture(null);
    setDrawingInput(null);
    setPathOperation(null);
    setCoordinatePrompt(null);
    setSnapOverride(null);
    setProcedure(null);
    setZoomTool(null);
    setNavigationNotice('');
    setMode('select');
    setAlignmentPick(null);
    setAlignmentCandidates([]);
    if (kind === 'move' || kind === 'moveToNew') openProperties('move');
    else if (dockTab === 'inspect') setDockTab('matching');
    setPlacement({
      kind,
      activeLayerId: targetId,
      targets,
      base: null,
      ...((kind === 'copy' || kind === 'mirror') && {
        source: targets.map(({ geometry, ids }) => artworkSubset(geometry, ids)),
      }),
    });
    // Repeating starts with fresh operands and points. Clipboard capture stays explicit.
    if (kind !== 'copybase') commandLine.current?.remember(placementCommandNames[kind]);
    canvas.current?.focus();
  };
  const placementIsCurrent = (operation: NonNullable<typeof placement>) =>
    !editing?.disabled &&
    operation.activeLayerId === activeLayerId &&
    operation.targets.every(({ layerId, geometry }) =>
      board.layers.some(
        (layer) =>
          layer.id === layerId &&
          layer.geometry === geometry &&
          layer.state === 'ready' &&
          layer.visible &&
          layer.opacity > 0,
      ),
    );
  const finishMirror = (keepOriginals: boolean) => {
    if (placement?.kind !== 'mirror' || !placement.base || !placement.mirrorEnd) return;
    setPlacement(null);
    if (!placementIsCurrent(placement))
      throw new Error('Mirror cancelled: layer or geometry changed.');
    setNavigationNotice('');
    editing?.onMirror?.(placement.targets, [placement.base, placement.mirrorEnd], keepOriginals);
  };
  const mirrorPreview =
    placement?.kind === 'mirror' && placementIsCurrent(placement) ? placement : null;
  const mirrorDisabled = !editing?.onMirror || editing.disabled || !selectedBounds;
  const flipSelection = (direction: 'horizontal' | 'vertical') => {
    if (mirrorDisabled || !selectedBounds) throw new Error('Select objects to flip.');
    const { min, max } = selectedBounds;
    const centre = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 };
    const along = direction === 'horizontal' ? { x: 0, y: 1 } : { x: 1, y: 0 };
    setDrawingInput(null);
    setPathOperation(null);
    setCoordinatePrompt(null);
    setPlacement(null);
    setSnapOverride(null);
    setProcedure(null);
    setZoomTool(null);
    editing?.onMirror?.(
      selectedArtwork,
      [centre, { x: centre.x + along.x, y: centre.y + along.y }],
      false,
    );
  };
  useImperativeHandle(handleRef, () => ({
    fit: (bounds) => setCamera(fitCamera(bounds, viewport)),
    focusCommandLine: () => {
      // Discard an unfinished canvas key chord when handing focus to command entry.
      pendingKey.current = null;
      commandLine.current?.focus();
    },
    paste: (layerId = activeLayerId) => {
      try {
        startPlacement('paste', layerId);
      } catch (error) {
        setNavigationNotice(error instanceof Error ? error.message : String(error));
      }
    },
    selectLayerObjects: (layerId) => {
      const layer = visibleSelectionLayers.find((entry) => entry.id === layerId);
      if (!layer?.geometry) return;
      try {
        const items = selectionItems(layer.geometry);
        if (items.length)
          selectLayerHits(
            [{ layerId, geometry: layer.geometry, items, fromLayerMenu: true }],
            hasObjectSelection ? 'add' : 'replace',
          );
      } catch (error) {
        setNavigationNotice(error instanceof Error ? error.message : 'Selection failed.');
      }
    },
  }));
  const startDrawing = (kind: DrawingKind) => {
    if (!editing?.onDrawings || editing.disabled || !activeLayerId || !selectableGeometry)
      throw new Error('Choose a visible ready layer before drawing.');
    if (!(drawingWidth > 0) || !Number.isFinite(drawingWidth))
      throw new Error('Specify a positive drawing width in mm.');
    setCentroidGesture(null);
    setPathOperation(null);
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
    commandLine.current?.remember(kind.toUpperCase());
    openProperties('drawing');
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
    if (arrayDisabled)
      throw new Error('Select material or an editable shape before applying an array.');
    setCentroidGesture(null);
    setPathOperation(null);
    setDrawingInput(null);
    setPlacement(null);
    setCoordinatePrompt(null);
    setProcedure(null);
    setSnapOverride(null);
    setZoomTool(null);
    setMode('select');
    setArrayKind(kind);
    openProperties('array');
    commandLine.current?.remember(kind === 'polar' ? 'ARRAYPOLAR' : 'ARRAYRECT');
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
    if (!placementIsCurrent(placement)) {
      setPlacement(null);
      throw new Error('Placement cancelled: layer or geometry changed.');
    }
    if (placement.kind === 'mirror') {
      if (placement.mirrorEnd) return;
      if (!placement.base) {
        lastPoint.current = point;
        setPlacement({ ...placement, base: point });
        return;
      }
      if (!mirrorTransform([placement.base, point]))
        throw new Error('Mirror line needs two distinct, finite points.');
      lastPoint.current = point;
      setPlacement({ ...placement, mirrorEnd: point });
      setNavigationNotice('');
      commandLine.current?.focus();
      return;
    }
    lastPoint.current = point;
    if (placement.kind === 'paste') {
      editing.onPasteAt?.(point);
      setPlacement(null);
      return;
    }
    if (placement.kind === 'copybase') {
      editing.onCopyBase?.(placement.targets, point);
      setPlacement(null);
      return;
    }
    if (!placement.base) {
      setPlacement({ ...placement, base: point });
      return;
    }
    const offset = { x: point.x - placement.base.x, y: point.y - placement.base.y };
    if (placement.kind === 'copy' && editing.onPlace) {
      const pending = { ...placement, pending: true };
      setPlacement(pending);
      // Escape, another command or project replacement must never resurrect a pending prompt.
      void editing.onPlace('copy', placement.targets, offset, placement.source).then(
        (geometries) =>
          setPlacement((current) =>
            current === pending
              ? geometries
                ? {
                    ...pending,
                    targets: pending.targets.map((target, index) => ({
                      ...target,
                      geometry: geometries[index] ?? target.geometry,
                    })),
                    pending: false,
                  }
                : null
              : current,
          ),
        (error: unknown) => {
          setPlacement((current) => (current === pending ? null : current));
          setNavigationNotice(error instanceof Error ? error.message : String(error));
        },
      );
    } else {
      void editing.onPlace?.(placement.kind, placement.targets, offset);
      setPlacement(null);
    }
  };
  const startCentroidPlacement = (operation: CentroidOperation) => {
    if (!activeCentroids?.visible || editing?.disabled || !onCentroidChange) return;
    activateTool('select');
    setDockTab('centroids');
    setNavigationNotice('');
    setCentroidHover(null);
    setCentroidGesture({ ...operation, owner: activeCentroids });
  };
  const acceptCentroidPoint = (pick: CentroidPick, point: PointMm) => {
    if (pick.kind !== 'rotate' && !pick.base) {
      // Translation always starts at an exact source centroid. Subsequent picks use normal snaps.
      const base =
        pick.kind === 'move'
          ? hitCentroid(centroidSets, point, centroidHitRadius / camera.pixelsPerMm, {
              onlySet: pick.owner,
              side: centroidSide,
            })?.point.position
          : point;
      if (!base) throw new Error('Pick a centroid from the current file.');
      setCentroidGesture({ ...pick, base });
      lastPoint.current = base;
      setNavigationNotice('');
      return;
    }
    const points = transformCentroids(pick.owner.points, centroidPlacement(pick, point));
    onCentroidChange?.(pick.owner, { ...pick.owner, points });
    setCentroidGesture(null);
    lastPoint.current = point;
    setNavigationNotice(`Centroid file aligned: ${pick.owner.name}`);
  };
  const acceptInputPoint = (point: PointMm) => {
    setSnapOverride(null);
    if (procedure) {
      if (!procedure.first) {
        setProcedure({ ...procedure, first: point });
        return;
      }
      if (procedure.kind === 'm2p')
        point = { x: (procedure.first.x + point.x) / 2, y: (procedure.first.y + point.y) / 2 };
      setProcedure(null);
    }
    if (centroidPick) acceptCentroidPoint(centroidPick, point);
    else if (pathOperation || drawingInput || placement || coordinatePrompt)
      acceptDraftPoint(point);
    else if (activeReplacementPick) {
      lastPoint.current = point;
      activeReplacementPick(point);
    } else if (mode === 'measure') {
      lastPoint.current = point;
      commitPoint(point, false);
    } else
      throw new Error(
        'Start MOVE, COPY, MIRROR, MOVENEW, COPYNEW, COPYBASE, PASTE, UCS or DIST before specifying a point.',
      );
  };
  const drawingDirection =
    drawingInput?.kind === 'line' ||
    drawingInput?.kind === 'polyline' ||
    drawingInput?.kind === 'polygon';
  const snapBase = centroidPick?.base ?? placement?.base;
  // Constrain only points that define a direction from an accepted anchor. Rectangle corners
  // need both dimensions, and intermediate snap picks must retain their own coordinates.
  const directionBase =
    procedure || pathOperation || coordinatePrompt || activeReplacementPick
      ? null
      : drawingInput
        ? drawingDirection
          ? drawingInput.points.at(-1)
          : null
        : placement
          ? placement.pending || placement.mirrorEnd
            ? null
            : snapBase
          : centroidPick
            ? centroidPick.base
            : mode === 'measure' && measurementKind === 'point' && targets.length === 1
              ? targets[0]?.point
              : null;
  const directionFrame = drawingInput?.frame ?? frame;
  const directionIncrement = drawingDirection ? polarIncrement : 0;
  const clipboardBase = editing?.clipboardBase;
  // Relative entries and directional snaps use the temporary reference during the procedure.
  // The owning command's last point advances only when it receives the resolved result.
  const overrideBase = procedure?.first ?? snapBase;
  // The moving file would snap back to its own start. Rotation and mirrors may use its original
  // centroids as pivots or axis references.
  const movingCentroids = centroidPick?.kind === 'move' ? centroidPick.owner : null;
  const centroidNodes = useMemo(
    () =>
      centroidSets.flatMap((set) =>
        set.visible && set !== movingCentroids
          ? set.points.flatMap((point) =>
              matchesCentroidSide(point, centroidSide) ? [point.position] : [],
            )
          : [],
      ),
    [centroidSets, movingCentroids, centroidSide],
  );
  const resolvePointTarget = useCallback(
    (point: PointMm, layers: typeof inspection, shift: boolean): SnapTarget => {
      if (pickingCentroidBase) {
        const hit = hitCentroid(centroidSets, point, centroidHitRadius / camera.pixelsPerMm, {
          onlySet: centroidPick?.owner,
          side: centroidSide,
        });
        return hit
          ? { point: hit.point.position, label: hit.point.designator, pick: null, mode: 'node' }
          : { point, label: 'Pick a centroid', pick: null };
      }
      const target: SnapTarget =
        snapping || snapOverride
          ? snapPoint(layers, point, 8 / camera.pixelsPerMm, {
              index: snapCycle,
              modes: runningSnaps,
              override: snapOverride,
              base: overrideBase ?? lastPoint.current,
              nodes: [
                frame.origin,
                ...pins.flatMap((pin) => pin.targets.map((target) => target.point)),
                ...centroidNodes,
              ],
              insertions: clipboardBase ? [clipboardBase] : [],
            })
          : { point, label: 'Free point', pick: null };
      // Exact object snaps take priority over the temporary Ortho override and polar tracking.
      if (!directionBase || target.mode || (ortho === shift && !directionIncrement)) return target;
      return {
        ...target,
        point: constrainDrawingPoint(
          target.point,
          directionBase,
          directionFrame,
          ortho !== shift,
          directionIncrement,
        ),
      };
    },
    [
      snapping,
      pickingCentroidBase,
      centroidSets,
      centroidPick?.owner,
      centroidSide,
      centroidNodes,
      snapOverride,
      camera.pixelsPerMm,
      snapCycle,
      runningSnaps,
      overrideBase,
      frame.origin,
      pins,
      clipboardBase,
      directionBase,
      directionFrame,
      directionIncrement,
      ortho,
    ],
  );
  const pickSnap = (point: PointMm, shift = shiftHeld): SnapTarget => {
    const target = resolvePointTarget(
      point,
      procedure && mode === 'measure' && !pickingDraftPoint ? measurementLayers : inspection,
      shift,
    );
    const locked =
      drawingInput && !procedure && dynamicLock?.points === drawingInput.points
        ? lockedDrawingPoint(drawingInput, dynamicLock.values, dynamicLock.diameter, target.point)
        : null;
    return locked ? { ...target, point: locked, label: 'Locked dimensions' } : target;
  };
  const pickingDraftPoint = !!(
    centroidPick ||
    drawingInput ||
    placement ||
    coordinatePrompt ||
    activeReplacementPick
  );
  // These tools accept a location. Path/pad hit tests and scalar or Yes/No prompts have their
  // own input contracts and must not acquire one-shot snap state.
  const hasSnapPointPrompt =
    !pathOperation &&
    !pickingAlignment &&
    !zoomTool &&
    !!(
      (drawingInput &&
        (drawingInput.kind !== 'polygon' || drawingInput.sides > 0) &&
        drawingInput.dimensionMode !== 'rectangle') ||
      (placement && !placement.pending && !placement.mirrorEnd) ||
      (centroidPick && !pickingCentroidBase) ||
      coordinatePrompt === 'origin' ||
      activeReplacementPick ||
      (mode === 'measure' && measurementKind === 'point' && !pickingDraftPoint)
    );
  useEffect(() => {
    if (hasSnapPointPrompt) return;
    setSnapOverride(null);
    setProcedure(null);
    setContextMenu((current) => (current?.kind === 'snap' ? null : current));
  }, [hasSnapPointPrompt]);
  const draftSnap = useMemo(
    () => (pickingDraftPoint ? resolvePointTarget(cursor, inspection, shiftHeld) : null),
    [pickingDraftPoint, resolvePointTarget, cursor, inspection, shiftHeld],
  );
  const centroidPreview = useMemo(() => {
    if (!centroidPick?.base || !draftSnap || procedure) return undefined;
    try {
      return {
        set: centroidPick.owner,
        points: transformCentroids(
          centroidPick.owner.points,
          centroidPlacement(centroidPick, draftSnap.point),
        ),
      };
    } catch {
      // Degenerate mirror axes and out-of-range positions may occur while moving the cursor.
      return undefined;
    }
  }, [centroidPick, draftSnap, procedure]);
  const measurementTarget = useMemo(
    () =>
      mode === 'measure'
        ? measurementKind === 'point'
          ? resolvePointTarget(cursor, measurementLayers, shiftHeld)
          : centreHit(measurementLayers, cursor, 8 / camera.pixelsPerMm)
        : null,
    [
      mode,
      measurementKind,
      resolvePointTarget,
      cursor,
      measurementLayers,
      shiftHeld,
      camera.pixelsPerMm,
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
      centroidPick?.base,
      procedure?.first,
      coordinatePrompt,
      targets.length,
    ],
  );
  const chooseSnap = (override: SnapOverride) => {
    setSnapOverride(override);
    setNavigationNotice('');
  };
  const choosePointProcedure = (kind: 'm2p' | 'from') => {
    setProcedure({ kind, first: null });
    // A temporary reference pick suspends the drawing's dynamic dimension fields.
    setDynamicLock(null);
    setSnapOverride(null);
    setNavigationNotice('');
  };
  const cancelPointModifier = () => {
    if (!snapOverride && !procedure) return false;
    if (snapOverride) setSnapOverride(null);
    else setProcedure(null);
    setNavigationNotice('');
    return true;
  };
  const openSnapMenu = (anchor: HTMLElement, atCanvasCentre = false) => {
    const rect = anchor.getBoundingClientRect();
    setContextMenu({
      x: atCanvasCentre ? rect.left + rect.width / 2 : rect.left,
      y: atCanvasCentre ? rect.top + rect.height / 2 : rect.bottom,
      kind: 'snap',
    });
  };
  const overrideActions: readonly MenuAction[] = [
    { label: 'Mid Between 2 Points (M2P)', run: () => choosePointProcedure('m2p') },
    { label: 'From', run: () => choosePointProcedure('from') },
    ...[...snapModes, 'extension', 'parallel', 'apparent-intersection'].map((value) => {
      const mode = value as SnapMode;
      return {
        label: snapLabels[mode],
        run: () => chooseSnap(mode),
      };
    }),
    { label: 'None', run: () => chooseSnap('none') },
  ];
  const procedurePrompt = procedure
    ? procedure.kind === 'm2p'
      ? `M2P: specify ${procedure.first ? 'second' : 'first'} point`
      : procedure.first
        ? 'FROM: enter @offset or pick destination'
        : 'FROM: specify reference point'
    : '';
  const snapPrompt = snapOverride ? `Object Snap Override: ${snapLabels[snapOverride]}` : '';
  const placementDisabled = !editing?.onPlace || editing.disabled || !selectedCount;
  const canTransfer = !placementDisabled && editing?.canCreate !== false;
  const placementActions: readonly CommandLineAction[] = [
    {
      label: 'Move with reference',
      command: 'M',
      disabled: placementDisabled,
      run: () => startPlacement('move'),
    },
    {
      label: 'Move to new layer with reference',
      command: 'MOVENEW',
      disabled: !canTransfer,
      run: () => startPlacement('moveToNew'),
    },
    {
      label: 'Copy with reference',
      command: 'CO',
      disabled: placementDisabled,
      run: () => startPlacement('copy'),
    },
    {
      label: 'Copy to new layer with reference',
      command: 'COPYNEW',
      disabled: !canTransfer,
      run: () => startPlacement('copyToNew'),
    },
    {
      label: 'Copy to clipboard with base point',
      command: 'COPYBASE',
      disabled: !editing?.onCopyBase || editing.disabled || !selectedCount,
      run: () => startPlacement('copybase'),
    },
    {
      label: 'Paste at point',
      command: 'PASTECLIP',
      disabled: !editing?.canPaste || editing.disabled,
      run: () => startPlacement('paste'),
    },
  ];
  const artworkActions: readonly CommandLineAction[] = editing
    ? [
        ...placementActions,
        {
          label: 'Mirror artwork',
          command: 'MI',
          disabled: mirrorDisabled,
          run: () => startPlacement('mirror'),
        },
        {
          label: 'Flip horizontally',
          command: 'FLIPH',
          disabled: mirrorDisabled,
          run: () => flipSelection('horizontal'),
        },
        {
          label: 'Flip vertically',
          command: 'FLIPV',
          disabled: mirrorDisabled,
          run: () => flipSelection('vertical'),
        },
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
  const moveToNewLayerAction: CommandLineAction = {
    label: 'Move to new layer',
    command: 'MN',
    disabled: !canTransfer,
    run: () => {
      void editing?.onPlace?.('moveToNew', selectedArtwork);
    },
  };
  const transferActions: readonly CommandLineAction[] = editing
    ? [
        {
          label: 'Copy to new layer',
          disabled: !canTransfer,
          run: () => {
            void editing.onPlace?.('copyToNew', selectedArtwork);
          },
        },
        moveToNewLayerAction,
      ]
    : [];
  const clearSelectionAction: MenuAction = {
    label: 'Clear selection',
    disabled: !selectedCount && !selectedDrawing && !selection.result,
    run: selection.clear,
  };
  const deselectOnShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      !event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey ||
      event.key.toLowerCase() !== 'd' ||
      clearSelectionAction.disabled
    )
      return;

    event.preventDefault();
    pendingKey.current = null;
    clearSelectionAction.run();
  });
  useEffect(() => {
    // Focus can leave the viewer for a workspace panel, portal, or the page body.
    // Let the browser handle Ctrl+D when there is no selection to clear.
    const document = canvas.current?.ownerDocument;
    if (!document) return;
    const onKeyDown = (event: KeyboardEvent) => deselectOnShortcut(event);
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, []);
  const editActions: readonly CommandLineAction[] = editing
    ? [
        ...(editing.historyActions ?? []),
        ...artworkActions,
        ...transferActions,
        {
          label: 'Move artwork',
          disabled: placementDisabled,
          run: () => {
            activateTool('select');
            openProperties('move');
          },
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
          command: 'PASTEORIG',
          disabled: editing.disabled || !editing.canPaste,
          run: () => editing.onPaste?.(),
        },
      ]
    : [];
  // A gesture cannot cross an active-layer or geometry replacement.
  // biome-ignore lint/correctness/useExhaustiveDependencies: session identity is the invalidation boundary.
  useEffect(() => {
    selectionDrag.current = null;
    setMarquee(null);
  }, [session]);
  const previewBounds = useMemo(() => {
    // Fit includes source guides even if a layer has no material. Board bounds remain physical.
    let minX = board.boundsMm?.min.x ?? Infinity,
      minY = board.boundsMm?.min.y ?? Infinity,
      maxX = board.boundsMm?.max.x ?? -Infinity,
      maxY = board.boundsMm?.max.y ?? -Infinity;
    for (const layer of board.layers) {
      for (const { start, end } of layer.geometry?.previewHairlines ?? []) {
        minX = Math.min(minX, start.x, end.x);
        minY = Math.min(minY, start.y, end.y);
        maxX = Math.max(maxX, start.x, end.x);
        maxY = Math.max(maxY, start.y, end.y);
      }
    }
    return minX === Infinity ? null : { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } };
  }, [board]);
  const centroidExtents = useMemo(
    () =>
      unionBounds(
        centroidSets
          .filter(({ visible }) => visible)
          .map(({ points }) =>
            centroidBounds(points.filter((point) => matchesCentroidSide(point, centroidSide))),
          ),
      ),
    [centroidSets, centroidSide],
  );
  const fittedCentroidExtents = useMemo(
    () => (centroidExtents ? fitCentroidBounds(centroidExtents) : null),
    [centroidExtents],
  );
  const centroidUnitSuggestions = useMemo(() => {
    const gerberBounds = centroidGerberBounds(board.layers);
    const suggestions = new Map<string, CentroidUnit>();
    for (const { id, points } of centroidSets) {
      const source = centroidUnitSources?.get(points);
      if (!source || source.chosenUnit !== null) continue;
      const unit = suggestCentroidUnit(
        centroidBounds(points),
        gerberBounds,
        source.declaredUnit ?? 'mm',
      );
      if (unit) suggestions.set(id, unit);
    }
    return suggestions;
  }, [board.layers, centroidSets, centroidUnitSources]);
  const activeCentroidUnitSource = activeCentroids
    ? centroidUnitSources?.get(activeCentroids.points)
    : undefined;
  // Keep a bad scale from zooming away from the board on import. Explicit fit still uses all points.
  const importCentroidExtents = useMemo(
    () =>
      centroidUnitSuggestions.size
        ? unionBounds(
            centroidSets
              .filter(({ id, visible }) => visible && !centroidUnitSuggestions.has(id))
              .map(({ points }) =>
                centroidBounds(points.filter((point) => matchesCentroidSide(point, centroidSide))),
              ),
          )
        : centroidExtents,
    [centroidUnitSuggestions, centroidSets, centroidSide, centroidExtents],
  );
  // Use the visible bounds for both the first fit on enabling Map mode and later callouts.
  const centroidMapArtworkBounds = useMemo(() => mapArtworkBounds(board.layers), [board.layers]);
  const centroidMapBounds = centroidMapArtworkBounds ?? fittedCentroidExtents;
  const centroidMapObstacles = useMemo(
    () => (centroidMapMode ? mapRouteObstacles(board.layers) : null),
    [board.layers, centroidMapMode],
  );
  const showCentroidMap = centroidMapMode && !centroidPick;
  const ringPreviews = showCentroidMap ? noCentroidPreviews : previewCentroids;
  const ringFlash = !showCentroidMap && locator?.flash;
  // Canvas repaints for cursor movement, but leaders only reroute when their inputs change.
  // Hover and flash only change paint on the selected layout.
  const centroidMapLayout = useMemo(() => {
    if (!showCentroidMap || dockTab !== 'centroids' || !centroidMapBounds) return null;
    return layoutCentroidMap(
      new Map(locatedCentroids.map((point) => [point, 'selected'])),
      centroidMapBounds,
      camera,
      viewport,
      centroidMapObstacles,
      undefined,
      leaderLayout,
    );
  }, [
    showCentroidMap,
    leaderLayout,
    dockTab,
    centroidMapBounds,
    locatedCentroids,
    camera,
    viewport,
    centroidMapObstacles,
  ]);
  const hoveredMapPoints = useMemo(() => new Set(previewCentroids), [previewCentroids]);
  const centroidMapPreview = useMemo(() => {
    if (!centroidMapLayout || !centroidMapBounds || !previewCentroids.length) return null;
    const selected = new Set(locatedCentroids);
    const unselected = previewCentroids.filter((point) => !selected.has(point));
    if (!unselected.length) return null;
    return layoutCentroidMap(
      new Map(unselected.map((point) => [point, 'hover'])),
      centroidMapBounds,
      camera,
      viewport,
      centroidMapObstacles,
      undefined,
      leaderLayout,
      centroidMapLayout.callouts,
    );
  }, [
    centroidMapLayout,
    centroidMapBounds,
    previewCentroids,
    locatedCentroids,
    camera,
    viewport,
    centroidMapObstacles,
    leaderLayout,
  ]);
  const mapFlash = showCentroidMap && locator?.flash;
  useEffect(() => {
    const element = centroidMapCanvas.current;
    const context = element?.getContext('2d');
    if (!element || !context || !centroidMapLayout) return;
    // Repaint the callout overlay independently so designator hover leaves the artwork alone.
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(viewport.width * ratio);
    const height = Math.round(viewport.height * ratio);
    if (element.width !== width) element.width = width;
    if (element.height !== height) element.height = height;
    context.clearRect(0, 0, width, height);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawCentroidMap(context, centroidMapLayout, viewport, hoveredMapPoints, mapFlash);
    if (centroidMapPreview)
      drawCentroidMap(context, { callouts: centroidMapPreview.callouts, omitted: 0 }, viewport);
  }, [centroidMapLayout, centroidMapPreview, hoveredMapPoints, mapFlash, viewport]);
  const fitMap = (points: readonly Centroid[]) => {
    const extent = unionBounds([centroidMapBounds, centroidBounds(points)]);
    if (extent) setCamera(fitCentroidMap(fitCentroidBounds(extent), viewport));
  };
  const bounds = unionBounds([
    previewBounds,
    previewBounds ? centroidExtents : fittedCentroidExtents,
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
    if (!previewBounds) return;
    fitFirstArtwork.current = false;
    const extent = unionBounds([previewBounds, importCentroidExtents]);
    setCamera(
      centroidMapMode && extent ? fitCentroidMap(extent, viewport) : fitCamera(extent, viewport),
    );
  }, [
    board.layers.length,
    previewBounds,
    importCentroidExtents,
    centroidMapMode,
    viewport,
    setCamera,
  ]);
  const seenCentroids = useRef(new Set(initialProjectView ? centroidSets.map(({ id }) => id) : []));
  useEffect(() => {
    if (!viewportMeasured.current || viewport.width <= 48 || viewport.height <= 48) return;
    const previous = seenCentroids.current;
    const added = centroidSets.filter(({ id }) => !previous.has(id));
    seenCentroids.current = new Set(centroidSets.map(({ id }) => id));
    if (!added.length) return;
    const suspect = added.filter(({ id }) => centroidUnitSuggestions.has(id)).at(-1);
    if (suspect) setCentroidFile(suspect.id);
    setDockTab('centroids');
    const extent = unionBounds([
      previewBounds,
      importCentroidExtents ? fitCentroidBounds(importCentroidExtents) : null,
    ]);
    setCamera(
      centroidMapMode && extent ? fitCentroidMap(extent, viewport) : fitCamera(extent, viewport),
    );
  }, [
    centroidSets,
    centroidUnitSuggestions,
    importCentroidExtents,
    previewBounds,
    centroidMapMode,
    viewport,
    setCamera,
    setDockTab,
  ]);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      if (drag.current || zoomWindow.current) return;
      setCentroidHover(null);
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
        } else {
          paintArtwork(context, layer.geometry, layer.colour);
          recordFirstDraw(layer.geometry, layer.sourceName);
        }
      }
    if (showStencilGuides && !showCentroidMap)
      for (const layer of board.layers) {
        if (!layer.visible || !layer.geometry || layer.opacity <= 0) continue;
        context.globalAlpha = layer.opacity;
        context.lineWidth = 1 / camera.pixelsPerMm;
        strokePreviewHairlines(context, layer.geometry, layer.colour);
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
    if (
      showingMove &&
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
    const reviewingMatches =
      dockTab === 'replacement' &&
      replacementMatchReview?.layerId === activeLayerId &&
      replacementMatchReview.owner === selectableGeometry
        ? replacementMatchReview
        : null;
    const previewOwnsSelection =
      replacementOverlay !== null &&
      replacementOverlay.layerId === activeLayerId &&
      replacementOverlay.owner === selectableGeometry;
    if (reviewingMatches) {
      // An inspected set can still outline its source openings over a rendered replacement preview.
      for (const item of session.items) {
        const located = reviewingMatches.focused.has(item.id);
        if (!located && (previewOwnsSelection || !reviewingMatches.included.has(item.id))) continue;
        context.lineWidth = (located ? 5 : 4) / camera.pixelsPerMm;
        strokeGeometry(context, item.geometry, highlightColours.contrast);
        context.lineWidth = (located ? 2.5 : 1.5) / camera.pixelsPerMm;
        strokeGeometry(
          context,
          item.geometry,
          located ? highlightColours.hover : highlightColours.matchOutline,
        );
        if (located) drawSelectionCorners(context, item.bounds, camera.pixelsPerMm);
      }
      if (!previewOwnsSelection) {
        drawGroupConnectors(
          context,
          session.items,
          reviewingMatches.excludedGroups,
          camera.pixelsPerMm,
          'candidate',
        );
        drawGroupConnectors(
          context,
          session.items,
          reviewingMatches.includedGroups,
          camera.pixelsPerMm,
        );
      }
      if (reviewingMatches.focusedGroup)
        drawGroupConnectors(
          context,
          session.items,
          [reviewingMatches.focusedGroup],
          camera.pixelsPerMm,
          'hover',
        );
    }
    const bracketsOnly = previewOwnsSelection || !!reviewingMatches;
    for (const item of bracketsOnly && !selected.size ? [] : session.items) {
      const chosen = selected.has(item.id);
      if (bracketsOnly) {
        // Selection fills would obscure the replacement's removed/inserted colours while its overlay is active.
        // Use the source bounds even if the preview removes the opening. Located matches already have brackets.
        if (chosen && !reviewingMatches?.focused.has(item.id))
          drawSelectionCorners(context, item.bounds, camera.pixelsPerMm);
        continue;
      }
      const isSource = source.has(item.id),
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
    // Extra layers use the same selection outline and corners, preserving each layer's fill mode.
    for (const item of extraItems) {
      context.lineWidth = 5 / camera.pixelsPerMm;
      strokeGeometry(context, item.geometry, highlightColours.contrast);
      context.lineWidth = 1.5 / camera.pixelsPerMm;
      strokeGeometry(context, item.geometry, highlightColours.light);
      drawSelectionCorners(context, item.bounds, camera.pixelsPerMm);
    }
    if (mirrorPreview?.base) {
      const endpoint = mirrorPreview.mirrorEnd ?? draftSnap?.point ?? cursor;
      const transform = mirrorTransform([mirrorPreview.base, endpoint]);
      if (transform) {
        // Transform only the captured outline in the world canvas. Material union happens on commit.
        context.save();
        context.translate(transform.translation.x, transform.translation.y);
        context.rotate(transform.angle);
        context.scale(-1, 1);
        context.lineWidth = 2 / camera.pixelsPerMm;
        context.setLineDash([5 / camera.pixelsPerMm, 3 / camera.pixelsPerMm]);
        for (const geometry of mirrorPreview.source ?? [])
          strokeGeometry(context, geometry, '#ffd166');
        context.restore();
      }
    }
    // Pair membership is an interaction overlay owned by this geometry session.
    // It never enters canonical artwork, replacement operands or exports.
    if (selection.pairReview) {
      const hoveredPair = selection.pairReview.pairs.find((pair) => pair.key === selection.hovered);
      drawGroupConnectors(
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
        drawGroupConnectors(
          context,
          session.items,
          selection.pairReview.pairs
            .filter((pair) => conflicts.has(pair.key))
            .map((pair) => pair.ids),
          camera.pixelsPerMm,
          'conflict',
        );
      }
      drawGroupConnectors(context, session.items, selection.acceptedPairs, camera.pixelsPerMm);
      if (hoveredPair)
        drawGroupConnectors(context, session.items, [hoveredPair.ids], camera.pixelsPerMm, 'hover');
    }
    // Geometry ownership prevents historical highlights surviving an edit or layer switch.
    drawDcodeHighlights(
      context,
      (activeDcode?.picks ?? [])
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
    if (!showCentroidMap) {
      const highlightedCentroids = new Map<Centroid, CentroidEmphasis>();
      if (dockTab === 'centroids' && !centroidPick)
        for (const point of locatedCentroids)
          highlightedCentroids.set(point, ringFlash ? 'flash' : 'selected');
      for (const point of ringPreviews) highlightedCentroids.set(point, 'hover');
      // Alignment still needs visible source points when choosing a translation anchor.
      drawCentroids(context, centroidSets, camera, viewport, {
        showAngles: centroidAngles,
        designatorsOnly,
        side: centroidSide,
        preview: centroidPreview,
        highlights: highlightedCentroids,
      });
      drawLocatedCentroids(context, highlightedCentroids, camera, viewport);
    }
    // Keep the physical radius visible over the locator's filled ring in ordinary and Map modes.
    if (showPadRadius && dockTab === 'centroids' && !centroidPick && validPadRadius(padRadius))
      drawPadRadius(context, padPositions, padRadius, camera, viewport);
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
    if (snapBase) {
      const base = worldToScreen(snapBase, camera, viewport);
      const end = mirrorPreview?.mirrorEnd
        ? worldToScreen(mirrorPreview.mirrorEnd, camera, viewport)
        : position;
      context.strokeStyle = '#ffd166';
      context.beginPath();
      context.moveTo(base.x, base.y);
      context.lineTo(end.x, end.y);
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
    if (
      replacementOverlay?.view === 'result' &&
      replacementOverlay.findingPoints?.length &&
      replacementOverlay.layerId === activeLayerId &&
      replacementOverlay.owner === selectableGeometry
    ) {
      // Keep each witness ring independent so canvas paths cannot connect neighbouring findings.
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.beginPath();
      for (const point of replacementOverlay.findingPoints) {
        const { x, y } = worldToScreen(point, camera, viewport);
        context.moveTo(x + 9, y);
        context.arc(x, y, 9, 0, 2 * Math.PI);
      }
      context.lineWidth = 5;
      context.strokeStyle = '#101820';
      context.stroke();
      context.lineWidth = 2;
      context.strokeStyle = '#ffd166';
      context.stroke();
    }
  }, [
    activeLayer?.viewMode,
    showOrigin,
    frame,
    grid,
    comparison,
    activeDcode,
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
    extraItems,
    marquee,
    zoomTool,
    inspectedPick,
    relatedPicks,
    mode,
    measurementTarget,
    draftSnap,
    snapBase,
    centroidSets,
    centroidAngles,
    showCentroidMap,
    centroidSide,
    designatorsOnly,
    padRadius,
    padPositions,
    showPadRadius,
    centroidPick,
    centroidPreview,
    locatedCentroids,
    ringFlash,
    ringPreviews,
    mirrorPreview,
    replacementOverlay,
    showStencilGuides,
    replacementMatchReview,
    drawingInput,
    dynamicLock,
    selectableGeometry,
    alignmentHighlight,
    showingMove,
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
  const commitPoint = (point: PointMm, applySnapping = true, shift = shiftHeld) => {
    if (mode === 'measure') {
      const target =
        measurementKind === 'point'
          ? applySnapping
            ? resolvePointTarget(point, measurementLayers, shift)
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
    setCentroidGesture(null);
    setDrawingInput(null);
    setPlacement(null);
    setCoordinatePrompt(null);
    setProcedure(null);
    setSnapOverride(null);
    selectionDrag.current = null;
    zoomWindow.current = null;
    setMarquee(null);
    setZoomTool(tool);
    commandLine.current?.remember(tool === 'window' ? 'ZOOM W' : 'ZOOM R');
    canvas.current?.focus();
  };
  const unavailablePanels = unavailableToolTabs({
    library: true,
    // The import panel is useful even when all loaded artwork layers are hidden.
    centroids:
      !!activeCentroids || board.layers.some((layer) => layer.state === 'ready' && layer.geometry),
    material: session.items.length > 0,
    selected: !!selectedInspectPick,
    canStencil: !!(editing?.onStencil || editing?.onReplacement),
    canReplace: !!editing?.onReplacement,
    replacements: !!activeLayer?.artworkReplacements?.length,
    replacementPending: !!activeReplacementPick || !!replacementOverlay || !!librarySource,
    inspected: mode === 'inspect' && !!inspectedPick,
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
  const drawingDisabled = !editing?.onDrawings || editing.disabled || !selectableGeometry;
  const arrayDisabled =
    !!editing?.disabled ||
    !((selectedInspectPick && editing?.onArray) || (selectedDrawing && editing?.onDrawings));
  const changeDrawingWidth = (value: number) => {
    setDrawingWidth(value);
    setDrawingInput((current) => (current ? { ...current, width: value } : null));
  };
  const changeDrawingPolarity = (value: 'dark' | 'clear') => {
    setDrawingPolarity(value);
    setDrawingInput((current) => (current ? { ...current, polarity: value } : null));
  };
  // Map actions live in the application Export menu because the viewer owns located designators.
  const menusWithMapExport =
    centroidMapMode && activeCentroids && onExportCentroidMap
      ? applicationMenus.map((menu) =>
          menu.label !== 'Export'
            ? menu
            : {
                ...menu,
                actions: [
                  ...menu.actions,
                  ...(['svg', 'pdf'] as const).map((format) => ({
                    label: `Export map ${format.toUpperCase()}`,
                    disabled: !!editing?.disabled || !locatedCentroids.length,
                    run: () =>
                      onExportCentroidMap(
                        format,
                        locatedCentroids,
                        activeCentroids.name,
                        centroidSide,
                        leaderLayout,
                      ),
                  })),
                ],
              },
        )
      : applicationMenus;
  const fitAll = () => {
    if (!bounds) return;
    setCamera(centroidMapMode ? fitCentroidMap(bounds, viewport) : fitCamera(bounds, viewport));
    commandLine.current?.remember('ZOOM E');
  };
  const fitSelection = () => {
    if (!selectedBounds) return;
    setCamera(fitCamera(selectedBounds, viewport));
    commandLine.current?.remember('ZOOM O');
  };
  const fitAllAction = { label: 'Fit all', disabled: !bounds, run: fitAll };
  const zoomActions: readonly MenuAction[] = [
    { label: 'Zoom window', run: () => beginZoomTool('window') },
    {
      label: 'Zoom selected',
      disabled: !selectedBounds,
      run: fitSelection,
    },
    { label: 'Zoom previous', disabled: !canPrevious, run: previousView },
    { label: 'Zoom realtime', run: () => beginZoomTool('realtime') },
  ];
  // These interactions can wait for input without a command-line prompt string.
  const repeatBlocked = !!(
    zoomTool ||
    centroidPick ||
    pickingAlignment ||
    activeReplacementPick ||
    (mode === 'measure' && targets.length === 1)
  );
  const idleForStencil =
    !repeatBlocked &&
    !hasSnapPointPrompt &&
    !coordinatePrompt &&
    !drawingInput &&
    !pathOperation &&
    !placement;
  const canUseStencilPreset =
    idleForStencil &&
    !!selectableGeometry &&
    selection.ids.length > 0 &&
    selection.ids.length <= 1000 &&
    !!editing?.onReplacement &&
    !editing.disabled;
  const startStencilPreset = (
    request: NonNullable<Parameters<typeof StencilPanel>[0]['templateRequest']>,
  ) => {
    if (!canUseStencilPreset || !selectableGeometry) return;
    setNavigationNotice('');
    setStencilCandidatePicker(false);
    setPendingStencilOperation(null);
    setStencilTargetRequest(null);
    setStencilTemplateRequest({
      ...request,
      selection: { owner: selectableGeometry, ids: [...selection.ids] },
    });
    setDockTab('stencil');
  };
  const previewStencilPreset = ({ id, revision, template }: SavedStencilPreset) => {
    if (!canUseStencilPreset) return;
    rememberStencilRecipe(id);
    startStencilPreset({
      template,
      name: revision.name,
      pin: { entryId: id, revisionId: revision.id, name: revision.name },
    });
  };
  const findStencilPresetAction: CommandLineAction = {
    label: 'Find stencil preset',
    shortcut: navigationMenuShortcut(navigation, 'Find stencil preset') ?? '',
    disabled: !canUseStencilPreset,
    run: () => setStencilPresetPicker(true),
  };
  const repeatStencilEditAction: CommandLineAction = {
    label: 'Repeat last stencil edit',
    shortcut: navigationMenuShortcut(navigation, 'Repeat last stencil edit') ?? '',
    disabled: !canUseStencilPreset || !lastStencilEdit,
    run: () => {
      if (lastStencilEdit) startStencilPreset(lastStencilEdit);
    },
  };
  const stencilBinding = effectiveBindings(navigation);
  const stencilCanvasHint = [findStencilPresetAction, repeatStencilEditAction]
    .filter(({ shortcut }) => shortcut)
    .map(({ label, shortcut }) => `${shortcut}: ${label}.`)
    .join(' ');
  const favouriteStencilActions = stencilRecipePreferences.favourites
    .flatMap((id) => stencilPresets.find((preset) => preset.id === id) ?? [])
    .slice(0, 5)
    .map((preset): MenuAction => {
      const shortcuts = stencilPresetSlots.flatMap((slot) =>
        stencilRecipePreferences.slots[slot] === preset.id && stencilBinding[slot]
          ? [stencilBinding[slot]]
          : [],
      );
      return {
        id: preset.id,
        label: preset.revision.name,
        shortcut: shortcuts.join(' / '),
        disabled: !canUseStencilPreset,
        run: () => previewStencilPreset(preset),
      };
    });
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
            ? `Choose second point${measurementKind === 'point' ? ` · ${orthoHint}` : ''}`
            : 'No measurement';
  const localCursor = toLocal(cursor, frame);
  const coordinateText = `${frame === worldFrame ? 'WCS' : 'UCS'} X ${localCursor.x.toFixed(3)} · Y ${localCursor.y.toFixed(3)} mm`;
  const renderText = `${camera.pixelsPerMm.toFixed(2)} px/mm · draw ${drawMs.toFixed(2)} ms`;
  const gridSpacingText = grid.enabled
    ? `${gridDisplaySpacing(gridPlan(camera, viewport, grid)?.stepMm ?? grid.spacingMm, grid.units)} ${grid.units}`
    : '—';
  const hoveredCentroid =
    tipsEnabled &&
    !centroidPick &&
    centroidHover === centroidTooltip?.hit &&
    centroidTooltip &&
    centroidSets.includes(centroidTooltip.hit.set) &&
    matchesCentroidSide(centroidTooltip.hit.point, centroidSide)
      ? centroidTooltip.hit
      : null;
  const centroidTooltipPosition =
    hoveredCentroid && worldToScreen(hoveredCentroid.point.position, camera, viewport);
  const selectedLayerCount = selectedLayerIds?.length ?? (activeLayerId ? 1 : 0);
  const matchedGroupCount = selection.matchedGroups.length;
  const pairReview = selection.pairReview;
  // Render the live selection in the app footer without copying viewer state into the page.
  const selectionStatus = (
    <fieldset className={styles.selectionStatus} aria-label="Selection status">
      <label className={styles.selectionScope}>
        <span>Select mode</span>
        <Tooltip
          asChild
          description="Layers eligible for point and drag selection in the Select tool"
        >
          <select
            value={selectionScope}
            onChange={(event) => {
              selectionDrag.current = null;
              setMarquee(null);
              setSelectionScope(event.target.value === 'visible' ? 'visible' : 'selected');
            }}
          >
            <option value="selected">Selected layers</option>
            <option value="visible">All visible layers</option>
          </select>
        </Tooltip>
      </label>
      <Tooltip
        asChild
        description={
          selectedDrawing
            ? '1 editable drawing selected on the active layer.'
            : `${activeIds.length} on active layer. Matching uses the active layer.`
        }
      >
        <output aria-label="Selection count">
          {selectedDrawing
            ? '1 drawing selected'
            : `${selectedCount} object${selectedCount === 1 ? '' : 's'} selected`}
        </output>
      </Tooltip>
      {extraItems.length > 0 && (
        <output aria-label="Active layer selection count">
          {activeIds.length} on active layer
        </output>
      )}
      {selectedLayerCount > 0 && (
        <output aria-label="Layer selection count">
          {selectedLayerCount} {selectedLayerCount === 1 ? 'layer' : 'layers'} selected
        </output>
      )}
      {locatedDesignators.size > 0 && (
        <output aria-label="Designator selection count">
          {locatedDesignators.size} {locatedDesignators.size === 1 ? 'designator' : 'designators'}{' '}
          selected
        </output>
      )}
      {radiusResult && <output aria-label="Pad selection groups">{radiusResult.message}</output>}
      {matchedGroupCount > 0 && (
        <output aria-label="Matched group selection">
          {matchedGroupCount} {matchedGroupCount === 1 ? 'group' : 'groups'} selected · 1 unique
          shape
        </output>
      )}
      {pairReview && (
        <output aria-label="Pair selection status">
          {pairReview.accepted.length} {pairReview.accepted.length === 1 ? 'pair' : 'pairs'}{' '}
          selected · {pairReview.available} available · {pairReview.excluded} excluded
        </output>
      )}
    </fieldset>
  );
  const measurementProperties = (
    <MeasurementPanel
      active={mode === 'measure'}
      onStart={() => activateTool('measure')}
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
      onRemovePin={(id) => setPins((current) => current.filter((pin) => pin.id !== id))}
      onRenamePin={(id, label) =>
        setPins((current) => current.map((pin) => (pin.id === id ? { ...pin, label } : pin)))
      }
      onClearPins={() => setPins([])}
    />
  );
  return (
    <StencilReviewProvider>
      <div
        className={styles.viewer}
        data-external-menus={menuHost !== undefined}
        onCopyCapture={(event) => {
          // Portal controls own their input; library actions must never edit background artwork.
          if (event.target instanceof Element && event.target.closest('dialog')) return;
          // Browser menu Copy must respect selections in read-only surfaces such as the stencil dock.
          if (event.currentTarget.ownerDocument.getSelection()?.isCollapsed === false) return;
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
            else setIncrement(polarIncrement ? 0 : lastPolarIncrement);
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
            editing?.onCopyBase &&
            !editing.disabled &&
            selectedCount
          ) {
            event.preventDefault();
            startPlacement('copybase');
            return;
          }
          // Focus can stay on the canvas after selecting report text. Let the browser dispatch Copy.
          if (
            key === 'c' &&
            event.currentTarget.ownerDocument.getSelection()?.isCollapsed === false
          )
            return;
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
          host={menuHost}
          menus={[
            ...menusWithMapExport,
            {
              label: 'Snaps',
              actions: [
                {
                  label: 'Object Snap Override',
                  disabled: !hasSnapPointPrompt,
                  run: () => {
                    // Menu access avoids browsers reserving Shift-right-click for their own menu.
                    if (canvas.current) openSnapMenu(canvas.current, true);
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
            { label: 'Edit', actions: [...editActions, clearSelectionAction] },
            {
              label: 'Draw',
              actions: [
                ...drawingTools.map((kind) => ({
                  label: kind.charAt(0).toUpperCase() + kind.slice(1),
                  shortcut: kind === 'polyline' ? 'PLINE' : kind.toUpperCase(),
                  disabled: drawingDisabled,
                  run: () => startDrawing(kind),
                })),
                {
                  label: 'Edit drawn shapes',
                  disabled: !activeLayer?.drawings?.length,
                  run: () => {
                    activateTool('select');
                    selectDrawing(selectedDrawing?.id ?? activeLayer?.drawings?.at(-1)?.id ?? null);
                    openProperties('drawing');
                  },
                },
                {
                  label: 'Rectangular array',
                  shortcut: 'ARRAYRECT',
                  disabled: arrayDisabled,
                  run: () => startArray('rectangular'),
                },
                {
                  label: 'Polar array',
                  shortcut: 'ARRAYPOLAR',
                  disabled: arrayDisabled,
                  run: () => startArray('polar'),
                },
              ],
            },
            {
              label: 'View',
              actions: [
                ...(menuHost !== undefined
                  ? [
                      {
                        label: 'Focus command line',
                        shortcut: commandFocusShortcut,
                        run: () => commandLine.current?.focus(),
                      },
                    ]
                  : []),
                ...gridActions,
                stencilGuideAction,
                ...originActions,
                fitAllAction,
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
                {
                  label: 'Stencil checks…',
                  disabled: !activeLayer?.geometry,
                  run: () => {
                    activateTool('select');
                    openProperties('stencilChecks');
                  },
                },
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
                {
                  label: 'Measurement properties',
                  run: () => {
                    if (mode !== 'measure') activateTool('select');
                    openProperties('measure');
                  },
                },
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
          disabled={drawingDisabled}
          arrayDisabled={arrayDisabled}
          active={drawingInput?.kind}
          start={(kind) => {
            try {
              startDrawing(kind);
            } catch (error) {
              setNavigationNotice(error instanceof Error ? error.message : String(error));
            }
          }}
          width={drawingWidth}
          onWidth={changeDrawingWidth}
          polarity={drawingPolarity}
          onPolarity={changeDrawingPolarity}
          ortho={ortho}
          onOrtho={setOrtho}
          increment={polarIncrement}
          onIncrement={setIncrement}
          onRectArray={() => startArray('rectangular')}
          onPolarArray={() => startArray('polar')}
        />
        {stencilPresetPicker && (
          <StencilPresetPicker
            library={stencilCatalogue.library}
            error={stencilCatalogue.error}
            {...stencilRecipePreferences}
            navigation={navigation}
            onUse={(preset) => {
              setStencilPresetPicker(false);
              previewStencilPreset(preset);
            }}
            onClose={() => setStencilPresetPicker(false)}
          />
        )}
        {gerberAnchorTarget && (
          <GerberAnchorDialog
            initial={gerberAnchorTarget.initial}
            centroid={gerberAnchorTarget.centroid}
            onSave={(point) => editing?.onGerberAnchor?.(gerberAnchorTarget.target, point) ?? false}
            onClose={() => setGerberAnchorTarget(null)}
            restoreFocus={() => canvas.current?.focus()}
          />
        )}
        {contextMenu && (
          <ContextMenu
            shortcutFor={(label) =>
              contextMenu.kind === 'stencil-presets'
                ? undefined
                : navigationMenuShortcut(navigation, label)
            }
            position={contextMenu}
            onClose={closeContextMenu}
            label={
              contextMenu.kind === 'snap'
                ? 'Object Snap Override'
                : contextMenu.kind === 'stencil-presets'
                  ? 'Stencil presets'
                  : 'Canvas actions'
            }
            actions={
              contextMenu.kind === 'snap'
                ? overrideActions
                : contextMenu.kind === 'stencil-presets'
                  ? [
                      ...favouriteStencilActions,
                      { ...findStencilPresetAction, label: 'More presets…' },
                      {
                        label: 'Back to canvas actions',
                        run: () => setContextMenu({ ...contextMenu, kind: 'canvas' }),
                      },
                    ]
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
                      {
                        label: 'Stencil presets',
                        submenu: true,
                        disabled: !canUseStencilPreset,
                        run: () => setContextMenu({ ...contextMenu, kind: 'stencil-presets' }),
                      },
                      repeatStencilEditAction,
                      {
                        label: 'Set Gerber reference point…',
                        disabled:
                          !editing?.onGerberAnchor ||
                          editing.disabled ||
                          selectedArtwork.length !== 1 ||
                          selectedArtwork[0]?.ids.length !== 1,
                        run: () => {
                          const target = selectedArtwork[0];
                          if (!target) return;
                          const pad = selectionItems(target.geometry).find(
                            (item) => item.id === target.ids[0],
                          );
                          if (!pad) return;
                          const [outline, ...holes] = pad.geometry.contours;
                          if (!outline) return;
                          const anchor = gerberAnchors(target.geometry).find(
                            ({ contour }) => `item-${contour}` === pad.id,
                          );
                          const centroid = gerberPadCentre(outline, holes);
                          setGerberAnchorTarget({
                            target,
                            initial: anchor?.point ?? centroid,
                            centroid,
                          });
                        },
                      },
                      ...editActions,
                      ...(activeCentroids?.visible && onCentroidChange
                        ? [
                            {
                              label: 'Move pick and place file by centroid',
                              disabled: editing?.disabled ?? false,
                              run: () => startCentroidPlacement({ kind: 'move' }),
                            },
                          ]
                        : []),
                      clearSelectionAction,
                      fitAllAction,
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
                      {
                        label: 'Crosshair',
                        checked: crosshair,
                        run: () => setCrosshair(!crosshair),
                      },
                    ]
            }
          />
        )}
        <div
          className={styles.workspace}
          style={{
            gridTemplateColumns: `minmax(0, 1fr) 6px ${dockTab === 'stencil' ? Math.max(rightWidth, 340) : rightWidth}px`,
          }}
          data-selecting={mode === 'select'}
        >
          {selectedDrawing &&
            !centroidPick &&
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
            data-tooltip-avoid
            tabIndex={0}
            aria-label={`Gerber canvas: ${profile.label} controls. ${profile.note} Right click opens Point options during point picking and Canvas actions otherwise. Shift+F10 opens Canvas actions. Arrows navigate. Plus and minus zoom. Ctrl+D clears selection. ${canvasTransferHint} ${canvasRepeatHint} ${stencilCanvasHint} Escape cancels.`}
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
            data-selected-count={selectedCount}
            data-match-count={selection.result?.matches.length ?? 0}
            onContextMenu={(event) => {
              event.preventDefault();
              if (suppressContext.current) {
                suppressContext.current = false;
                if (!(event.shiftKey || event.altKey)) return;
              }
              if (selectionDrag.current) return;
              const position = { x: event.clientX, y: event.clientY };
              if (drag.current) {
                // Right-drag profiles may receive contextmenu before pointerup. Defer
                // the menu until release distinguishes a click from a pan.
                if (hasSnapPointPrompt && drag.current.button === 2 && !drag.current.moved)
                  drag.current.pointMenu = position;
                return;
              }
              // Firefox bypasses contextmenu for Shift+right-click. A plain right-click
              // reaches this cancellable path without activating the Shift Ortho override.
              if (hasSnapPointPrompt) {
                setContextMenu({ ...position, kind: 'snap' });
                return;
              }
              if (event.shiftKey || event.altKey) return;
              if (
                !centroidPick &&
                !drawingInput &&
                !placement &&
                !coordinatePrompt &&
                mode === 'select'
              ) {
                pickSelection(screenToWorld(screen(event), camera, viewport), 'replace', true);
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
              setContextMenu({ ...position, kind: 'canvas' });
            }}
            onPointerDown={(event) => {
              if (drag.current || zoomWindow.current) return;
              // Some browsers send contextmenu at press time, before a drag can suppress it.
              if (event.button === 2) suppressContext.current = false;
              const gesture = pointerNavigation(navigation.profile, event);
              if (event.button !== 0 && !gesture) return;
              event.currentTarget.focus();
              event.currentTarget.setPointerCapture(event.pointerId);
              endGesture();
              setNavigationNotice('');
              setCentroidHover(null);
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
                  !centroidPick &&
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
                !centroidPick &&
                !procedure &&
                mode === 'select' &&
                selectableLayers.length > 0
              )
                selectionDrag.current = {
                  start: screen(event),
                  world: screenToWorld(screen(event), camera, viewport),
                  operation: selectionOperation(event, navigation.profile),
                };
            }}
            onPointerMove={(event) => {
              if (event.shiftKey !== shiftHeld) setShiftHeld(event.shiftKey);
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
              if (centroidSets.length && !centroidPick && !event.buttons) {
                const hit = hitCentroid(
                  centroidSets,
                  nextCursor,
                  centroidHitRadius / camera.pixelsPerMm,
                  { side: centroidSide },
                );
                // Track the pointer within the hit radius without restarting the dwell.
                if (hit) centroidPointer.current = p;
                setCentroidHover((current) =>
                  current?.point === hit?.point && current?.set === hit?.set ? current : hit,
                );
              }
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
                    fitAll();
                    lastMiddle.current = null;
                  } else lastMiddle.current = { point: p, time: now };
                } else lastMiddle.current = null;
                const pointMenu =
                  hasSnapPointPrompt && !drag.current.moved ? drag.current.pointMenu : null;
                drag.current = null;
                endGesture();
                if (event.currentTarget.hasPointerCapture(event.pointerId))
                  event.currentTarget.releasePointerCapture(event.pointerId);
                if (pointMenu) setContextMenu({ ...pointMenu, kind: 'snap' });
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
                centroidPick ||
                procedure ||
                activeReplacementPick
              ) {
                if (event.shiftKey !== shiftHeld) setShiftHeld(event.shiftKey);
                const target = pickSnap(
                  screenToWorld(screen(event), camera, viewport),
                  event.shiftKey,
                );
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
                    if (Math.hypot(position.x - gesture.start.x, position.y - gesture.start.y) >= 4)
                      selectMarquee(
                        selectionRectangle(gesture.world, world),
                        position.x < gesture.start.x,
                        gesture.operation,
                      );
                    else pickSelection(world, gesture.operation);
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
                commitPoint(screenToWorld(screen(event), camera, viewport), true, event.shiftKey);
              drag.current = null;
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                event.currentTarget.releasePointerCapture(event.pointerId);
            }}
            onPointerLeave={() => setCentroidHover(null)}
            onPointerCancel={() => {
              setCentroidHover(null);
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
              if (event.nativeEvent.isComposing) return;
              const space =
                event.key === ' ' &&
                !event.ctrlKey &&
                !event.metaKey &&
                !event.altKey &&
                !event.shiftKey;
              if (space && event.repeat) {
                // Holding Space must not answer the next prompt opened by the first press.
                event.preventDefault();
                return;
              }
              if (
                drawingInput?.points.length &&
                !procedure &&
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
                !hasSnapPointPrompt &&
                !centroidPick &&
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
                if (event.ctrlKey && event.key === 'F10') {
                  if (hasSnapPointPrompt) openSnapMenu(event.currentTarget, true);
                  return;
                }
                // Ordinary keyboard context access still resets the last pointer menu mode.
                const rect = event.currentTarget.getBoundingClientRect();
                setContextMenu({
                  x: rect.left + rect.width / 2,
                  y: rect.top + rect.height / 2,
                  kind: 'canvas',
                });
                return;
              }
              // AutoCAD's Z Enter hands the option prompt to the command input; direct Z W/Z P
              // sequences remain available as faster canvas shortcuts using the same menu actions.
              if (
                navigation.profile === 'autocad' &&
                (event.key === 'Enter' || space) &&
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
                canTransfer &&
                  !repeatBlocked &&
                  !hasSnapPointPrompt &&
                  !coordinatePrompt &&
                  !drawingInput &&
                  !pathOperation &&
                  !placement &&
                  !drag.current &&
                  !selectionDrag.current,
                idleForStencil && !drag.current && !selectionDrag.current,
              );
              pendingKey.current = resolved.pending;
              if (resolved.handled) {
                event.preventDefault();
                if (resolved.action === 'moveToNew') {
                  if (!event.repeat) moveToNewLayerAction.run();
                } else if (resolved.action === 'findStencilPreset') {
                  if (!event.repeat && !findStencilPresetAction.disabled)
                    findStencilPresetAction.run();
                } else if (resolved.action === 'repeatStencilEdit') {
                  if (!event.repeat && !repeatStencilEditAction.disabled)
                    repeatStencilEditAction.run();
                } else if (
                  resolved.action &&
                  stencilPresetSlots.some((slot) => slot === resolved.action)
                ) {
                  if (!event.repeat && canUseStencilPreset) {
                    const slot = stencilPresetSlots.find((slot) => slot === resolved.action);
                    const preset = stencilPresets.find(
                      (entry) => slot && entry.id === stencilRecipePreferences.slots[slot],
                    );
                    if (preset) previewStencilPreset(preset);
                    else
                      setNavigationNotice(
                        'Assign a recipe to this shortcut in Find stencil preset.',
                      );
                  }
                } else if (resolved.action === 'fit') fitAll();
                else if (resolved.action === 'grid') setGrid({ ...grid, enabled: !grid.enabled });
                else if (resolved.action === 'snap') setSnapping(!snapping);
                else if (resolved.action === 'previous') previousView();
                else if (resolved.action === 'window') beginZoomTool('window');
                else if (resolved.action === 'selected') fitSelection();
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
              if (
                placement?.kind === 'mirror' &&
                placement.mirrorEnd &&
                (event.key === 'Enter' || space)
              ) {
                event.preventDefault();
                try {
                  finishMirror(true);
                } catch (error) {
                  setNavigationNotice(error instanceof Error ? error.message : String(error));
                }
                return;
              }
              if (
                space &&
                !drag.current &&
                !selectionDrag.current &&
                commandLine.current?.repeat()
              ) {
                event.preventDefault();
                return;
              }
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
                  if (cancelPointModifier()) return;
                  setCentroidHover(null);
                  if (centroidPick) {
                    setCentroidGesture(null);
                    setNavigationNotice('Centroid alignment cancelled.');
                    return;
                  }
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
                  if (placement?.kind === 'mirror') {
                    setNavigationNotice('Mirror cancelled.');
                    return;
                  }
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
                  else if (mode === 'select' || selectedCount || selection.result)
                    selection.clear();
                  else if (mode === 'inspect') clearInspection();
                  else clearMeasurement();
                } else if (
                  drawingInput?.kind === 'polyline' &&
                  drawingInput.points.length >= 2 &&
                  !procedure &&
                  !snapOverride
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
                  centroidPick ||
                  coordinatePrompt ||
                  procedure ||
                  activeReplacementPick
                ) {
                  const target = pickSnap(cursor, event.shiftKey);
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
                  pickSelection(cursor, selectionOperation(event, navigation.profile));
                } else commitPoint(cursor, true, event.shiftKey);
              }
            }}
          />
          {centroidMapLayout && (
            <div className={styles.centroidMap} aria-hidden="true">
              <canvas ref={centroidMapCanvas} />
            </div>
          )}
          {hoveredCentroid &&
            centroidTooltipPosition &&
            centroidTooltipPosition.x >= 0 &&
            centroidTooltipPosition.x <= viewport.width &&
            centroidTooltipPosition.y >= 0 &&
            centroidTooltipPosition.y <= viewport.height && (
              <CentroidTooltip
                hit={hoveredCentroid}
                x={centroidTooltipPosition.x}
                y={centroidTooltipPosition.y}
                pointer={centroidTooltip?.pointer ?? undefined}
                width={viewport.width}
                height={viewport.height}
              />
            )}
          <StencilReviewHost />
          <PaneBoundary
            label="Resize right pane"
            edge="right"
            size={rightWidth}
            onSize={setRightWidth}
          />
          <PanelGroup
            label="Tool panels"
            active={dockTab}
            unavailable={unavailablePanels}
            expandRequest={dockTab === 'properties' ? propertiesRequest : stencilTemplateRequest}
            onActive={(tab) => {
              if (tab === 'library' && dockTab !== 'library') libraryReturnTab.current = dockTab;
              setPathOperation(null);
              setCentroidGesture(null);
              setDrawingInput(null);
              setPlacement(null);
              setCoordinatePrompt(null);
              setProcedure(null);
              setSnapOverride(null);
              setAlignmentPick(null);
              setAlignmentCandidates([]);
              setDockTab(tab);
              if (tab === 'inspect' && selectedInspectPick) pickInspection(selectedInspectPick);
              setMode(tab === 'inspect' ? 'inspect' : 'select');
            }}
            tabs={[
              {
                id: 'stencil',
                label: 'Stencil',
                glyph: <ToolGlyph tool="stencil" />,
                description: 'Resize, reshape or split stencil openings.',
                content: (
                  <StencilPanel
                    active={dockTab === 'stencil'}
                    targetRequest={stencilTargetRequest}
                    radiusGroups={stencilRadiusGroups}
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
                    onTemplateHandled={() => setStencilTemplateRequest(null)}
                    onAppliedTemplate={setLastStencilEdit}
                    layers={board.layers}
                    onFit={(geometry, findings) => {
                      if (!findings?.length) {
                        setCamera(fitCamera(geometry.boundsMm, viewport));
                        return;
                      }
                      // Resolve IDs against the report result, since the live layer may reuse them.
                      const ids = new Set(findings.flatMap((finding) => finding.ids));
                      const related = selectionItems(geometry)
                        .filter((item) => ids.has(item.id))
                        .map((item) => item.bounds);
                      const bounds = unionBounds([
                        ...(related.length ? related : [geometry.boundsMm]),
                        ...findings.map(({ point }) => ({ min: point, max: point })),
                      ]);
                      setCamera(fitCamera(bounds, viewport));
                    }}
                    layer={activeLayer}
                    selection={selection}
                    ids={selection.ids}
                    editing={editing}
                    onOverlay={setReplacementOverlay}
                  />
                ),
              },
              {
                id: 'comparison',
                label: 'Compare',
                glyph: <ToolGlyph tool="comparison" />,
                description: 'Compare artwork across two layers.',
                content: <ComparisonPanel board={board} onOverlay={setComparison} />,
              },
              {
                id: 'dcodes',
                label: 'D-codes',
                glyph: <ToolGlyph tool="dcodes" />,
                description: 'View Gerber aperture definitions and highlight where they are used.',
                content: (
                  <DCodesPanel
                    key={activeLayerId}
                    layer={activeLayer}
                    sources={
                      inspection.find((entry) => entry.layer.id === activeLayerId)?.sources ?? []
                    }
                    selectedOffset={activeDcode?.offset ?? null}
                    onHighlight={(picks, offset) => {
                      if (!activeLayer) return;
                      setDcodeSelections((saved) => {
                        const next = new Map(saved);
                        if (offset === null) next.delete(activeLayer.id);
                        else
                          next.set(activeLayer.id, { owner: activeLayer.geometry, offset, picks });
                        return next;
                      });
                    }}
                    ratio={preferences?.dcodeSplit}
                    onRatio={(ratio) => onPreferences?.({ dcodeSplit: ratio })}
                  />
                ),
              },
              {
                id: 'matching',
                label: 'Matching',
                glyph: <ToolGlyph tool="matching" />,
                description: 'Select artwork and find matching shapes or patterns.',
                content: (
                  <PatternPanel
                    key={activeLayerId}
                    items={session.items}
                    componentCount={pairComponents.size}
                    name={selectableGeometry ? (activeLayer?.displayName ?? null) : null}
                    error={session.error}
                    selection={selection}
                    clearSelectionAction={clearSelectionAction}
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
                glyph: <ToolGlyph tool="library" />,
                description: 'Browse and manage reusable apertures and stencil recipes.',
                content: (
                  <LibraryPanel
                    active={dockTab === 'library'}
                    onOpen={() => setDockTab('library')}
                    onReturn={() => setDockTab(libraryReturnTab.current)}
                    layer={activeLayer ?? null}
                    ids={selection.ids}
                    matchingTolerance={patternSelection.tolerance}
                    onStencil={(revision, entryId) => {
                      if (revision.stencil && canUseStencilPreset) {
                        previewStencilPreset({ id: entryId, revision, template: revision.stencil });
                      } else if (revision.stencil) {
                        setStencilTemplateRequest({
                          template: revision.stencil,
                          pin: { entryId, revisionId: revision.id, name: revision.name },
                        });
                        setDockTab('stencil');
                      }
                    }}
                    onUse={(revision) => {
                      setLibrarySearch(null);
                      setLibraryRule(null);
                      setLibrarySource(revision);
                      setDockTab('replacement');
                    }}
                    onRule={(rule, revision) => {
                      setLibrarySearch(
                        !rule.dcode && selectableGeometry
                          ? { owner: selectableGeometry, rule, replacement: revision }
                          : null,
                      );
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
                glyph: <ToolGlyph tool="replacement" />,
                description: 'Replace selected artwork with geometry from a file or the library.',
                content:
                  editing?.onReplacement && activeLayer && selectableGeometry ? (
                    <ReplacementPanel
                      key={activeLayer.id}
                      layer={activeLayer}
                      selection={selection}
                      librarySource={librarySource}
                      libraryRule={libraryRule}
                      librarySearch={librarySearch}
                      onLibrarySearchHandled={clearLibrarySearch}
                      editing={editing}
                      onOverlay={setReplacementOverlay}
                      onPick={setBoardPick}
                      onMatchReview={setReplacementMatchReview}
                      onLocate={(bounds) => setCamera(fitCamera(bounds, viewport))}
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
                glyph: <ToolGlyph tool="inspect" />,
                description: 'Inspect artwork dimensions and source details.',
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
                id: 'properties',
                label: 'Properties',
                glyph: <ToolGlyph tool="properties" />,
                description: 'Review the controls and results for the current tool.',
                content: (
                  <div className={styles.propertyViews}>
                    {/* Keep tool forms mounted so switching views preserves their drafts and reports. */}
                    {!propertiesTool && (
                      <p className={styles.emptyPanel}>Start a tool to see its properties.</p>
                    )}
                    {propertiesTool && <h2>{propertyTitles[propertiesTool]}</h2>}
                    <div className={styles.propertyView} hidden={propertiesTool !== 'array'}>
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
                    </div>
                    {propertiesTool === 'drawing' && drawingInput && (
                      <fieldset className={styles.drawingProperties} aria-label="Current drawing">
                        <label>
                          Width (mm)
                          <input
                            type="number"
                            min="0.000001"
                            max="1000000"
                            step="0.1"
                            value={drawingWidth}
                            onChange={(event) => changeDrawingWidth(Number(event.target.value))}
                          />
                        </label>
                        <label>
                          Operation
                          <select
                            value={drawingPolarity}
                            onChange={(event) =>
                              changeDrawingPolarity(
                                event.target.value === 'clear' ? 'clear' : 'dark',
                              )
                            }
                          >
                            <option value="dark">Add material</option>
                            <option value="clear">Cut hole</option>
                          </select>
                        </label>
                      </fieldset>
                    )}
                    <div
                      className={styles.propertyView}
                      hidden={propertiesTool !== 'drawing' || !!drawingInput}
                    >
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
                    </div>
                    <div className={styles.propertyView} hidden={propertiesTool !== 'move'}>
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
                          if (!selectedArtwork.length) return;
                          setPlacement(null);
                          setAlignmentPick(selectedArtwork);
                          setAlignmentCandidates([]);
                          setMode('select');
                          setZoomTool(null);
                          canvas.current?.focus();
                        }}
                        board={board}
                        selectedBounds={selectedBounds}
                        disabled={placementDisabled}
                        onMove={(offset) => {
                          setPlacement(null);
                          void editing?.onPlace?.('move', selectedArtwork, offset);
                        }}
                      />
                    </div>
                    <div className={styles.propertyView} hidden={propertiesTool !== 'measure'}>
                      {measurementProperties}
                    </div>
                    <div
                      className={styles.propertyView}
                      hidden={propertiesTool !== 'stencilChecks'}
                    >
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
                    </div>
                  </div>
                ),
              },
              {
                id: 'centroids',
                label: 'Pick and place',
                glyph: <ToolGlyph tool="centroids" />,
                description: 'Import or align centroid files and select overlapping pads.',
                content: activeCentroids ? (
                  <CentroidPanel
                    key={activeCentroids.id}
                    sets={centroidSets}
                    active={activeCentroids}
                    disabled={!!editing?.disabled || !onCentroidChange}
                    showAngles={centroidAngles}
                    onAngles={setCentroidAngles}
                    designatorsOnly={designatorsOnly}
                    onDesignatorsOnly={setDesignatorsOnly}
                    mapMode={centroidMapMode}
                    leaderLayout={leaderLayout}
                    onLeaderLayout={setLeaderLayout}
                    onMapMode={(enabled) => {
                      setCentroidMapMode(enabled);
                      if (enabled) fitMap(locatedCentroids);
                    }}
                    side={centroidSide}
                    onSide={(side) => {
                      setCentroidSide(side);
                      setLocator(null);
                    }}
                    clearSelectionAction={clearSelectionAction}
                    padSelection={{
                      radius: padRadiusInput,
                      showRadius: showPadRadius,
                      canSelect: !editing?.disabled && !centroidPick && selectableLayers.length > 0,
                      onRadiusChange: (value) =>
                        setEditedPadRadius({ fileId: activeCentroids.id, value }),
                      onShowRadiusChange: setShowPadRadius,
                      onSelect: selectCentroidPads,
                      warning: radiusResult?.warning,
                    }}
                    onActive={(id) => {
                      setCentroidFile(id);
                      setLocator(null);
                      setEditedPadRadius(undefined);
                    }}
                    onVisible={(visible) =>
                      onCentroidChange?.(activeCentroids, { ...activeCentroids, visible })
                    }
                    onRemove={() => onCentroidChange?.(activeCentroids, null)}
                    unit={
                      activeCentroidUnitSource
                        ? (activeCentroidUnitSource.chosenUnit ??
                          activeCentroidUnitSource.declaredUnit ??
                          'mm')
                        : undefined
                    }
                    suggestedUnit={centroidUnitSuggestions.get(activeCentroids.id)}
                    onUnit={(unit) => {
                      if (!activeCentroidUnitSource || unit === activeCentroidUnitSource.chosenUnit)
                        return;
                      const points = convertCentroidUnits(
                        activeCentroidUnitSource.points,
                        unit,
                        activeCentroidUnitSource.declaredUnit ?? 'mm',
                      );
                      if (!points) return 'Converted coordinates exceed the supported range.';
                      onCentroidChange?.(
                        activeCentroids,
                        { ...activeCentroids, points },
                        { ...activeCentroidUnitSource, chosenUnit: unit },
                      );
                      if (activeCentroids.visible && points !== activeCentroids.points) {
                        const bounds = centroidBounds(
                          points.filter((point) => matchesCentroidSide(point, centroidSide)),
                        );
                        const extent = unionBounds([
                          previewBounds,
                          bounds && fitCentroidBounds(bounds),
                        ]);
                        setCamera(
                          centroidMapMode && extent
                            ? fitCentroidMap(extent, viewport)
                            : fitCamera(extent, viewport),
                        );
                      }
                    }}
                    onFit={() => {
                      if (centroidMapMode) {
                        fitMap(locatedCentroids);
                        return;
                      }
                      const extent = centroidBounds(
                        activeCentroids.points.filter((point) =>
                          matchesCentroidSide(point, centroidSide),
                        ),
                      );
                      if (extent) setCamera(fitCamera(fitCentroidBounds(extent), viewport));
                    }}
                    onStart={startCentroidPlacement}
                    onFlip={(axis, centre) => {
                      try {
                        const points = transformCentroids(activeCentroids.points, {
                          origin: centre,
                          destination: centre,
                          flipped: true,
                          angle: axis === 'x' ? 0 : Math.PI,
                        });
                        onCentroidChange?.(activeCentroids, { ...activeCentroids, points });
                      } catch (error) {
                        setNavigationNotice(String(error));
                      }
                    }}
                    locatedDesignators={locatedDesignators}
                    onPreviewDesignator={(key) =>
                      setDesignatorHover(
                        key === null ? null : { owner: activeCentroids, side: centroidSide, key },
                      )
                    }
                    onLocateDesignators={(keys, fit) => {
                      if (!activeCentroids.visible) return;
                      const reducedMotion = window.matchMedia?.(
                        '(prefers-reduced-motion: reduce)',
                      ).matches;
                      setLocator(
                        keys.size
                          ? {
                              fileId: activeCentroids.id,
                              side: centroidSide,
                              keys,
                              flash: !reducedMotion,
                            }
                          : null,
                      );
                      if (fit) {
                        const points = locateDesignators(activeCentroids, keys, centroidSide);
                        if (centroidMapMode && points.length) {
                          fitMap(points);
                          return;
                        }
                        const extent = centroidBounds(points);
                        if (extent) {
                          const fitted = fitCamera(extent, viewport);
                          // Even a point or tight group needs at least 20 mm of board on the shorter
                          // viewport axis. Wider selections still use half the tight-fit scale.
                          const contextScale = Math.min(viewport.width, viewport.height) / 20;
                          setCamera({
                            ...fitted,
                            pixelsPerMm: Math.max(
                              1e-6,
                              Math.min(fitted.pixelsPerMm / 2, contextScale),
                            ),
                          });
                        }
                      }
                    }}
                  />
                ) : (
                  <CentroidImportPanel onImport={onImportCentroids} />
                ),
              },
            ]}
          />
        </div>
        <CommandLine
          workspaceShortcut={menuHost !== undefined}
          handleRef={commandLine}
          repeatBlocked={repeatBlocked}
          describeUndoHistory={editing?.describeUndoHistory}
          {...(mirrorPreview?.mirrorEnd && { promptOptions: mirrorOptions })}
          {...(hasSnapPointPrompt && { onPointOptions: openSnapMenu })}
          prompt={
            pathOperation
              ? `${pathOperation.kind.toUpperCase()}: pick path portion/endpoint or enter coordinates`
              : drawingInput && !procedure && !snapOverride
                ? `${drawingPrompt(drawingInput)}${directionBase ? ` · ${orthoHint}` : ''}`
                : procedure
                  ? `${procedurePrompt}${snapPrompt ? ` · ${snapPrompt}` : ''}`
                  : snapPrompt
                    ? `${snapPrompt} — pick point`
                    : centroidPick
                      ? centroidPick.kind === 'move'
                        ? centroidPick.base
                          ? `Pick and place Move: pick destination or enter #x,y or @dx,dy · ${orthoHint}`
                          : 'Pick and place Move: pick a centroid from the current file'
                        : centroidPick.kind === 'mirror'
                          ? `Pick and place Mirror: pick ${centroidPick.base ? 'second' : 'first'} point of mirror line or enter coordinates`
                          : 'Pick and place Rotate: pick pivot or enter coordinates'
                      : coordinatePrompt
                        ? coordinatePrompt === 'angle'
                          ? 'UCS: specify rotation angle in degrees'
                          : 'UCS: specify origin (pick or #x,y), or Z / World'
                        : placement
                          ? placement.kind === 'mirror'
                            ? placement.mirrorEnd
                              ? 'MIRROR: replace originals? [Yes/No] <No>'
                              : placement.base
                                ? `MIRROR: specify second point (${orthoHint})`
                                : 'MIRROR: specify first point of mirror line (pick, #x,y or @dx,dy)'
                            : placement.pending
                              ? 'COPY: processing accepted destination…'
                              : `${placementCommandNames[placement.kind]}: specify ${placement.kind === 'paste' || placement.base ? (placement.kind === 'copy' ? 'destination (Enter finishes)' : 'destination') : 'base point'} (pick, #x,y or @dx,dy)${directionBase ? ` · ${orthoHint}` : ''}`
                          : ''
          }
          onCancel={() => {
            if (cancelPointModifier()) return;
            setCentroidGesture(null);
            setDrawingInput(null);
            setCoordinatePrompt(null);
            setPlacement(null);
            setSnapOverride(null);
            setProcedure(null);
            if (placement?.kind === 'mirror') setNavigationNotice('Mirror cancelled.');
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
                  : Number(words[1] ?? (polarIncrement ? 0 : lastPolarIncrement));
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
                return `Drawing: LINE/L, PLINE/PL (Enter finishes, C closes), RECTANGLE/REC (D width,height), CIRCLE/C (radius or D diameter), POLYGON/POL (sides, centre, circumradius); WIDTH mm; ORTHO ON/OFF (F8), POLAR 15/30/45/90/OFF (F10). Select objects, then use MIRROR/MI (two points, then keep or replace originals) or FLIPH/FLIPV to flip around the selection centre. MN moves to a new layer in place (${moveToNewLayerShortcut} on the idle canvas). Typed points: #x,y, @dx,dy, @distance<angle; UCS/WCS, MOVE/COPY/MOVENEW/COPYNEW/COPYBASE/PASTECLIP/PASTEORIG and snap modifiers remain available.`;
              if (!command.trim() && (procedure || snapOverride))
                return 'Specify a point or press Escape to cancel the modifier.';
              if (drawingInput && !command.trim()) {
                if (drawingInput.kind !== 'polyline') return drawingPrompt(drawingInput);
                commitDrawing(finishPolyline(drawingInput, false));
                return 'Polyline finished.';
              }
              if (!command.trim()) {
                if (placement?.kind === 'mirror' && placement.mirrorEnd) {
                  finishMirror(true);
                  return 'Keep originals.';
                }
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
                if (!hasSnapPointPrompt) throw new Error('Start a tool that prompts for a point.');
                chooseSnap(snapMode);
                return `Override: ${snapLabels[snapMode]}; pick next point.`;
              }
              if (name === 'M2P' || name === 'MTP' || name === 'FROM') {
                if (!hasSnapPointPrompt) throw new Error('Start a tool that prompts for a point.');
                choosePointProcedure(name === 'FROM' ? 'from' : 'm2p');
                return name === 'FROM' ? 'Specify reference point.' : 'Specify first point.';
              }
              if (name === 'NONE') {
                if (!hasSnapPointPrompt) throw new Error('Start a tool that prompts for a point.');
                chooseSnap('none');
                return 'Snapping disabled for the next point only.';
              }
              const placementCommands: Record<string, PointPlacement> = {
                MOVE: 'move',
                M: 'move',
                MOVENEW: 'moveToNew',
                COPY: 'copy',
                CO: 'copy',
                COPYNEW: 'copyToNew',
                COPYBASE: 'copybase',
                PASTE: 'paste',
                PASTECLIP: 'paste',
                MIRROR: 'mirror',
                MI: 'mirror',
              };
              if (name === 'INSERT')
                return 'INSERT requires a block/drawing source and is not supported. Use PASTECLIP for clipboard artwork, or import artwork files.';
              if (
                (name === moveToNewLayerAction.command && words.length === 1) ||
                words.join(' ').toUpperCase() === moveToNewLayerShortcut
              ) {
                if (moveToNewLayerAction.disabled)
                  throw new Error('Move to new layer is unavailable in the current selection.');
                moveToNewLayerAction.run();
                return moveToNewLayerAction.label;
              }
              if (name === 'PASTEORIG') {
                if (!editing || editing.disabled || !editing.canPaste)
                  throw new Error('Clipboard paste is unavailable.');
                editing.onPaste?.();
                return 'Pasted at original world coordinates.';
              }
              const operation = placementCommands[name ?? ''];
              if (operation && words.length === 1) {
                startPlacement(operation);
                return operation === 'mirror'
                  ? 'Specify first point of mirror line.'
                  : 'Specify reference point on canvas or enter coordinates.';
              }
              if (name === 'FLIPH' || name === 'FLIPV') {
                flipSelection(name === 'FLIPH' ? 'horizontal' : 'vertical');
                return 'Flip requested.';
              }
              if (placement?.kind === 'mirror' && placement.mirrorEnd) {
                if (!/^(Y|YES|N|NO)$/i.test(command))
                  throw new Error('Choose Keep originals or Replace originals.');
                finishMirror(!/^Y/i.test(command));
                return /^Y/i.test(command) ? 'Replace originals.' : 'Keep originals.';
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
                (centroidPick && /[,<]/.test(command)) ||
                (activeReplacementPick && /[,<]/.test(command))
              ) {
                acceptInputPoint(
                  parseCoordinate(command, frame, procedure?.first ?? lastPoint.current),
                );
                return 'Point accepted.';
              }
              if (name === 'UCS' || name === 'WCS') {
                setCentroidGesture(null);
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
                return 'Snaps: END/MID/CEN/GCEN/QUA/INT/PER/TAN/NEA/NOD/EXT/PAR/APP; M2P/FROM/NONE; MOVE/COPY: base then destination on source layers; MOVENEW/COPYNEW: base then destination on a new layer; COPYBASE: copy to clipboard with a base point; PASTE/PASTECLIP: destination; PASTEORIG: original world placement; UCS [x,y / Z degrees / WORLD], WCS; points: #x,y absolute UCS, @dx,dy relative UCS, @distance<degrees. All lengths in mm.';
              return null;
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error);
              if (placement?.kind === 'mirror') setNavigationNotice(message);
              return message;
            }
          }}
          onZoomScale={zoom}
          actions={[
            ...menusWithMapExport.flatMap((menu) => menu.actions),
            findStencilPresetAction,
            repeatStencilEditAction,
            ...editActions,
            clearSelectionAction,
            ...gridActions,
            ...originActions,
            ...zoomActions,
            { label: 'Compare layers', run: () => setDockTab('comparison') },
            { label: 'D-code definitions', run: () => setDockTab('dcodes') },
            fitAllAction,
            { label: 'Pan', run: () => activateTool('pan') },
            { label: 'Select pattern', run: () => activateTool('select') },
            { label: 'Inspect artwork', run: () => activateTool('inspect') },
            { label: 'Point distance', run: () => changeMeasurement('point') },
          ]}
        />
        {selectionStatusHost && createPortal(selectionStatus, selectionStatusHost)}
        <fieldset className={styles.readout} aria-label="Viewer status bar">
          {selectionStatusHost === undefined && selectionStatus}
          <button
            type="button"
            aria-label="Toggle world origin"
            aria-pressed={showOrigin}
            onClick={() => setShowOrigin(!showOrigin)}
          >
            Origin
          </button>
          <Tooltip asChild description="Cycle grid: Off → mm → in → Off">
            <button
              type="button"
              aria-pressed={grid.enabled}
              onClick={() => setGrid(cycleGrid(grid))}
            >
              Grid
            </button>
          </Tooltip>
          <Tooltip asChild description={gridSpacingText}>
            <output className={styles.readoutField} aria-label="Displayed grid spacing">
              {gridSpacingText}
            </output>
          </Tooltip>
          <Tooltip asChild description={coordinateText}>
            <fieldset className={styles.coordinates} aria-label="Cursor coordinates">
              <span>X {localCursor.x.toFixed(3)} · </span>
              <span>
                Y {localCursor.y.toFixed(3)} mm {frame === worldFrame ? 'WCS' : 'UCS'}
              </span>
            </fieldset>
          </Tooltip>
          <Tooltip asChild description={measurementText}>
            <output className={styles.readoutField} aria-label="Measured distance">
              {measurementText}
            </output>
          </Tooltip>
          <Tooltip asChild description={renderText}>
            <span className={styles.renderStats}>
              <span>{camera.pixelsPerMm.toFixed(2)} px/mm · </span>
              <span>draw {drawMs.toFixed(2)} ms</span>
            </span>
          </Tooltip>
        </fieldset>
      </div>
    </StencilReviewProvider>
  );
}
