'use client';
import { type GeometryDocument, resolveExposures, selectionItems } from '@gerber-studio/geometry';
import type { ArtworkReplacement, BoardLayer } from '@gerber-studio/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReplacementOverlay } from '../artwork/ReplacementPanel';
import { replacementInWorker } from '../artwork/replacement-worker';
import type { PaneDimensions } from '../artwork/stencil';
import {
  defaultProfileSnapshot,
  type StencilProfileSnapshot,
  validateProfileSnapshot,
} from '../artwork/stencil-analysis';
import type { StencilFinding } from '../artwork/stencil-checks';
import {
  defaultRadiusInvertedParameters,
  isDirectionalShape,
  isRadiusInvertedHomePlateShape,
  radiusInvertedHomePlateThreeArcShape,
  radiusInvertedPadFrame,
  radiusInvertedParameterError,
} from '../artwork/stencil-directional';
import { defaultGrid, type GridFitDimensions, gridField } from '../artwork/stencil-grid';
import {
  flashEligibility,
  type StencilModification,
  type StencilModificationPreview,
  stencilRecipe,
  stencilTargetFrame,
  validateStencilModification,
} from '../artwork/stencil-modifications';
import {
  type StencilPairing,
  selectedStencilPairs,
  stencilPairFrames,
} from '../artwork/stencil-pairs';
import {
  type ApertureEdit,
  type ApertureFrame,
  canLockShapeDimension,
  type ShapeEdit,
  validateApertureEdit,
  validShapeCoverage,
  validShapeReduction,
} from '../artwork/stencil-shapes';
import type { StencilTemplate } from '../artwork/stencil-templates';
import {
  linkedStencilValues,
  type MixedUnits,
  mixedLength,
  withMixedUnit,
} from '../artwork/stencil-units';
import type { ArtworkEditing } from '../artwork/types';
import type { LibraryRevision } from '../library/model';
import { loadLibrary } from '../library/repository';
import { SaveReplacementShape } from '../library/SaveReplacementShape';
import { Tooltip } from '../ui/Tooltip';
import type { StencilOperand } from '../workers/replacement';
import { SaveStencilPreset } from './SaveStencilPreset';
import { StencilAnalysisPanel } from './StencilAnalysisPanel';
import { StencilApertureDrawing } from './StencilApertureDrawing';
import { StencilCopperFields } from './StencilCopperFields';
import { StencilDrawingDialog } from './StencilDrawingDialog';
import gridDrawing from './StencilGridDrawing.module.css';
import { StencilGridFields } from './StencilGridFields';
import { StencilModificationModes, stencilModificationLabel } from './StencilModificationModes';
import { StencilNumberInput } from './StencilNumberInput';
import { StencilGridLayout } from './StencilOpeningDrawing';
import { StencilProfileFields } from './StencilProfileFields';
import { StencilRecipeLibrary } from './StencilRecipeLibrary';
import { StencilReportPanel } from './StencilReportPanel';
import { StencilRulesPanel } from './StencilRulesPanel';
import { StencilShapePicker } from './StencilShapePicker';
import workspace from './StencilWorkspace.module.css';
import { oneOf, useSessionSetting, writeSessionSetting } from './session-setting';
import { stencilPreviewMessages } from './stencil-preview-messages';
import styles from './ToolsPanel.module.css';
import type { PatternSelection } from './usePatternSelection';

const modificationDefaults = {
  offset: { kind: 'offset', distanceMm: -0.05 },
  dimensions: { kind: 'dimensions', widthPercent: 90, heightPercent: 90 },
  area: { kind: 'area', reductionPercent: 10 },
  grid: {
    ...defaultGrid,
    dimensionUnits: 'percent',
    webXmm: 5,
    webYmm: 5,
    marginXmm: 0,
    marginYmm: 0,
    radiusMm: 0,
  },
  panes: {
    kind: 'panes',
    rows: 2,
    columns: 2,
    webMm: 0,
    insetMm: 0,
    mixedUnits: { web: 5 },
    coveragePercent: null,
  },
  target: { kind: 'target', widthMm: 4, heightMm: 2 },
  shape: {
    kind: 'shape',
    shape: 'rectangle',
    dimensionUnits: 'percent',
    widthMm: 100,
    heightMm: 100,
    radiusMm: 5,
    rotationDegrees: 0,
    anchor: 'centre',
    offset: { x: 0, y: 0 },
  },
} satisfies Record<ApertureEdit['kind'], ApertureEdit>;

// The 6 × 3 mm example stays in drawing coordinates, outside the board and its target list.
const placeholderAperture = resolveExposures([
  {
    polarity: 'dark',
    shape: { kind: 'rectangle', width: 6, height: 3, centre: { x: 0, y: 0 } },
  },
]);
const placeholderTargetId = selectionItems(placeholderAperture)[0]?.id;

const validView = oneOf<string>(
  'edit',
  'presets',
  'rules',
  'orientation',
  'copper',
  'profile',
  'notes',
  'review',
);
function validateReusableEdit(edit: ApertureEdit): boolean {
  if (edit?.kind === 'shape') {
    if (
      edit.shape === 'library' ||
      edit.pattern ||
      edit.patternPin ||
      edit.directionConfirmed === true
    )
      return false;
    if (isDirectionalShape(edit.shape)) {
      // Validate the dimensions independently of orientation review, which belongs to the target.
      validateApertureEdit({ ...edit, directionConfirmed: true });
      return true;
    }
  }
  validateApertureEdit(edit);
  return true;
}

// Session-only drafts retain immutable owners and are bounded to avoid retaining unlimited board geometry.
const drafts = new Map<
  string,
  {
    owner: GeometryDocument;
    copperOwners: Map<string, GeometryDocument>;
    recipe: StencilModification;
    targets: readonly string[];
    name: string;
    view: string;
    combineUnits: boolean;
    adjust: ArtworkReplacement<GeometryDocument> | null;
  }
>();
// Saved adjustments retain immutable inputs; new resolved edits follow the current canvas selection.
export function StencilModificationPanel({
  layer,
  ids,
  editing,
  onOverlay,
  selection,
  radiusGroups,
  layers = [],
  onFit,
  templateRequest,
  onTemplateHandled,
  onAppliedTemplate,
  active = true,
  targetRequest,
  operationRequest,
  candidates = [],
  onCandidate,
  onCandidateHover,
}: {
  targetRequest?:
    | {
        owner: GeometryDocument;
        mode: 'resolved' | 'flashes';
        targets: readonly string[];
        nonce: string;
      }
    | null
    | undefined;
  operationRequest?: { operationId: string; nonce: string } | null | undefined;
  candidates?: readonly import('./inspection').InspectPick[] | undefined;
  onCandidate?: ((pick: import('./inspection').InspectPick) => void) | undefined;
  onCandidateHover?: ((pick: import('./inspection').InspectPick | null) => void) | undefined;
  active?: boolean | undefined;
  layer: BoardLayer<GeometryDocument> | undefined;
  ids: readonly string[];
  editing: ArtworkEditing | undefined;
  onOverlay: (overlay: ReplacementOverlay | null) => void;
  selection?: PatternSelection | undefined;
  radiusGroups?:
    | { groups: readonly (readonly string[])[]; shared: ReadonlySet<string> }
    | undefined;
  layers?: readonly BoardLayer<GeometryDocument>[] | undefined;
  onFit?: ((geometry: GeometryDocument, findings?: readonly StencilFinding[]) => void) | undefined;
  templateRequest?:
    | {
        template: StencilTemplate;
        pin?: StencilModification['preset'];
        selection?: { owner: GeometryDocument; ids: readonly string[] };
        name?: string;
      }
    | null
    | undefined;
  onTemplateHandled?: (() => void) | undefined;
  onAppliedTemplate?:
    | ((value: {
        template: StencilTemplate;
        name: string;
        pin?: StencilModification['preset'];
      }) => void)
    | undefined;
}) {
  const [reportRequest, setReportRequest] = useState(0);
  const [footerHost, setFooterHost] = useState<HTMLDivElement | null>(null);
  const adjustmentPreview = useSessionSetting(
    'stencil.live',
    true,
    (value) => typeof value === 'boolean',
  );
  // A pause in a drawing mode should not carry over when comparing replacement shapes.
  const shapePreview = useSessionSetting(
    'stencil.shapeLive',
    true,
    (value) => typeof value === 'boolean',
  );
  const [combineUnits, setCombineUnits, loadCombineUnits] = useSessionSetting(
    'stencil.mixedUnits',
    false,
    (value) => typeof value === 'boolean',
  );
  const [view, rememberView, setView] = useSessionSetting<string>(
    'stencil.view',
    'edit',
    validView,
  );
  const [manufacturing, setManufacturing] = useState({ stepRegions: '', wallTaper: '' });
  const [mode, setMode] = useState<'resolved' | 'flashes'>('resolved');
  const [targets, setTargets] = useState<readonly string[]>([]),
    [included, setIncluded] = useState<readonly string[]>([]);
  const [page, setPage] = useState(0),
    [name, setName] = useState('Stencil modification');
  const [copper, setCopper] = useState<NonNullable<StencilModification['copper']>>([]);
  const copperOwners = useRef(new Map<string, GeometryDocument>());
  const [preset, setPreset] = useState<StencilModification['preset']>();
  const [edit, , loadEdit] = useSessionSetting<ApertureEdit>(
    'stencil.edit',
    modificationDefaults.dimensions,
    validateReusableEdit,
  );
  const [live, rememberLive, setLive] = edit.kind === 'shape' ? shapePreview : adjustmentPreview;
  const [directions, setDirections] = useState<NonNullable<StencilModification['directions']>>([]);
  const [automaticPairs, rememberAutomaticPairs, setAutomaticPairs] = useSessionSetting(
    'stencil.automaticPairs',
    true,
    (value) => typeof value === 'boolean',
  );
  const [facing, rememberFacing, setFacing] = useSessionSetting<StencilPairing['facing']>(
    'stencil.facing',
    'inward',
    oneOf('inward', 'outward'),
  );
  const [savedPairing, setSavedPairing] = useState<StencilPairing>();
  const [profile, rememberProfile, loadProfile] = useSessionSetting<StencilProfileSnapshot>(
    'stencil.profile',
    defaultProfileSnapshot,
    (value) => {
      validateProfileSnapshot(value);
      return true;
    },
  );
  const thickness = profile.limits.thicknessMm ?? 0.1;
  const [frame, rememberFrame, loadFrame] = useSessionSetting<ApertureFrame>(
    'stencil.frame',
    { axes: 'world', angleDegrees: 0 },
    (value) => ['world', 'local'].includes(value.axes) && Number.isFinite(value.angleDegrees),
  );
  const [libraryShapes, setLibraryShapes] = useState<
    readonly (LibraryRevision & { entryId: string })[]
  >([]);
  const [flashesOnly, setFlashesOnly] = useState(false);
  const [adjust, setAdjust] = useState<ArtworkReplacement<GeometryDocument> | null>(null);
  const [preview, setPreview] = useState<StencilModificationPreview | null>(null);
  const [drawingEditorOpen, setDrawingEditorOpen] = useState(false);
  const [drawingOperand, setDrawingResult] = useState<{
    owner: GeometryDocument;
    input: GeometryDocument;
    key: string;
    kind: ApertureEdit['kind'];
    targetId: string;
    operationSet: readonly ArtworkReplacement<GeometryDocument>[];
    geometry: GeometryDocument;
    paneDimensions?: PaneDimensions;
    gridDimensions?: GridFitDimensions;
  }>();
  const [drawingError, setDrawingError] = useState<{ key: string; message: string }>();
  const [placeholderResult, setPlaceholderResult] = useState<{
    recipe: StencilModification;
    operand?: StencilOperand;
    error?: string;
  }>();
  const [measuredCoverage, setMeasuredCoverage] = useState<{
    value: NonNullable<StencilModificationPreview['coverage']>;
    key: string;
    input: GeometryDocument;
    targets: string;
  }>();
  const [busy, setBusy] = useState(false),
    [applying, setApplying] = useState(false),
    [ack, setAck] = useState(false),
    [status, setStatus] = useState('');
  const setEdit = (next: ApertureEdit) => {
    loadEdit(next);
    if (!adjust) {
      const reusable =
        next.kind === 'shape' && isDirectionalShape(next.shape)
          ? { ...next, directionConfirmed: false }
          : next;
      writeSessionSetting('stencil.edit', reusable, validateReusableEdit);
    }
  };
  const setProfile = adjust ? loadProfile : rememberProfile;
  const setFrame = adjust ? loadFrame : rememberFrame;
  const [quickPreview, setQuickPreview] = useState<object>();
  const completedQuickPreview = useRef<object | undefined>(undefined);
  const loadTemplate = (template: StencilTemplate, pin: StencilModification['preset']) => {
    setView('edit');
    const copy = structuredClone(template);
    loadEdit(
      copy.edit.kind === 'shape' && isDirectionalShape(copy.edit.shape)
        ? { ...copy.edit, directionConfirmed: false }
        : copy.edit,
    );
    setAutomaticPairs(true);
    setFacing(copy.facing ?? 'inward');
    setSavedPairing(undefined);
    loadFrame(copy.frame);
    loadProfile(copy.profile);
    setPreset(pin);
    setDirections([]);
    setCopper([]);
    copperOwners.current.clear();
    setStatus('Preset loaded for the current selection.');
  };
  // A requested Library revision is copied once; later local library changes cannot alter this draft.
  // biome-ignore lint/correctness/useExhaustiveDependencies: request identity alone owns this explicit copy action.
  useEffect(() => {
    if (!templateRequest) return;
    const scope = templateRequest.selection;
    onTemplateHandled?.();
    if (scope) {
      // Canvas requests use the selected resolved openings, even if the dock was editing saved
      // targets or reviewing source flashes. Selection IDs belong to this immutable layer owner.
      if (
        scope.owner !== layer?.geometry ||
        ids.length !== scope.ids.length ||
        ids.some((id, index) => id !== scope.ids[index])
      ) {
        setStatus('Selection changed. Choose the stencil preset again.');
        return;
      }
      setAdjust(null);
      setDrawingEditorOpen(false);
      setMode('resolved');
      setFlashesOnly(false);
      setTargets(scope.ids);
      setIncluded(scope.ids);
      setPage(0);
      setManufacturing({ stepRegions: '', wallTaper: '' });
      setName(templateRequest.name ?? 'Stencil modification');
      setQuickPreview({});
    }
    loadTemplate(templateRequest.template, templateRequest.pin);
  }, [templateRequest]);
  const controller = useRef<AbortController | null>(null);
  const owner = layer?.geometry;
  const input =
    adjust?.inputGeometry ??
    (mode === 'flashes' ? (layer?.artworkReplacementBase ?? owner) : owner);
  const blocked = mode === 'flashes' && layer && !adjust ? flashEligibility(layer) : null;
  const baseline = layer?.artworkReplacementBase ?? owner;
  const operations = useMemo(() => layer?.artworkReplacements ?? [], [layer?.artworkReplacements]);
  const directional = edit.kind === 'shape' && isDirectionalShape(edit.shape);
  const radiusInverted = edit.kind === 'shape' && isRadiusInvertedHomePlateShape(edit.shape);
  const profileParameters =
    (edit.kind === 'shape' && edit.radiusInverted) || defaultRadiusInvertedParameters;
  const profileError = radiusInverted ? radiusInvertedParameterError(profileParameters) : undefined;
  const reductionFirst = edit.kind === 'shape' ? edit.reductionFirstPercent : undefined;
  const shapeCoverage = edit.kind === 'shape' ? edit.shapeCoverage : undefined;
  const coverageAdjustment = shapeCoverage?.adjust;
  const shapeCoverageError =
    shapeCoverage && !validShapeCoverage(shapeCoverage.percent)
      ? 'Target coverage must be above 0% and at most 100%.'
      : '';
  const reductionError =
    reductionFirst !== undefined && !validShapeReduction(reductionFirst)
      ? 'Reduction first must be from 0% to below 100%.'
      : '';
  const usePairFrames = radiusInverted || (directional && automaticPairs);
  // Saved manual edits can still be adjusted on their original targets.
  const requirePairs = directional && (!adjust || usePairFrames);
  const fromRadius = !adjust && mode === 'resolved' ? radiusGroups : undefined;
  const sharedRadiusPads = included.some((id) => fromRadius?.shared.has(id));
  const radiusConflict =
    'Overlapping radius selections share pads. Adjust the selection in Pick and place.';
  const choosingShape = edit.kind === 'shape';
  // Only selected match members enter the edit. Search results provide grouping, never extra targets.
  const pairContext = useMemo(() => {
    if (!choosingShape) return { pairing: undefined, error: '', rectangleError: '' };
    try {
      if (!input) throw new Error('Select two pads or complete matched pairs.');
      if (blocked) throw new Error(blocked);
      if (sharedRadiusPads) throw new Error(radiusConflict);
      const groups =
        adjust && savedPairing
          ? savedPairing.pairs
          : fromRadius
            ? fromRadius.groups
            : mode === 'resolved' &&
                selection?.owner.layerId === layer?.id &&
                selection?.sourceIds.length === 2 &&
                selection.result?.status === 'complete'
              ? selection.acceptedPairs
              : [];
      const pairing = { pairs: selectedStencilPairs(included, groups), facing };
      const frames = stencilPairFrames(input, mode, pairing);
      let rectangleError = '';
      try {
        if (mode === 'resolved') {
          // Cached selection items expose complete contours, including holes, without copying the layer per pad.
          for (const item of selectionItems(input)) {
            if (frames.has(item.id)) radiusInvertedPadFrame(item.geometry, 0);
          }
        } else {
          for (const [id, pairFrame] of frames) {
            stencilTargetFrame(input, { mode }, 'shape', id, pairFrame, true);
          }
        }
      } catch (error) {
        rectangleError = error instanceof Error ? error.message : String(error);
      }
      return { pairing, error: '', rectangleError };
    } catch (error) {
      return {
        pairing: undefined,
        error: error instanceof Error ? error.message : String(error),
        rectangleError: '',
      };
    }
  }, [
    choosingShape,
    input,
    blocked,
    adjust,
    savedPairing,
    fromRadius,
    sharedRadiusPads,
    mode,
    selection,
    layer?.id,
    included,
    facing,
  ]);
  const pairError = requirePairs
    ? pairContext.error || (radiusInverted ? pairContext.rectangleError : '')
    : '';
  const pairing = usePairFrames && !pairError ? pairContext.pairing : undefined;
  const allPairIds =
    mode === 'resolved' &&
    selection?.owner.layerId === layer?.id &&
    selection?.sourceIds.length === 2 &&
    selection.result?.status === 'complete'
      ? [...new Set(selection.pairReview?.proposed.flatMap((pair) => pair.ids) ?? [])]
      : [];
  const canSelectAllPairs = !adjust && allPairIds.some((id) => !included.includes(id));
  const recipe: StencilModification = {
    version: 1,
    mode,
    targets: included,
    flashesOnly,
    edit:
      usePairFrames && edit.kind === 'shape' ? { ...edit, directionConfirmed: !!pairing } : edit,
    ...(pairing ? { pairing } : {}),
    profile,
    manufacturing,
    ...(preset ? { preset } : {}),
    frame,
    ...(copper.some((p) => included.includes(p.target))
      ? { copper: copper.filter((p) => included.includes(p.target)) }
      : {}),
    ...(!usePairFrames && !automaticPairs && directions.some((d) => included.includes(d.target))
      ? { directions: directions.filter((d) => included.includes(d.target)) }
      : {}),
  };
  // A capture carries parameters and relative facing. Pair IDs, copper references and manual
  // world directions are board-specific and are resolved or reviewed again on each use.
  const reusableTemplate: StencilTemplate = {
    version: 1,
    edit: recipe.edit,
    frame,
    profile,
    customer: '',
    family: '',
    ...(pairing ? { facing: pairing.facing } : {}),
    ...(edit.kind === 'shape' && edit.patternPin ? { customRevision: edit.patternPin } : {}),
  };
  // Physical edits invalidate material; process profile changes reuse material in the feedback Worker.
  const {
    profile: _profile,
    manufacturing: _manufacturing,
    preset: _preset,
    ...physicalRecipe
  } = recipe;
  const physicalKey = JSON.stringify([physicalRecipe, adjust?.id, pairError]);
  const key = JSON.stringify([physicalKey, profile]);
  const showDrawingEditor = active && view === 'edit' && edit.kind !== 'shape' && drawingEditorOpen;
  const automaticPreview = live || showDrawingEditor || !!shapeCoverage;
  const coverageTargets = JSON.stringify([mode, edit.kind, included]);
  const coverage =
    measuredCoverage?.input === input && measuredCoverage?.targets === coverageTargets
      ? measuredCoverage
      : undefined;
  const fittedShape = coverage?.key === physicalKey ? coverage.value.shapeDimensions : undefined;
  // A single equivalent is displayed against the first included opening. Write in the user's
  // chosen unit so percentage changes still scale separately for differently sized openings.
  const firstTarget = included[0];
  const showPlaceholder = showDrawingEditor && !adjust && !ids.length && !targets.length;
  const placeholderRecipe = useMemo<StencilModification | undefined>(() => {
    if (!showPlaceholder || placeholderTargetId === undefined) return;
    return {
      version: 1,
      mode: 'resolved',
      targets: [placeholderTargetId],
      flashesOnly: false,
      edit,
      frame,
    };
  }, [showPlaceholder, edit, frame]);
  // Sample requests have their own lifetime and can only update the drawing. Identity also
  // prevents a late or previous result from being shown for different settings or real targets.
  useEffect(() => {
    if (!placeholderRecipe) return;
    const task = new AbortController();
    const timer = setTimeout(() => {
      void replacementInWorker(
        { kind: 'stencilOperand', input: placeholderAperture, recipe: placeholderRecipe },
        task.signal,
      ).then(
        (operand) => {
          if (!task.signal.aborted) setPlaceholderResult({ recipe: placeholderRecipe, operand });
        },
        (error: unknown) => {
          if (!task.signal.aborted)
            setPlaceholderResult({ recipe: placeholderRecipe, error: String(error) });
        },
      );
    }, 350);
    return () => {
      clearTimeout(timer);
      task.abort();
    };
  }, [placeholderRecipe]);
  const currentPlaceholder =
    placeholderResult?.recipe === placeholderRecipe ? placeholderResult : undefined;
  const gridAngle = edit.kind === 'grid' ? edit.rotationDegrees : undefined;
  const sampleTarget = useMemo(() => {
    try {
      if (showPlaceholder && placeholderTargetId !== undefined)
        return stencilTargetFrame(
          placeholderAperture,
          { mode: 'resolved', frame },
          edit.kind,
          placeholderTargetId,
          undefined,
        );
      if (!input || !firstTarget) return;
      const pairFrame = pairing
        ? stencilPairFrames(input, mode, pairing).get(firstTarget)
        : undefined;
      return stencilTargetFrame(
        input,
        { mode, frame },
        edit.kind,
        firstTarget,
        pairFrame,
        radiusInverted,
      );
    } catch {
      // Preview owns the diagnostics for unavailable targets or frames.
    }
  }, [showPlaceholder, input, firstTarget, pairing, mode, frame, edit.kind, radiusInverted]);
  const sampleGrid = useMemo(() => {
    if (!sampleTarget || gridAngle === undefined || !Number.isFinite(gridAngle)) return;
    try {
      return gridField(sampleTarget.working, gridAngle);
    } catch {
      // Extreme or incomplete rotation input stays editable while the Worker reports admission.
    }
  }, [sampleTarget, gridAngle]);
  const bounds = sampleGrid?.local.boundsMm ?? sampleTarget?.working.boundsMm;
  const width = bounds ? bounds.max.x - bounds.min.x : 0;
  const height = bounds ? bounds.max.y - bounds.min.y : 0;
  const shortSide = Math.min(width, height);
  const cached = useRef<{
    owner: GeometryDocument;
    input: GeometryDocument;
    key: string;
    operations: typeof operations;
    baseline: GeometryDocument | null | undefined;
    result: StencilModificationPreview;
  } | null>(null);
  // Four completed settings cover common slider/backtrack edits without retaining an unbounded history.
  // Owner, input and ordered operations scope every hit; report labels are included in the lookup key.
  const completed = useRef(new Map<string, NonNullable<typeof cached.current>>());
  const requestPreview = useRef<() => void>(() => {});
  const publication = useRef('');
  publication.current = key;
  // Capture cancellation before debounce: a late result can never enable Apply for newer settings.
  // biome-ignore lint/correctness/useExhaustiveDependencies: serialised settings and immutable owner own the request.
  useEffect(() => {
    controller.current?.abort();
    setBusy(false);
    setPreview(null);
    setDrawingResult((previous) =>
      edit.kind !== 'shape' &&
      previous &&
      previous.kind === edit.kind &&
      previous.owner === owner &&
      previous.input === input &&
      previous.operationSet === operations &&
      previous.targetId === firstTarget
        ? previous
        : undefined,
    );
    setDrawingError(undefined);
    setAck(false);
    onOverlay(null);
    // A quick action requests one preview even when the user's ongoing live preview is paused.
    const explicitlyRequested = !!quickPreview && quickPreview !== completedQuickPreview.current;
    const timer =
      (automaticPreview || explicitlyRequested) &&
      active &&
      included.length &&
      editing?.onReplacement &&
      !editing.disabled
        ? setTimeout(() => {
            completedQuickPreview.current = quickPreview;
            requestPreview.current();
          }, 350)
        : null;
    return () => {
      if (timer) clearTimeout(timer);
      controller.current?.abort();
      onOverlay(null);
    };
  }, [
    key,
    owner,
    input,
    operations,
    baseline,
    automaticPreview,
    quickPreview,
    active,
    editing?.disabled,
    onOverlay,
  ]);
  const selectionKey = JSON.stringify(ids);
  const previousSelection = useRef({ key: selectionKey, owner });
  // Selection IDs belong to this immutable owner. Source requests and saved adjustments keep their own scope.
  // biome-ignore lint/correctness/useExhaustiveDependencies: serialised IDs avoid restarting for equivalent arrays.
  useEffect(() => {
    const changed =
      previousSelection.current.key !== selectionKey || previousSelection.current.owner !== owner;
    previousSelection.current = { key: selectionKey, owner };
    if (adjust || (mode !== 'resolved' && !changed)) return;
    if (mode !== 'resolved') {
      setMode('resolved');
      setFlashesOnly(false);
    }
    const selected = [...new Set(ids)];
    setTargets(selected);
    setIncluded(selected);
    setDirections([]);
    setCopper([]);
    copperOwners.current.clear();
  }, [selectionKey, owner, mode, adjust]);
  const review = (values: readonly string[]) => {
    const unique = [...new Set(values)];
    if (!unique.length || unique.length > 1000) {
      setStatus('Review 1–1000 targets.');
      return;
    }
    setTargets(unique);
    setIncluded(unique);
    setPage(0);
    setDirections([]);
    setCopper([]);
    copperOwners.current.clear();
    setStatus('Editing the selected source occurrences.');
  };
  const staleCopper = copper.some((p) => {
    const owner = copperOwners.current.get(p.layerId);
    return owner && layers.find((l) => l.id === p.layerId)?.geometry !== owner;
  });
  const drawingResult =
    drawingOperand &&
    drawingOperand.kind === edit.kind &&
    drawingOperand.owner === owner &&
    drawingOperand.input === input &&
    drawingOperand.operationSet === operations &&
    drawingOperand.targetId === firstTarget &&
    !blocked &&
    !staleCopper
      ? drawingOperand
      : undefined;
  const drawingSample = drawingResult?.key === physicalKey ? drawingResult.geometry : undefined;
  const drawingGeometry = showPlaceholder
    ? currentPlaceholder?.operand?.output
    : drawingResult?.geometry;
  const paneDimensions = showPlaceholder
    ? currentPlaceholder?.operand?.paneDimensions
    : drawingSample
      ? drawingResult?.paneDimensions
      : undefined;
  const disabled =
    !owner ||
    !input ||
    !!blocked ||
    staleCopper ||
    !!pairError ||
    !!profileError ||
    !!shapeCoverageError ||
    !!reductionError ||
    !editing?.onReplacement ||
    editing.disabled ||
    busy ||
    applying;
  const field = (
    label: string,
    value: number,
    set: (n: number) => void,
    slider = label.includes('%'),
    disabled = false,
    coverageStatus?: 'Fixed' | 'Calculated',
  ) => (
    <div className={workspace.proportionField}>
      <span>
        {label
          .replace('Shape width / diameter', 'Width')
          .replace('Shape height', 'Height')
          .replace('Shoulder / notch depth', 'Depth')
          .replace('Nose / notch mouth height', 'Mouth')}
        {coverageStatus && ` · ${coverageStatus}`}
      </span>
      {slider && (
        <input
          aria-label={`${label} slider`}
          type="range"
          min={
            label.includes('retained') ||
            label.startsWith('Shape') ||
            label.includes('depth') ||
            label.includes('mouth')
              ? 0.5
              : 0
          }
          max={label.includes('retained') || label.startsWith('Shape') ? 200 : 99.5}
          step="0.5"
          value={Number.isFinite(value) ? value : 0}
          onChange={(e) => set(Number(e.target.value))}
        />
      )}
      <StencilNumberInput
        label={label}
        disabled={disabled}
        step={label.endsWith('mm)') ? '0.01' : 'any'}
        value={value}
        onChange={set}
      />
    </div>
  );
  const unitPair = <
    Key extends string,
    Edit extends ApertureEdit & { mixedUnits?: MixedUnits<Key> },
  >(
    settings: Edit,
    key: Key,
    options: {
      labels: readonly [string, string, string?];
      primary: number;
      percent: boolean;
      span: number;
      write: (base: Edit, value: number) => Edit;
      area?: boolean;
      automatic?: { value: number | undefined; coverageStatus?: 'Fixed' | 'Calculated' };
      drawing?: { caption: string; position: string | undefined };
    },
  ) => {
    const { labels, primary, percent, span, write, area, automatic, drawing } = options;
    const secondary = settings.mixedUnits?.[key];
    const [a, b] = automatic
      ? linkedStencilValues(automatic.value ?? Number.NaN, undefined, percent, span)
      : combineUnits
        ? [primary, secondary ?? Number.NaN]
        : linkedStencilValues(primary, secondary, percent, span, area);
    const setPrimary = (n: number) =>
      setEdit(write(combineUnits ? settings : withMixedUnit(settings, key, 0), n));
    const setSecondary = (n: number) =>
      setEdit(
        withMixedUnit(
          combineUnits ? settings : write(settings, 0),
          key,
          combineUnits && Number.isNaN(n) ? 0 : n,
        ),
      );
    const secondaryLabel = combineUnits && !automatic ? (labels[2] ?? labels[1]) : labels[1];
    if (drawing) {
      const render = (
        label: string,
        unit: string,
        value: number,
        set: (n: number) => void,
        disabled = false,
      ) => (
        <div>
          <StencilNumberInput
            label={label}
            value={value}
            onChange={set}
            disabled={disabled}
            step={unit === 'mm' ? '0.01' : 'any'}
          />
          <span aria-hidden="true">{unit}</span>
        </div>
      );
      return (
        <fieldset className={`${gridDrawing.control} ${drawing.position ?? ''}`}>
          <legend>
            {drawing.caption}
            {automatic ? ' (auto)' : ''}
          </legend>
          <div className={gridDrawing.length}>
            {render(labels[0], percent ? '%' : 'mm', a, setPrimary, !!automatic)}
            {combineUnits && !automatic && <span aria-hidden="true">+</span>}
            {render(
              secondaryLabel,
              percent ? 'mm' : '%',
              b,
              setSecondary,
              !!automatic || (!combineUnits && !span),
            )}
          </div>
        </fieldset>
      );
    }
    return (
      <>
        {field(
          labels[0],
          a,
          setPrimary,
          !automatic && labels[0].includes('%'),
          !!automatic,
          automatic?.coverageStatus,
        )}
        {field(
          secondaryLabel,
          b,
          setSecondary,
          false,
          !!automatic || (!combineUnits && !span),
          automatic?.coverageStatus,
        )}
      </>
    );
  };
  const shortAxis = width <= height ? 'x' : 'y';
  const drawingFields = (current: Exclude<ApertureEdit, { kind: 'grid' | 'shape' }>) => {
    switch (current.kind) {
      case 'offset':
        return unitPair(current, 'distance', {
          labels: ['Modification offset (world mm)', 'Offset (% of shorter side)'],
          primary: current.distanceMm,
          percent: false,
          span: shortSide,
          write: (base, distanceMm) => ({ ...base, distanceMm }),
          drawing: { caption: 'Signed edge offset', position: gridDrawing.edgeControl },
        });
      case 'area':
        return unitPair(current, 'shortSide', {
          labels: [
            'Modification area reduction (%)',
            'Shorter side change (mm)',
            'Shorter side adjustment (mm)',
          ],
          primary: current.reductionPercent,
          percent: true,
          span: shortSide,
          area: true,
          write: (base, reductionPercent) => ({ ...base, reductionPercent }),
          drawing: {
            caption: 'Area reduction / short-side change',
            position: shortAxis === 'x' ? gridDrawing.widthControl : gridDrawing.heightControl,
          },
        });
      case 'dimensions':
        return (
          <>
            {unitPair(current, 'width', {
              labels: [
                'Modification retained width (%)',
                'Retained width (mm)',
                'Retained width adjustment (mm)',
              ],
              primary: current.widthPercent,
              percent: true,
              span: width,
              write: (base, widthPercent) => ({ ...base, widthPercent }),
              drawing: { caption: 'Retained width', position: gridDrawing.widthControl },
            })}
            {unitPair(current, 'height', {
              labels: [
                'Modification retained height (%)',
                'Retained height (mm)',
                'Retained height adjustment (mm)',
              ],
              primary: current.heightPercent,
              percent: true,
              span: height,
              write: (base, heightPercent) => ({ ...base, heightPercent }),
              drawing: { caption: 'Retained height', position: gridDrawing.heightControl },
            })}
          </>
        );
      case 'target':
        return (
          <>
            {unitPair(current, 'width', {
              labels: ['Target width (mm)', 'Target width (% of original width)'],
              primary: current.widthMm,
              percent: false,
              span: width,
              write: (base, widthMm) => ({ ...base, widthMm }),
              drawing: { caption: 'Target width', position: gridDrawing.widthControl },
            })}
            {unitPair(current, 'height', {
              labels: ['Target height (mm)', 'Target height (% of original height)'],
              primary: current.heightMm,
              percent: false,
              span: height,
              write: (base, heightMm) => ({ ...base, heightMm }),
              drawing: { caption: 'Target height', position: gridDrawing.heightControl },
            })}
          </>
        );
      case 'panes':
        return (
          <>
            <StencilGridLayout
              rows={current.rows}
              columns={current.columns}
              onChange={(key, value) => setEdit({ ...current, [key]: value })}
            />
            {unitPair(current, 'inset', {
              labels: ['Boundary inset (mm)', 'Boundary inset (% of shorter side)'],
              primary: current.insetMm,
              percent: false,
              span: shortSide,
              write: (base, insetMm) => ({ ...base, insetMm }),
              ...(current.coverageLock === 'bridge'
                ? { automatic: { value: paneDimensions?.insetMm } }
                : {}),
              drawing: { caption: 'Boundary inset', position: gridDrawing.insetControl },
            })}
            {unitPair(current, 'web', {
              labels: ['Bridge width (mm)', 'Bridge width (% of shorter side)'],
              primary: current.webMm,
              percent: false,
              span: shortSide,
              write: (base, webMm) => ({ ...base, webMm }),
              ...(current.coverageLock === 'inset'
                ? { automatic: { value: paneDimensions?.webMm } }
                : {}),
              drawing: { caption: 'Bridge width', position: gridDrawing.bridgeControl },
            })}
          </>
        );
    }
  };
  const shapeLength = (
    shape: ShapeEdit,
    key: 'width' | 'height' | 'radius' | 'split' | 'depth' | 'mouth',
    label: string,
    fieldName: string,
  ) => {
    const property = {
      width: 'widthMm',
      height: 'heightMm',
      radius: 'radiusMm',
      split: 'splitGapMm',
      depth: 'depth',
      mouth: 'mouth',
    } as const;
    const dimensionalPercent = shape.dimensionUnits === 'percent';
    const parameter = key === 'depth' || key === 'mouth';
    const percent = parameter ? shape.parameterUnits === 'percent' : dimensionalPercent;
    // Depth and mouth are proportional to the finished outline, after its mixed sizing.
    const span = {
      width,
      height,
      radius: shortSide,
      split: width,
      depth: width
        ? mixedLength(shape.widthMm, shape.mixedUnits?.width, dimensionalPercent, width)
        : 0,
      mouth: height
        ? mixedLength(shape.heightMm, shape.mixedUnits?.height, dimensionalPercent, height)
        : 0,
    }[key];
    const unit = percent ? '%' : 'mm';
    const other = percent ? 'mm' : '%';
    const sizing =
      key === 'width' || key === 'height' || (key === 'radius' && shape.shape === 'rounded');
    const fixed =
      (key === 'width' && coverageAdjustment === 'keepWidth') ||
      (key === 'height' && coverageAdjustment === 'keepHeight') ||
      (key === 'radius' && coverageAdjustment !== 'proportional');
    const fittedMm = sizing
      ? fixed
        ? mixedLength(shape[property[key]] ?? 0, shape.mixedUnits?.[key], percent, span)
        : fittedShape?.[key === 'width' ? 'widthMm' : key === 'height' ? 'heightMm' : 'radiusMm']
      : undefined;
    return unitPair(shape, key, {
      labels: [`${fieldName} (${unit})`, `${label} (${other})`, `${label} adjustment (${other})`],
      primary: shape[property[key]] ?? 0,
      percent,
      span,
      ...(shapeCoverage && sizing
        ? {
            automatic: {
              coverageStatus: fixed ? 'Fixed' : 'Calculated',
              value:
                fittedMm === undefined || (percent && !span)
                  ? undefined
                  : percent
                    ? (100 * fittedMm) / span
                    : fittedMm,
            },
          }
        : {}),
      write: (base, n) => ({
        ...base,
        [property[key]]: n,
        ...(shape.shape === 'circle' && key === 'width' ? { heightMm: n } : {}),
      }),
    });
  };
  requestPreview.current = () => {
    if (
      !layer ||
      !owner ||
      !input ||
      blocked ||
      staleCopper ||
      pairError ||
      profileError ||
      shapeCoverageError ||
      reductionError ||
      !included.length ||
      editing?.disabled
    )
      return;
    const requestKey = key;
    const task = new AbortController();
    controller.current?.abort();
    controller.current = task;
    setBusy(true);
    setPreview(null);
    setDrawingError(undefined);
    setAck(false);
    onOverlay(null);
    setStatus('Calculating aperture preview…');
    const matchesContext = (entry: NonNullable<typeof cached.current>) =>
      entry.owner === owner &&
      entry.input === input &&
      entry.operations === operations &&
      entry.baseline === baseline;
    if (cached.current && !matchesContext(cached.current)) {
      cached.current = null;
      completed.current.clear();
    }
    const reuse = cached.current;
    let publishedDrawingSample = false;
    const publishDrawingSample = (
      geometry: GeometryDocument | undefined,
      paneDimensions?: PaneDimensions,
      gridDimensions?: GridFitDimensions,
    ) => {
      if (edit.kind === 'shape' || firstTarget === undefined || !geometry || publishedDrawingSample)
        return;
      // Context checks in each callback also protect the diagram from late Worker messages.
      publishedDrawingSample = true;
      setDrawingResult({
        owner,
        input,
        key: physicalKey,
        kind: edit.kind,
        targetId: firstTarget,
        operationSet: operations,
        geometry,
        ...(paneDimensions ? { paneDimensions } : {}),
        ...(gridDimensions ? { gridDimensions } : {}),
      });
    };
    const reportContext = {
      source: layer.sourceName,
      layerId: layer.id,
      layerName: layer.displayName,
    };
    const completeKey = JSON.stringify([key, reportContext]);
    const hit = completed.current.get(completeKey);
    if (hit) {
      // A serialised-key hit saves geometry work but must never bypass current input admission.
      try {
        validateStencilModification(recipe, input);
      } catch (error) {
        setBusy(false);
        setStatus(String(error));
        if (edit.kind !== 'shape') setDrawingError({ key, message: String(error) });
        return;
      }
    }
    const baselineChecks = reuse?.result.analysis
      ? {
          geometry: owner,
          limitsKey: JSON.stringify(reuse.result.analysis.profile.limits),
          maxCheckWork: 2000000,
          report: reuse.result.analysis.beforeChecks,
        }
      : undefined;
    const pending = hit
      ? Promise.resolve(hit.result)
      : replacementInWorker(
          reuse && reuse.key === physicalKey
            ? {
                kind: 'stencilFeedback',
                current: owner,
                preview: reuse.result,
                recipe,
                reportContext,
                ...(baselineChecks ? { baselineChecks } : {}),
              }
            : {
                kind: 'stencilModification',
                progressive: true,
                ...(showDrawingEditor ? { includeDrawingSample: true } : {}),
                ...(baselineChecks ? { baselineChecks } : {}),
                reportContext: {
                  source: layer.sourceName,
                  layerId: layer.id,
                  layerName: layer.displayName,
                },
                current: owner,
                input,
                baseline: baseline ?? owner,
                operations,
                recipe,
                adjustId: adjust?.id ?? null,
              },
          task.signal,
          undefined,
          (visual) => {
            if (
              task.signal.aborted ||
              controller.current !== task ||
              publication.current !== requestKey
            )
              return;
            // Display can advance while Apply stays unavailable until the final analysis succeeds.
            onOverlay({ layerId: layer.id, owner, preview: visual, view: 'result' });
            publishDrawingSample(
              visual.drawingSample,
              visual.drawingPaneDimensions,
              visual.drawingGridDimensions,
            );
            if (visual.coverage)
              setMeasuredCoverage({
                value: visual.coverage,
                key: physicalKey,
                input,
                targets: coverageTargets,
              });
            setStatus('Preview visible. Calculating checks…');
          },
        );
    void pending
      .then((result) => {
        if (
          task.signal.aborted ||
          controller.current !== task ||
          publication.current !== requestKey
        )
          return;
        cached.current = { owner, input, operations, baseline, key: physicalKey, result };
        completed.current.delete(completeKey);
        if (completed.current.size >= 4)
          completed.current.delete(completed.current.keys().next().value as string);
        completed.current.set(completeKey, cached.current);
        publishDrawingSample(
          result.targetRows?.[0]?.output,
          result.targetRows?.[0]?.paneDimensions,
          result.targetRows?.[0]?.gridDimensions,
        );
        setPreview(result);
        if (result.coverage)
          setMeasuredCoverage({
            value: result.coverage,
            key: physicalKey,
            input,
            targets: coverageTargets,
          });
        setStatus('Preview ready.');
        onOverlay({ layerId: layer.id, owner, preview: result, view: 'changes' });
      })
      .catch((error) => {
        if (
          !task.signal.aborted &&
          controller.current === task &&
          publication.current === requestKey
        ) {
          onOverlay(null);
          setStatus(String(error));
          if (edit.kind !== 'shape') setDrawingError({ key, message: String(error) });
        }
      })
      .finally(() => {
        if (controller.current === task) setBusy(false);
      });
  };
  const messages =
    preview && owner
      ? stencilPreviewMessages(owner, preview, recipe)
      : { warnings: [], information: [] };
  const locateFindings = (findings: readonly StencilFinding[]) => {
    if (!layer || !owner || !preview) return;
    // Findings refer to full-layer Boolean material, even after a target-only preview was shown.
    onOverlay({
      layerId: layer.id,
      owner,
      preview,
      view: 'result',
      findingPoints: findings.map((finding) => finding.point),
    });
    onFit?.(preview.geometry, findings);
  };
  const currentPreview = preview
    ? {
        ...preview,
        operation: {
          ...preview.operation,
          name: name.trim(),
          recipe: JSON.stringify({
            ...JSON.parse(preview.operation.recipe),
            filename: name.trim(),
            stencil: recipe,
          }),
        },
        ...(preview.report
          ? {
              report: {
                ...preview.report,
                manufacturing,
                rows: preview.report.rows.map((row) => ({
                  ...row,
                  rule: preset
                    ? `${preset.name} / ${preset.revisionId}`
                    : 'Explicit modification v1',
                })),
              },
            }
          : {}),
      }
    : null;
  const applyPreview = () => {
    if (!layer || !owner || !editing?.onReplacement || !currentPreview) return;
    setApplying(true);
    void editing
      .onReplacement(
        layer.id,
        owner,
        {
          ...currentPreview.operation,
          id: adjust?.id ?? crypto.randomUUID(),
          name: name.trim(),
        },
        adjust?.id,
      )
      .then((ok) => {
        setStatus(ok ? 'Aperture modification applied.' : 'Preview is stale or editing is busy.');
        if (ok) {
          onAppliedTemplate?.({
            template: reusableTemplate,
            name: name.trim(),
            ...(preset ? { pin: preset } : {}),
          });
          setDrawingEditorOpen(false);
          setPreview(null);
          setAdjust(null);
          setTargets([]);
          setIncluded([]);
          onOverlay(null);
        } else if (showDrawingEditor) {
          setDrawingError({ key, message: 'Preview is stale or editing is busy.' });
        }
      })
      .catch((error) => {
        setStatus(String(error));
        if (showDrawingEditor) setDrawingError({ key, message: String(error) });
      })
      .finally(() => setApplying(false));
  };
  const savePreviewShape = preview && (
    <SaveReplacementShape
      name={name}
      target={preview.inserted}
      source={preview.removalMask}
      matchingTolerance={selection?.tolerance}
      disabled={disabled}
    />
  );
  const savePreviewPreset = preview && (
    <SaveStencilPreset
      name={name}
      template={reusableTemplate}
      example={preview.targetRows?.[0]?.output ?? preview.inserted}
      before={preview.targetRows?.[0]?.input}
      disabled={disabled}
    />
  );
  const loadOperation = (op: ArtworkReplacement<GeometryDocument>) => {
    const saved = stencilRecipe(op);
    if (!saved) return;
    setView('edit');
    setAdjust(op);
    setMode(saved.mode);
    setTargets(saved.targets);
    setIncluded(saved.targets);
    setFlashesOnly(saved.flashesOnly);
    setAutomaticPairs(!!saved.pairing);
    setSavedPairing(saved.pairing);
    setFacing(saved.pairing?.facing ?? 'inward');
    setName(op.name);
    loadEdit(saved.edit);
    loadProfile(saved.profile ?? structuredClone(defaultProfileSnapshot));
    setPreset(saved.preset);
    setManufacturing(saved.manufacturing ?? { stepRegions: '', wallTaper: '' });
    setDirections(saved.directions ?? []);
    setCopper(saved.copper ?? []);
    copperOwners.current.clear();
    loadFrame(saved.frame ?? { axes: 'world', angleDegrees: 0 });
    setPage(0);
  };
  // Explicit canvas requests carry their immutable owner; source overlap candidates are never inferred from resolved IDs.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each request nonce is a deliberate user action.
  useEffect(() => {
    if (!targetRequest || targetRequest.owner !== owner) return;
    setAdjust(null);
    setMode(targetRequest.mode);
    setFlashesOnly(targetRequest.mode === 'flashes');
    review(targetRequest.targets);
    setView('edit');
  }, [targetRequest]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a layer-stack request must be handled once, after its owner is selected.
  useEffect(() => {
    if (!operationRequest) return;
    const operation = operations.find((op) => op.id === operationRequest.operationId);
    if (!operation) return;
    if (stencilRecipe(operation)) loadOperation(operation);
    else setView('rules');
  }, [operationRequest]);
  const latestDraft = useRef<{
    id: string;
    value: NonNullable<ReturnType<typeof drafts.get>>;
  } | null>(null);
  if (owner && layer)
    latestDraft.current = {
      id: layer.id,
      value: {
        owner,
        copperOwners: new Map(copperOwners.current),
        recipe,
        targets,
        name,
        view,
        combineUnits,
        adjust,
      },
    };
  // Remounting for another layer restores parameters, never a preview or an acknowledgement.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the layer-keyed component restores a session draft only once.
  useEffect(() => {
    const saved = layer ? drafts.get(layer.id) : null;
    if (
      saved &&
      saved.owner === owner &&
      !operationRequest &&
      !templateRequest?.selection &&
      targetRequest?.owner !== owner
    ) {
      const r = saved.recipe;
      setMode(r.mode);
      setTargets(saved.targets);
      setIncluded(r.targets);
      setName(saved.name);
      setView(saved.view === 'targets' ? 'edit' : saved.view);
      loadCombineUnits(saved.combineUnits);
      loadEdit(r.edit);
      loadFrame(r.frame ?? { axes: 'world', angleDegrees: 0 });
      loadProfile(r.profile ?? structuredClone(defaultProfileSnapshot));
      setManufacturing(r.manufacturing ?? { stepRegions: '', wallTaper: '' });
      setCopper(r.copper ?? []);
      copperOwners.current = new Map(saved.copperOwners);
      setDirections(r.directions ?? []);
      setPreset(r.preset);
      setFlashesOnly(r.flashesOnly);
      setAutomaticPairs(
        !!r.pairing || !(r.edit.kind === 'shape' && isDirectionalShape(r.edit.shape)),
      );
      setSavedPairing(r.pairing);
      setFacing(r.pairing?.facing ?? 'inward');
      setAdjust(saved.adjust);
      // Restore parameters, but new edits always act on the current selection.
      if (!saved.adjust && r.mode === 'resolved') {
        setTargets([...ids]);
        setIncluded([...ids]);
      }
    }
    return () => {
      const current = latestDraft.current;
      if (!current) return;
      drafts.delete(current.id);
      drafts.set(current.id, current.value);
      while (drafts.size > 12) {
        const oldest = drafts.keys().next().value;
        if (oldest) drafts.delete(oldest);
      }
    };
  }, []);
  const visiblePage = Math.min(page, Math.max(0, Math.ceil(targets.length / 100) - 1));
  return (
    <section
      className={`${styles.panel} ${workspace.workspace}`}
      aria-label="Stencil aperture modifications"
    >
      <header className={workspace.header}>
        {blocked && <p role="alert">{blocked}</p>}
        {sharedRadiusPads && <p role="alert">{radiusConflict}</p>}
        <div className={workspace.scope}>
          <Tooltip asChild description={adjust ? name : undefined}>
            <span>
              {adjust ? 'Adjust · ' : ''}
              {included.length} selected
              {!adjust && ` · ${mode === 'flashes' ? 'Source flashes' : 'Resolved openings'}`}
            </span>
          </Tooltip>
          {adjust && (
            <button
              type="button"
              aria-label="Cancel aperture adjustment"
              onClick={() => {
                setAdjust(null);
                setTargets([]);
                setIncluded([]);
              }}
            >
              Cancel
            </button>
          )}
        </div>
        <nav className={workspace.tabs} aria-label="Stencil workspace">
          {['edit', 'presets', 'rules'].map((tab) => (
            <button
              type="button"
              key={tab}
              aria-pressed={view === tab}
              onClick={() => rememberView(tab)}
            >
              {tab[0]?.toUpperCase()}
              {tab.slice(1)}
            </button>
          ))}
          <select
            aria-label="Stencil settings and review"
            value={['edit', 'presets', 'rules'].includes(view) ? '' : view}
            onChange={(e) => e.target.value && rememberView(e.target.value)}
          >
            <option value="">Settings</option>
            <option value="orientation">Shape settings</option>
            <option value="copper">Copper references</option>
            <option value="profile">Process profile</option>
            <option value="notes">Name and notes</option>
            <option value="review">Preview findings</option>
          </select>
        </nav>
      </header>
      <div className={workspace.body}>
        {!!candidates.length && (
          <section aria-label="Overlapping source flashes">
            <strong>Choose a source flash</strong>
            <p>Each source occurrence is independent, including covered or overlapping material.</p>
            {candidates.map((pick) => (
              <button
                key={pick.key}
                type="button"
                onMouseEnter={() => onCandidateHover?.(pick)}
                onMouseLeave={() => onCandidateHover?.(null)}
                onFocus={() => onCandidateHover?.(pick)}
                onBlur={() => onCandidateHover?.(null)}
                onClick={() => onCandidate?.(pick)}
              >
                {pick.label}
              </button>
            ))}
          </section>
        )}
        <div
          hidden={view !== 'edit'}
          data-stencil-view="edit"
          className={edit.kind === 'shape' ? workspace.shapeEditor : undefined}
        >
          <StencilModificationModes
            mode={edit.kind}
            onMode={(kind) => setEdit(modificationDefaults[kind])}
          />
          {edit.kind !== 'shape' && (
            <button type="button" onClick={() => setDrawingEditorOpen(true)}>
              {edit.kind === 'grid' ? 'Edit window panes…' : 'Edit drawing…'}
            </button>
          )}
          {edit.kind === 'shape' && (
            <>
              <StencilShapePicker
                shape={edit.shape}
                pairUnavailable={pairContext.error}
                rectangleUnavailable={pairContext.rectangleError}
                onShape={(shape) => {
                  (adjust ? setAutomaticPairs : rememberAutomaticPairs)(true);
                  // Keep the target when comparing shapes. Reset locks that the next outline cannot satisfy.
                  const coverage = shapeCoverage && {
                    shapeCoverage: {
                      ...shapeCoverage,
                      adjust: canLockShapeDimension(shape)
                        ? shapeCoverage.adjust
                        : ('proportional' as const),
                    },
                  };
                  if (isRadiusInvertedHomePlateShape(shape)) {
                    if (!radiusInverted) (adjust ? setFacing : rememberFacing)('inward');
                    setEdit({
                      ...(radiusInverted ? edit : modificationDefaults.shape),
                      shape,
                      ...coverage,
                      ...(reductionFirst !== undefined
                        ? { reductionFirstPercent: reductionFirst }
                        : {}),
                    });
                    return;
                  }
                  const { radiusInverted: _profileParameters, ...baseShape } = edit;
                  const next = isDirectionalShape(shape)
                    ? (['depth', 'mouth', 'split', 'radius'] as const).reduce(
                        (draft, key) => withMixedUnit(draft, key, 0),
                        baseShape,
                      )
                    : baseShape;
                  setEdit({
                    ...next,
                    shape,
                    ...coverage,
                    ...(shape === 'circle' ? { heightMm: edit.widthMm } : {}),
                    ...(isDirectionalShape(shape)
                      ? {
                          depth: 25,
                          mouth: 50,
                          parameterUnits: 'percent' as const,
                          splitGapMm: 0,
                          flipX: false,
                          directionConfirmed: false,
                          radiusMm: 0,
                        }
                      : {}),
                  });
                }}
              />
              <div className={workspace.pairs}>
                <StencilNumberInput
                  caption="Target coverage (%) — optional"
                  value={shapeCoverage?.percent}
                  onChange={(percent) => {
                    const { shapeCoverage: _coverage, ...manual } = edit;
                    setEdit(
                      Number.isNaN(percent)
                        ? manual
                        : {
                            ...manual,
                            shapeCoverage: {
                              percent,
                              adjust: coverageAdjustment ?? 'proportional',
                            },
                          },
                    );
                  }}
                />
                {shapeCoverage && (
                  <label>
                    Coverage adjustment
                    <select
                      value={coverageAdjustment}
                      onChange={(event) => {
                        const adjust = event.target.value as NonNullable<
                          ShapeEdit['shapeCoverage']
                        >['adjust'];
                        setEdit({
                          ...edit,
                          shapeCoverage: { ...shapeCoverage, adjust },
                        });
                      }}
                    >
                      <option value="proportional">Scale proportionally</option>
                      {canLockShapeDimension(edit.shape) && (
                        <>
                          <option value="keepWidth">Keep width · calculate height</option>
                          <option value="keepHeight">Keep height · calculate width</option>
                        </>
                      )}
                    </select>
                  </label>
                )}
              </div>
              {shapeCoverage && (
                <p>
                  Applied to each original opening’s material area.{' '}
                  {coverageAdjustment === 'proportional'
                    ? 'The whole shape scales about its anchor.'
                    : edit.shape === 'rounded'
                      ? 'The entered corner radius stays fixed.'
                      : null}{' '}
                  {included.length > 1 && 'Dimensions show the first included opening. '}
                  Clear the target to edit the starting dimensions.
                </p>
              )}
              <div className={workspace.pairs}>
                <label>
                  <Tooltip
                    asChild
                    description="Reduce the nominal aperture area before generating the replacement."
                  >
                    <input
                      type="checkbox"
                      disabled={!!shapeCoverage}
                      checked={!shapeCoverage && reductionFirst !== undefined}
                      onChange={(event) => {
                        const { reductionFirstPercent: _previous, ...shape } = edit;
                        setEdit(
                          event.target.checked
                            ? {
                                ...shape,
                                reductionFirstPercent: modificationDefaults.area.reductionPercent,
                              }
                            : shape,
                        );
                      }}
                    />
                  </Tooltip>
                  {shapeCoverage ? 'Reduction first (manual sizing)' : 'Reduction first'}
                </label>
                {!shapeCoverage && reductionFirst !== undefined && (
                  <StencilNumberInput
                    caption="Area reduction (%)"
                    value={reductionFirst}
                    onChange={(value) => setEdit({ ...edit, reductionFirstPercent: value })}
                  />
                )}
              </div>
              {usePairFrames && (
                <fieldset className={workspace.pairFacing} aria-label="Pair facing">
                  {(['inward', 'outward'] as const).map((value) => (
                    <button
                      type="button"
                      key={value}
                      aria-pressed={facing === value}
                      onClick={() => (adjust ? setFacing : rememberFacing)(value)}
                    >
                      {value === 'inward' ? 'Inward' : 'Outward'}
                    </button>
                  ))}
                  {canSelectAllPairs && (
                    <Tooltip
                      asChild
                      description="Propose non-overlapping pairs, preserving selected pairs; review alternatives in Matching"
                    >
                      <button type="button" onClick={() => selection?.selectNonOverlapping()}>
                        {selection?.pairReview?.overlaps
                          ? 'Select non-overlapping pairs'
                          : `Select all ${selection?.pairReview?.proposal.length ?? 0} pairs`}
                      </button>
                    </Tooltip>
                  )}
                  <span hidden={canSelectAllPairs}>
                    {pairing
                      ? `${pairing.pairs.length} ${pairing.pairs.length === 1 ? 'pair' : 'pairs'} · automatic axes`
                      : pairError}
                  </span>
                </fieldset>
              )}
              {radiusInverted && (
                <div className={workspace.pairs}>
                  {(
                    [
                      ['firstShoulderPercent', 'Shoulder 1 (%)'],
                      ['notchWidthPercent', 'Notch width (%)'],
                      ['secondShoulderPercent', 'Shoulder 2 (%)'],
                      ['insetPercent', 'Notch inset (%)'],
                    ] as const
                  ).map(([key, caption]) => (
                    <StencilNumberInput
                      key={key}
                      caption={caption}
                      value={profileParameters[key]}
                      onChange={(value) =>
                        setEdit({ ...edit, radiusInverted: { ...profileParameters, [key]: value } })
                      }
                    />
                  ))}
                </div>
              )}
              {(!radiusInverted || shapeCoverage) && (
                <div className={workspace.pairs}>
                  {shapeLength(
                    edit,
                    'width',
                    edit.shape === 'circle' ? 'Diameter' : 'Width',
                    'Shape width / diameter',
                  )}
                  {edit.shape !== 'circle' && shapeLength(edit, 'height', 'Height', 'Shape height')}
                </div>
              )}
              {edit.shape === 'rounded' && (
                <div className={workspace.pairs}>
                  {shapeLength(edit, 'radius', 'Corner radius', 'Corner radius')}
                </div>
              )}
              {directional && !radiusInverted && (
                <div className={workspace.pairs}>
                  {shapeLength(edit, 'depth', 'Depth', 'Shoulder / notch depth')}
                  {edit.shape !== 'crown' &&
                    shapeLength(edit, 'mouth', 'Mouth', 'Nose / notch mouth height')}
                </div>
              )}
              {edit.shape === 'library' && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      void loadLibrary()
                        .then((library) =>
                          setLibraryShapes(
                            library.entries.flatMap((entry) =>
                              entry.revisions
                                .filter((r) => r.id === entry.current)
                                .map((r) => ({ ...r, entryId: entry.id })),
                            ),
                          ),
                        )
                        .catch((error) => setStatus(String(error)))
                    }
                  >
                    Load custom library shapes
                  </button>
                  <label>
                    Library shape
                    <select
                      aria-label="Custom aperture library shape"
                      value={libraryShapes.find((r) => r.geometry === edit.pattern)?.id ?? ''}
                      onChange={(e) => {
                        const saved = libraryShapes.find((r) => r.id === e.target.value);
                        if (saved)
                          setEdit({
                            ...edit,
                            pattern: saved.geometry,
                            patternAnchor: saved.anchor,
                            patternPin: { entryId: saved.entryId, revisionId: saved.id },
                            fit: false,
                          });
                      }}
                    >
                      <option value="">Choose shape</option>
                      {libraryShapes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {edit.pattern && (
                    <p>
                      Embedded custom geometry: {edit.pattern.areaMm2.toFixed(4)} mm²; independent
                      of library changes.
                    </p>
                  )}
                  <label>
                    <input
                      type="checkbox"
                      checked={edit.fit ?? false}
                      onChange={(e) => setEdit({ ...edit, fit: e.target.checked })}
                    />
                    Fit custom shape to entered dimensions
                  </label>
                </>
              )}
            </>
          )}
        </div>
        <div hidden={view !== 'orientation'} data-stencil-view="orientation">
          <h4>Shape settings</h4>
          {radiusInverted ? (
            <p>
              {edit.kind === 'shape' && edit.shape === radiusInvertedHomePlateThreeArcShape
                ? 'One circular notch'
                : 'Two rounded notch corners'}{' '}
              · Edit face proportions and inset in Replace Shape
            </p>
          ) : (
            <p>
              Replacement uses the generated shape; original holes may be removed. Review topology.
            </p>
          )}
          {edit.kind === 'shape' && !radiusInverted && (
            <>
              {directional && (
                <>
                  <label>
                    Orientation
                    <select
                      aria-label="Directional orientation mode"
                      value={automaticPairs ? 'pairs' : 'manual'}
                      onChange={(e) =>
                        (adjust ? setAutomaticPairs : rememberAutomaticPairs)(
                          e.target.value === 'pairs',
                        )
                      }
                    >
                      <option value="pairs">Automatic pairs</option>
                      <option value="manual">Manual direction</option>
                    </select>
                  </label>
                  <div className={workspace.pairs}>
                    {shapeLength(
                      edit,
                      'radius',
                      'Directional corner radius',
                      'Directional corner radius',
                    )}
                    {shapeLength(edit, 'split', 'Split gap', 'Split gap')}
                  </div>

                  {!automaticPairs && (
                    <>
                      <label>
                        <input
                          type="checkbox"
                          checked={edit.flipX ?? false}
                          onChange={(e) => setEdit({ ...edit, flipX: e.target.checked })}
                        />
                        Flip directional end
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={edit.directionConfirmed ?? false}
                          onChange={(e) =>
                            setEdit({ ...edit, directionConfirmed: e.target.checked })
                          }
                        />
                        Directional end reviewed
                      </label>
                    </>
                  )}
                </>
              )}
              {(!directional || !automaticPairs) && (
                <>
                  {field('Shape rotation (degrees)', edit.rotationDegrees, (n) =>
                    setEdit({ ...edit, rotationDegrees: n }),
                  )}
                  <label>
                    Anchor
                    <select
                      aria-label="Shape anchor"
                      value={edit.anchor}
                      onChange={(e) =>
                        setEdit({ ...edit, anchor: e.target.value as ShapeEdit['anchor'] })
                      }
                    >
                      <option value="centre">Bounds centre</option>
                      <option value="origin">Source / frame origin</option>
                    </select>
                  </label>
                  <div className={workspace.pairs}>
                    {unitPair(edit, 'offsetX', {
                      labels: ['Shape offset X (mm)', 'Shape offset X (% of original width)'],
                      primary: edit.offset.x,
                      percent: false,
                      span: width,
                      write: (base, x) => ({ ...base, offset: { ...base.offset, x } }),
                    })}
                    {unitPair(edit, 'offsetY', {
                      labels: ['Shape offset Y (mm)', 'Shape offset Y (% of original height)'],
                      primary: edit.offset.y,
                      percent: false,
                      span: height,
                      write: (base, y) => ({ ...base, offset: { ...base.offset, y } }),
                    })}
                  </div>
                </>
              )}
            </>
          )}

          {!usePairFrames && (
            <>
              <label>
                Axes
                <select
                  aria-label="Aperture axes"
                  value={frame.axes}
                  onChange={(e) =>
                    setFrame({ ...frame, axes: e.target.value as ApertureFrame['axes'] })
                  }
                >
                  <option value="world">World X/Y</option>
                  <option value="local">Aperture local / explicit angle</option>
                </select>
              </label>
              {frame.axes === 'local' &&
                field('Local axes angle (degrees)', frame.angleDegrees, (n) =>
                  setFrame({ ...frame, angleDegrees: n }),
                )}
              <p>
                Local dimensions inherit source scale; world edge offsets always remain physical mm.
              </p>
            </>
          )}
          {directional && !usePairFrames && (
            <section>
              <h4>Per-target world directions</h4>
              <p>Overrides replace the shared rotation; empty uses the shared settings.</p>
              {included.slice(visiblePage * 100, visiblePage * 100 + 100).map((id) => (
                <StencilNumberInput
                  key={id}
                  caption={`Target ${id}`}
                  label={`Direction for stencil target ${id}`}
                  value={directions.find((d) => d.target === id)?.worldDegrees}
                  onChange={(value) =>
                    setDirections([
                      ...directions.filter((d) => d.target !== id),
                      ...(Number.isNaN(value) ? [] : [{ target: id, worldDegrees: value }]),
                    ])
                  }
                />
              ))}
            </section>
          )}
        </div>
        <div hidden={view !== 'copper'} data-stencil-view="copper">
          <h4>Copper references</h4>
          <StencilCopperFields
            layers={layers.filter((l) => l.id !== layer?.id)}
            targets={included}
            pairs={copper.filter((p) => included.includes(p.target))}
            onChange={(pairs, owner) => {
              setCopper(pairs);
              if (owner)
                for (const pair of pairs)
                  if (layers.find((l) => l.id === pair.layerId)?.geometry === owner)
                    copperOwners.current.set(pair.layerId, owner);
            }}
          />
          {staleCopper && (
            <p role="alert">
              Copper geometry changed; remove and review the reference pairing again.
            </p>
          )}
        </div>
        <div hidden={view !== 'presets'} data-stencil-view="presets">
          <StencilRecipeLibrary
            template={reusableTemplate}
            example={preview?.targetRows?.[0]?.output ?? preview?.inserted}
            before={preview?.targetRows?.[0]?.input}
            onUse={loadTemplate}
          />
          {preset && (
            <p>
              Based on saved recipe {preset.name} · revision {preset.revisionId}; current parameters
              are embedded in the project.
            </p>
          )}
        </div>
        <div hidden={view !== 'profile'} data-stencil-view="profile">
          <StencilProfileFields snapshot={profile} onChange={setProfile} />
        </div>
        <div hidden={view !== 'notes'} data-stencil-view="notes">
          <label>
            Operation name
            <input
              aria-label="Stencil modification name"
              value={name}
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <section>
            <h4>Manufacturing notes</h4>
            <label>
              Step-region thickness notes
              <textarea
                aria-label="Stencil step-region notes"
                maxLength={4000}
                value={manufacturing.stepRegions}
                onChange={(e) =>
                  setManufacturing({ ...manufacturing, stepRegions: e.target.value })
                }
              />
            </label>
            <label>
              Wall-taper notes
              <textarea
                aria-label="Stencil wall-taper notes"
                maxLength={4000}
                value={manufacturing.wallTaper}
                onChange={(e) => setManufacturing({ ...manufacturing, wallTaper: e.target.value })}
              />
            </label>
            <p>Recorded only. Geometry and analysis use a uniform foil with straight walls.</p>
          </section>
        </div>
        <div hidden={view !== 'review'} data-stencil-view="review">
          {preview && (
            <>
              <p>
                {messages.information.join(' ')} Target area{' '}
                {preview.removalMask.areaMm2.toFixed(4)} → {preview.inserted.areaMm2.toFixed(4)}{' '}
                mm²; {preview.inserted.components} openings, {preview.inserted.holes} holes.
              </p>
              {Number.isFinite(thickness) && thickness > 0 && thickness <= 10 && (
                <p>
                  Nominal volume {(preview.removalMask.areaMm2 * thickness).toFixed(4)} →{' '}
                  {(preview.inserted.areaMm2 * thickness).toFixed(4)} mm³ at {thickness.toFixed(3)}{' '}
                  mm. Straight walls; transferred paste is process-dependent.
                </p>
              )}
              {preview.segmentation && (
                <p>
                  Actual windows {preview.segmentation.windows}; minimum world-axis span{' '}
                  {preview.segmentation.minimumSpanMm?.toFixed(3) ?? 'unavailable'} mm;
                  inter-opening gap {preview.segmentation.minimumGapMm?.toFixed(3) ?? 'unavailable'}{' '}
                  mm
                  {preview.segmentation.complete ? '' : ' (measurement incomplete)'}.
                </p>
              )}
              {(edit.kind === 'grid' || edit.kind === 'panes' || edit.kind === 'shape') &&
                preview.targetRows?.map((row) => {
                  const pair = copper.find((p) => p.target === row.id);
                  return (
                    <p key={row.id}>
                      Target {row.id}: original opening coverage{' '}
                      {((100 * row.output.areaMm2) / row.input.areaMm2).toFixed(4)}%; copper
                      coverage{' '}
                      {pair
                        ? `${((100 * row.output.areaMm2) / pair.geometry.areaMm2).toFixed(4)}%`
                        : 'unavailable'}
                      .
                    </p>
                  );
                })}
              {preview.report && (
                <StencilReportPanel
                  openRequest={reportRequest}
                  onDismiss={() => setReportRequest(0)}
                  report={(currentPreview ?? preview).report ?? preview.report}
                  onFindings={onFit ? locateFindings : undefined}
                  onTarget={(id) => {
                    const row = preview.targetRows?.find((r) => r.id === id);
                    if (!row || !layer || !owner) return;
                    onFit?.(row.output);
                    onOverlay({
                      layerId: layer.id,
                      owner,
                      preview: { ...preview, geometry: row.output },
                      view: 'result',
                    });
                  }}
                />
              )}
              {preview.analysis && (
                <StencilAnalysisPanel
                  analysis={preview.analysis}
                  onFindings={onFit ? locateFindings : undefined}
                  onTarget={(id) => {
                    const row = preview.targetRows?.find((r) => r.id === id);
                    if (!row || !layer || !owner) return;
                    onFit?.(row.output);
                    onOverlay({
                      layerId: layer.id,
                      owner,
                      preview: { ...preview, geometry: row.output },
                      view: 'result',
                    });
                  }}
                />
              )}
              {messages.warnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
            </>
          )}
        </div>
        <div hidden={view !== 'rules'} data-stencil-view="rules">
          {layer && (
            <StencilRulesPanel
              active={active && view === 'rules'}
              footerHost={footerHost}
              operationRequest={operationRequest}
              layer={layer}
              mode={mode}
              template={recipe}
              targets={included}
              selection={selection}
              selectedGroups={
                radiusGroups
                  ? radiusGroups.groups.filter(
                      (group) => !group.some((id) => radiusGroups.shared.has(id)),
                    )
                  : selection?.result?.status === 'complete'
                    ? selection.matchedGroups
                    : undefined
              }
              editing={editing}
              onOverlay={onOverlay}
              onFit={onFit}
            />
          )}
        </div>
      </div>
      <footer className={workspace.footer}>
        <div ref={setFooterHost} hidden={view !== 'rules'} />
        {(edit.kind === 'grid' || edit.kind === 'panes' || edit.kind === 'shape') && (
          <Tooltip
            asChild
            description="Generated material as a percentage of the original opening area"
          >
            <p
              className={workspace.coverage}
              role="status"
              aria-label={
                edit.kind === 'shape' ? 'Actual replacement coverage' : 'Actual window coverage'
              }
            >
              <strong>
                Actual coverage {coverage ? `${coverage.value.originalPercent.toFixed(2)}%` : '—'}
              </strong>
              {coverage &&
                coverage.value.copperPercent !== null &&
                ` · Copper ${coverage.value.copperPercent.toFixed(2)}%`}
              {(coverage?.key !== physicalKey || staleCopper) &&
                (busy ? ' · Updating' : coverage ? ' · Previous preview' : '')}
            </p>
          </Tooltip>
        )}
        <div className={workspace.footerActions} hidden={view === 'rules'}>
          <p role="status" hidden={!!preview && status === 'Preview ready.'}>
            {pairError ||
              profileError ||
              shapeCoverageError ||
              reductionError ||
              status ||
              (included.length
                ? 'Editing the current selection.'
                : 'Select openings on the canvas to start.')}
          </p>
          {preview && (
            <Tooltip
              asChild
              description={`Checks finished: ${messages.warnings.length + (preview.analysis?.afterChecks.findings.length ?? 0)} findings; ${preview.analysis?.skipped.length ?? 0} unavailable`}
            >
              <button type="button" onClick={() => setReportRequest((value) => value + 1)}>
                Checks:{' '}
                {messages.warnings.length + (preview.analysis?.afterChecks.findings.length ?? 0)}
              </button>
            </Tooltip>
          )}
          {!radiusInverted && (
            <label>
              <Tooltip
                asChild
                description="Linked values use the first included opening for the displayed conversion."
              >
                <input
                  type="checkbox"
                  checked={combineUnits}
                  onChange={(e) => setCombineUnits(e.target.checked)}
                />
              </Tooltip>
              Add mm and %
            </label>
          )}
          <label>
            <input
              type="checkbox"
              checked={live || !!shapeCoverage}
              disabled={!!shapeCoverage}
              onChange={(e) => rememberLive(e.target.checked)}
            />
            Live preview
          </label>
          <button
            type="button"
            disabled={disabled || !included.length || !name.trim()}
            aria-label="Preview aperture modification"
            onClick={() => requestPreview.current()}
          >
            Preview
          </button>
          {busy && (
            <button
              type="button"
              onClick={() => {
                controller.current?.abort();
                setBusy(false);
                setLive(false);
                onOverlay(null);
                setStatus('Cancelled. Automatic preview paused.');
              }}
            >
              Cancel aperture preview
            </button>
          )}
          {preview && (
            <>
              {!!messages.warnings.length && (
                <label>
                  <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                  Accept aperture warnings
                </label>
              )}
              <button
                type="button"
                aria-label={adjust ? 'Apply aperture adjustment' : 'Apply aperture modification'}
                disabled={disabled || !name.trim() || (!!messages.warnings.length && !ack)}
                onClick={applyPreview}
              >
                Apply
              </button>
              {!showDrawingEditor && savePreviewPreset}
              {!showDrawingEditor && savePreviewShape}
              <button
                type="button"
                aria-label="Discard aperture preview"
                onClick={() => {
                  setLive(false);
                  setPreview(null);
                  onOverlay(null);
                }}
              >
                Discard
              </button>
              <div className={workspace.tabs}>
                {(['original', 'changes'] as const).map((display) => (
                  <button
                    type="button"
                    key={display}
                    onClick={() =>
                      display === 'original'
                        ? onOverlay(null)
                        : owner &&
                          layer &&
                          onOverlay({ layerId: layer.id, owner, preview, view: display })
                    }
                  >
                    {display === 'original' ? 'Original' : 'Changes'}
                  </button>
                ))}
                <button
                  type="button"
                  aria-label="Fit targets"
                  onClick={() => onFit?.(preview.removalMask)}
                >
                  Fit
                </button>
                <button
                  type="button"
                  aria-label="Show aperture result"
                  onClick={() =>
                    owner &&
                    layer &&
                    onOverlay({ layerId: layer.id, owner, preview, view: 'result' })
                  }
                >
                  Result
                </button>
              </div>
            </>
          )}
        </div>
      </footer>
      {showDrawingEditor && (
        <StencilDrawingDialog
          title={stencilModificationLabel(edit.kind)}
          onClose={() => setDrawingEditorOpen(false)}
          footer={
            <>
              <p
                className={gridDrawing.status}
                role="status"
                aria-label={
                  edit.kind === 'grid' || edit.kind === 'panes'
                    ? 'Window pane drawing status'
                    : 'Stencil drawing status'
                }
              >
                {showPlaceholder
                  ? (currentPlaceholder?.error ??
                    (drawingGeometry && sampleTarget
                      ? `${((100 * drawingGeometry.areaMm2) / sampleTarget.input.areaMm2).toFixed(2)}% of placeholder area`
                      : 'Calculating preview…'))
                  : blocked ||
                    (staleCopper && 'Review the changed copper reference.') ||
                    (drawingError?.key === key && drawingError.message) ||
                    (!included.length
                      ? 'Close the editor and select openings to preview.'
                      : applying
                        ? 'Applying stencil modification…'
                        : !editing?.onReplacement || editing.disabled
                          ? 'Artwork editing is unavailable.'
                          : !drawingSample || !sampleTarget
                            ? drawingResult
                              ? 'Updating · Showing the previous result.'
                              : 'Calculating preview…'
                            : `${included.length === 1 ? 'Selected opening' : `First of ${included.length} openings`} · ${((100 * drawingSample.areaMm2) / sampleTarget.input.areaMm2).toFixed(2)}% of original area${busy ? ' · Checking all targets…' : ''}`)}
              </p>
              <label className={gridDrawing.footerControl}>
                <input
                  type="checkbox"
                  checked={combineUnits}
                  onChange={(event) => setCombineUnits(event.target.checked)}
                />
                Add mm and %
              </label>
              {!!messages.warnings.length && (
                <label className={gridDrawing.footerControl}>
                  <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                  Accept aperture warnings
                </label>
              )}
              <button
                type="button"
                disabled={
                  showPlaceholder ||
                  !preview ||
                  !drawingSample ||
                  disabled ||
                  !name.trim() ||
                  (!!messages.warnings.length && !ack)
                }
                onClick={applyPreview}
              >
                {edit.kind === 'grid' || edit.kind === 'panes'
                  ? 'Apply window panes'
                  : 'Apply stencil modification'}
              </button>
              {!showPlaceholder && savePreviewPreset}
              {!showPlaceholder && savePreviewShape}
            </>
          }
        >
          {showPlaceholder && (
            <p className={gridDrawing.placeholderWarning} role="alert">
              No object selected. This is a placeholder aperture only.
            </p>
          )}
          {edit.kind === 'grid' ? (
            <StencilGridFields
              edit={edit}
              onChange={setEdit}
              combineUnits={combineUnits}
              target={sampleTarget}
              grid={sampleGrid}
              result={drawingGeometry}
              fitted={
                showPlaceholder
                  ? currentPlaceholder?.operand?.gridDimensions
                  : drawingSample
                    ? drawingResult?.gridDimensions
                    : undefined
              }
              previousResult={!showPlaceholder && !!drawingResult && !drawingSample}
            />
          ) : (
            <>
              <StencilApertureDrawing
                mode={edit.kind}
                target={sampleTarget}
                result={drawingGeometry}
                previous={!showPlaceholder && !!drawingResult && !drawingSample}
                boundaryChange={
                  edit.kind === 'offset'
                    ? mixedLength(edit.distanceMm, edit.mixedUnits?.distance, false, shortSide)
                    : 0
                }
                paneEdit={edit.kind === 'panes' ? edit : undefined}
                paneDimensions={paneDimensions}
                shortAxis={shortAxis}
              >
                {drawingFields(edit)}
              </StencilApertureDrawing>
              {edit.kind === 'panes' && (
                <div className={gridDrawing.coverage}>
                  <StencilNumberInput
                    caption="Target coverage (%) — optional"
                    value={edit.coveragePercent}
                    onChange={(value) => {
                      if (Number.isNaN(value)) {
                        const { coverageLock: _lock, ...manual } = edit;
                        setEdit({ ...manual, coveragePercent: null });
                      } else setEdit({ ...edit, coveragePercent: value });
                    }}
                  />
                  {edit.coveragePercent !== null && (
                    <label>
                      Coverage adjustment
                      <select
                        value={edit.coverageLock ?? 'scale'}
                        onChange={(event) => {
                          const { coverageLock: _lock, ...manual } = edit;
                          const lock = event.target.value;
                          setEdit(
                            lock === 'inset' || lock === 'bridge'
                              ? { ...manual, coverageLock: lock }
                              : manual,
                          );
                        }}
                      >
                        <option value="scale">Shrink panes uniformly</option>
                        <option value="inset" disabled={edit.columns === 1 && edit.rows === 1}>
                          Lock boundary inset
                        </option>
                        <option value="bridge">Lock bridge width</option>
                      </select>
                    </label>
                  )}
                  <p>
                    {edit.coverageLock
                      ? 'The automatic dimension is calculated for each opening.'
                      : 'Inputs set the initial dimensions. Result dimensions are measured along the grid axes.'}
                  </p>
                </div>
              )}
              {edit.kind === 'area' && combineUnits && (
                <div className={gridDrawing.coverage}>
                  <p>
                    The millimetre adjustment applies after area reduction and keeps the aspect
                    ratio.
                  </p>
                </div>
              )}
            </>
          )}
          {!!messages.warnings.length && (
            <details className={gridDrawing.warnings}>
              <summary>Preview warnings ({messages.warnings.length})</summary>
              <ul>
                {messages.warnings.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            </details>
          )}
        </StencilDrawingDialog>
      )}
    </section>
  );
}
