'use client';
import { type GeometryDocument, selectionItems } from '@gerber-studio/geometry';
import type { ArtworkReplacement, BoardLayer } from '@gerber-studio/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReplacementOverlay } from '../artwork/ReplacementPanel';
import { replacementInWorker } from '../artwork/replacement-worker';
import { defaultProfileSnapshot, type StencilProfileSnapshot } from '../artwork/stencil-analysis';
import { defaultGrid } from '../artwork/stencil-grid';
import {
  flashEligibility,
  pairDirections,
  type StencilModification,
  type StencilModificationPreview,
  stencilRecipe,
} from '../artwork/stencil-modifications';
import type { ApertureEdit, ApertureFrame, ShapeEdit } from '../artwork/stencil-shapes';
import type { StencilTemplate } from '../artwork/stencil-templates';
import type { ArtworkEditing } from '../artwork/types';
import { dcodeTargets } from '../library/dcodes';
import type { LibraryRevision } from '../library/model';
import { loadLibrary } from '../library/repository';
import { StencilAnalysisPanel } from './StencilAnalysisPanel';
import { StencilCopperFields } from './StencilCopperFields';
import { StencilGridFields } from './StencilGridFields';
import { StencilProfileFields } from './StencilProfileFields';
import { StencilRecipeLibrary } from './StencilRecipeLibrary';
import { StencilReportPanel } from './StencilReportPanel';
import { StencilRulesPanel } from './StencilRulesPanel';
import { StencilSection } from './StencilSection';
import workspace from './StencilWorkspace.module.css';
import { stencilPreviewMessages } from './stencil-preview-messages';
import styles from './ToolsPanel.module.css';
import type { PatternSelection } from './usePatternSelection';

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
    adjust: ArtworkReplacement<GeometryDocument> | null;
  }
>();
// Reviewed indices/IDs belong to an immutable input snapshot; live selection never silently rebinds them.
export function StencilModificationPanel({
  layer,
  ids,
  editing,
  onOverlay,
  selection,
  layers = [],
  onFit,
  templateRequest,
  legacy,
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
  legacy?: import('react').ReactNode;
  layer: BoardLayer<GeometryDocument> | undefined;
  ids: readonly string[];
  editing: ArtworkEditing | undefined;
  onOverlay: (overlay: ReplacementOverlay | null) => void;
  selection?: PatternSelection | undefined;
  layers?: readonly BoardLayer<GeometryDocument>[] | undefined;
  onFit?: ((geometry: GeometryDocument) => void) | undefined;
  templateRequest?:
    | { template: StencilTemplate; pin: { entryId: string; revisionId: string; name: string } }
    | null
    | undefined;
}) {
  const [footerHost, setFooterHost] = useState<HTMLDivElement | null>(null);
  const [live, setLive] = useState(true);
  const [view, setView] = useState('edit');
  const [manufacturing, setManufacturing] = useState({ stepRegions: '', wallTaper: '' });
  const [mode, setMode] = useState<'resolved' | 'flashes'>('resolved');
  const [definition, setDefinition] = useState('');
  const [targets, setTargets] = useState<readonly string[]>([]),
    [included, setIncluded] = useState<readonly string[]>([]);
  const [page, setPage] = useState(0),
    [name, setName] = useState('Stencil modification');
  const [copper, setCopper] = useState<NonNullable<StencilModification['copper']>>([]);
  const copperOwners = useRef(new Map<string, GeometryDocument>());
  const [preset, setPreset] = useState<StencilModification['preset']>();
  const [edit, setEdit] = useState<ApertureEdit>({ kind: 'offset', distanceMm: -0.05 });
  const [directions, setDirections] = useState<NonNullable<StencilModification['directions']>>([]);
  const [pairAxis, setPairAxis] = useState(0),
    [pairReviewed, setPairReviewed] = useState(false);
  const [profile, setProfile] = useState<StencilProfileSnapshot>(() =>
    structuredClone(defaultProfileSnapshot),
  );
  const thickness = profile.limits.thicknessMm ?? 0.1;
  const [frame, setFrame] = useState<ApertureFrame>({ axes: 'world', angleDegrees: 0 });
  const [libraryShapes, setLibraryShapes] = useState<
    readonly (LibraryRevision & { entryId: string })[]
  >([]);
  const [flashesOnly, setFlashesOnly] = useState(false);
  const [adjust, setAdjust] = useState<ArtworkReplacement<GeometryDocument> | null>(null);
  const [preview, setPreview] = useState<StencilModificationPreview | null>(null);
  const [busy, setBusy] = useState(false),
    [applying, setApplying] = useState(false),
    [ack, setAck] = useState(false),
    [status, setStatus] = useState('');
  const loadTemplate = (
    template: StencilTemplate,
    pin: NonNullable<StencilModification['preset']>,
  ) => {
    setView('edit');
    const copy = structuredClone(template);
    setEdit(
      copy.edit.kind === 'shape' && ['home', 'crown', 'v', 'u'].includes(copy.edit.shape)
        ? { ...copy.edit, directionConfirmed: false }
        : copy.edit,
    );
    setFrame(copy.frame);
    setProfile(copy.profile);
    setPreset(pin);
    setDirections([]);
    setCopper([]);
    copperOwners.current.clear();
    setStatus(
      'Template copied. Review current targets, orientation and copper pairing before preview.',
    );
  };
  // A requested Library revision is copied once; later local library changes cannot alter this draft.
  // biome-ignore lint/correctness/useExhaustiveDependencies: request identity alone owns this explicit copy action.
  useEffect(() => {
    if (templateRequest) loadTemplate(templateRequest.template, templateRequest.pin);
  }, [templateRequest]);
  const controller = useRef<AbortController | null>(null);
  const owner = layer?.geometry;
  const input =
    adjust?.inputGeometry ??
    (mode === 'flashes' ? (layer?.artworkReplacementBase ?? owner) : owner);
  const definitions = useMemo(() => (input ? dcodeTargets(input) : []), [input]);
  const items = useMemo(() => (input ? selectionItems(input) : []), [input]);
  const selectedDefinition = definitions.find((t) => t.key === definition) ?? definitions[0];
  const blocked = mode === 'flashes' && layer && !adjust ? flashEligibility(layer) : null;
  const operations = layer?.artworkReplacements ?? [];
  const stencilOperations = operations.filter((op) => !!stencilRecipe(op));
  const recipe: StencilModification = {
    version: 1,
    mode,
    targets: included,
    flashesOnly,
    edit,
    profile,
    manufacturing,
    ...(preset ? { preset } : {}),
    frame,
    ...(copper.some((p) => included.includes(p.target))
      ? { copper: copper.filter((p) => included.includes(p.target)) }
      : {}),
    ...(directions.some((d) => included.includes(d.target))
      ? { directions: directions.filter((d) => included.includes(d.target)) }
      : {}),
  };
  // Physical edits invalidate material; process profile changes reuse material in the feedback Worker.
  const {
    profile: _profile,
    manufacturing: _manufacturing,
    preset: _preset,
    ...physicalRecipe
  } = recipe;
  const physicalKey = JSON.stringify([physicalRecipe, adjust?.id]);
  const key = JSON.stringify([physicalKey, profile]);
  const cached = useRef<{
    owner: GeometryDocument;
    input: GeometryDocument;
    key: string;
    result: StencilModificationPreview;
  } | null>(null);
  const requestPreview = useRef<() => void>(() => {});
  const publication = useRef('');
  publication.current = key;
  // Capture cancellation before debounce: a late result can never enable Apply for newer settings.
  // biome-ignore lint/correctness/useExhaustiveDependencies: serialised settings and immutable owner own the request.
  useEffect(() => {
    controller.current?.abort();
    setBusy(false);
    setPreview(null);
    setAck(false);
    onOverlay(null);
    const timer =
      live && active && included.length && editing?.onReplacement && !editing.disabled
        ? setTimeout(() => requestPreview.current(), 350)
        : null;
    return () => {
      if (timer) clearTimeout(timer);
      controller.current?.abort();
      onOverlay(null);
    };
  }, [key, owner, input, live, active, editing?.disabled, onOverlay]);
  const selectionKey = JSON.stringify(ids);
  const priorSelection = useRef(selectionKey);
  const priorOwner = useRef(owner);
  // biome-ignore lint/correctness/useExhaustiveDependencies: live selection invalidates new drafts; saved adjustments retain their input snapshot.
  useEffect(() => {
    const changed = priorSelection.current !== selectionKey || priorOwner.current !== owner;
    priorSelection.current = selectionKey;
    priorOwner.current = owner;
    if (!adjust && changed) {
      setTargets([]);
      setIncluded([]);
    }
  }, [selectionKey, owner]);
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
    setPairReviewed(false);
    setStatus('Targets reviewed. Exclude unwanted occurrences.');
  };
  const staleCopper = copper.some((p) => {
    const owner = copperOwners.current.get(p.layerId);
    return owner && layers.find((l) => l.id === p.layerId)?.geometry !== owner;
  });
  const disabled =
    !owner ||
    !input ||
    !!blocked ||
    staleCopper ||
    !editing?.onReplacement ||
    editing.disabled ||
    busy ||
    applying;
  const field = (label: string, value: number, set: (n: number) => void) => (
    <label>
      {label}
      <input
        aria-label={label}
        type="number"
        step="any"
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => set(e.target.value === '' ? Number.NaN : Number(e.target.value))}
      />
    </label>
  );
  const defaultShape: ShapeEdit = {
    kind: 'shape',
    shape: 'rectangle',
    widthMm: 4,
    heightMm: 2,
    radiusMm: 0.25,
    rotationDegrees: 0,
    anchor: 'centre',
    offset: { x: 0, y: 0 },
  };
  requestPreview.current = () => {
    if (
      !layer ||
      !owner ||
      !input ||
      blocked ||
      staleCopper ||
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
    setAck(false);
    onOverlay(null);
    setStatus('Calculating aperture preview…');
    const reuse = cached.current;
    const reportContext = {
      source: layer.sourceName,
      layerId: layer.id,
      layerName: layer.displayName,
    };
    void replacementInWorker(
      reuse && reuse.owner === owner && reuse.input === input && reuse.key === physicalKey
        ? { kind: 'stencilFeedback', current: owner, preview: reuse.result, recipe, reportContext }
        : {
            kind: 'stencilModification',
            reportContext: {
              source: layer.sourceName,
              layerId: layer.id,
              layerName: layer.displayName,
            },
            current: owner,
            input,
            baseline: layer.artworkReplacementBase ?? owner,
            operations,
            recipe,
            adjustId: adjust?.id ?? null,
          },
      task.signal,
    )
      .then((result) => {
        if (
          task.signal.aborted ||
          controller.current !== task ||
          publication.current !== requestKey
        )
          return;
        cached.current = { owner, input, key: physicalKey, result };
        setPreview(result);
        setStatus('Preview ready.');
        onOverlay({ layerId: layer.id, owner, preview: result, view: 'changes' });
      })
      .catch((error) => {
        if (!task.signal.aborted) setStatus(String(error));
      })
      .finally(() => {
        if (controller.current === task) setBusy(false);
      });
  };
  const messages =
    preview && owner
      ? stencilPreviewMessages(owner, preview, recipe)
      : { warnings: [], information: [] };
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
        ...(preview.report ? { report: { ...preview.report, manufacturing } } : {}),
      }
    : null;
  const loadOperation = (op: ArtworkReplacement<GeometryDocument>) => {
    const saved = stencilRecipe(op);
    if (!saved) return;
    setView('edit');
    setAdjust(op);
    setMode(saved.mode);
    setTargets(saved.targets);
    setIncluded(saved.targets);
    setFlashesOnly(saved.flashesOnly);
    setName(op.name);
    setEdit(saved.edit);
    setProfile(saved.profile ?? structuredClone(defaultProfileSnapshot));
    setPreset(saved.preset);
    setManufacturing(saved.manufacturing ?? { stepRegions: '', wallTaper: '' });
    setDirections(saved.directions ?? []);
    setCopper(saved.copper ?? []);
    copperOwners.current.clear();
    setPairReviewed(false);
    setFrame(saved.frame ?? { axes: 'world', angleDegrees: 0 });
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
        adjust,
      },
    };
  // Remounting for another layer restores parameters, never a preview or an acknowledgement.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the layer-keyed component restores a session draft only once.
  useEffect(() => {
    const saved = layer ? drafts.get(layer.id) : null;
    if (saved && saved.owner === owner && !operationRequest && targetRequest?.owner !== owner) {
      const r = saved.recipe;
      setMode(r.mode);
      setTargets(saved.targets);
      setIncluded(r.targets);
      setName(saved.name);
      setView(saved.view);
      setEdit(r.edit);
      setFrame(r.frame ?? { axes: 'world', angleDegrees: 0 });
      setProfile(r.profile ?? structuredClone(defaultProfileSnapshot));
      setManufacturing(r.manufacturing ?? { stepRegions: '', wallTaper: '' });
      setCopper(r.copper ?? []);
      copperOwners.current = new Map(saved.copperOwners);
      setDirections(r.directions ?? []);
      setPreset(r.preset);
      setFlashesOnly(r.flashesOnly);
      setAdjust(saved.adjust);
      priorSelection.current = selectionKey;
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
        <strong>{adjust ? 'Adjust stencil operation' : 'Modify apertures'}</strong>
        <div className={workspace.scope}>
          <span>
            {included.length} / {targets.length} targets ·{' '}
            {mode === 'flashes' ? 'Source flashes' : 'Resolved openings'}
          </span>
          <button type="button" onClick={() => setView('targets')}>
            Change targets
          </button>
        </div>
        <nav className={workspace.tabs} aria-label="Stencil workspace">
          {['edit', 'targets', 'presets', 'rules'].map((tab) => (
            <button
              type="button"
              key={tab}
              aria-pressed={view === tab}
              onClick={() => setView(tab)}
            >
              {tab[0]?.toUpperCase()}
              {tab.slice(1)}
            </button>
          ))}
          <select
            aria-label="More stencil tools"
            value={['edit', 'targets', 'presets', 'rules'].includes(view) ? '' : view}
            onChange={(e) => e.target.value && setView(e.target.value)}
          >
            <option value="">More…</option>
            <option value="profile">Process profile</option>
            <option value="notes">Name and notes</option>
            <option value="operations">Operations</option>
            <option value="review">Preview findings</option>
            <option value="legacy">Compatibility tools</option>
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
        <div hidden={view !== 'edit'} data-stencil-view="edit">
          <label>
            Modification
            <select
              aria-label="Aperture modification"
              value={edit.kind}
              onChange={(e) =>
                setEdit(
                  e.target.value === 'grid'
                    ? defaultGrid
                    : e.target.value === 'shape'
                      ? defaultShape
                      : e.target.value === 'target'
                        ? { kind: 'target', widthMm: 4, heightMm: 2 }
                        : e.target.value === 'offset'
                          ? { kind: 'offset', distanceMm: -0.05 }
                          : e.target.value === 'area'
                            ? { kind: 'area', reductionPercent: 10 }
                            : { kind: 'dimensions', widthPercent: 90, heightPercent: 90 },
                )
              }
            >
              <option value="offset">Edge offset</option>
              <option value="dimensions">Retained dimensions</option>
              <option value="area">Area reduction</option>
              <option value="grid">Advanced window panes</option>
              <option value="target">Target dimensions</option>
              <option value="shape">Replace shape</option>
            </select>
          </label>
          {edit.kind === 'offset' ? (
            field('Modification offset (world mm)', edit.distanceMm, (n) =>
              setEdit({ ...edit, distanceMm: n }),
            )
          ) : edit.kind === 'area' ? (
            field('Modification area reduction (%)', edit.reductionPercent, (n) =>
              setEdit({ ...edit, reductionPercent: n }),
            )
          ) : edit.kind === 'dimensions' ? (
            <>
              {field('Modification retained width (%)', edit.widthPercent, (n) =>
                setEdit({ ...edit, widthPercent: n }),
              )}
              {field('Modification retained height (%)', edit.heightPercent, (n) =>
                setEdit({ ...edit, heightPercent: n }),
              )}
              <p>Selected axes; each target retains its bounds centre.</p>
            </>
          ) : null}
          {edit.kind === 'grid' && <StencilGridFields edit={edit} onChange={setEdit} />}
          {edit.kind === 'target' && (
            <>
              {field('Target width (mm)', edit.widthMm, (n) => setEdit({ ...edit, widthMm: n }))}
              {field('Target height (mm)', edit.heightMm, (n) => setEdit({ ...edit, heightMm: n }))}
            </>
          )}
          {edit.kind === 'shape' && (
            <>
              <label>
                Shape
                <select
                  aria-label="Aperture shape"
                  value={edit.shape}
                  onChange={(e) =>
                    setEdit({
                      ...edit,
                      shape: e.target.value as ShapeEdit['shape'],
                      ...(e.target.value === 'circle' ? { heightMm: edit.widthMm } : {}),
                      ...(['home', 'crown', 'v', 'u'].includes(e.target.value)
                        ? {
                            depth: 1,
                            mouth: 1,
                            parameterUnits: 'mm' as const,
                            splitGapMm: 0,
                            flipX: false,
                            directionConfirmed: false,
                            radiusMm: 0,
                          }
                        : {}),
                    })
                  }
                >
                  <option value="rectangle">Rectangle</option>
                  <option value="circle">Circle</option>
                  <option value="rounded">Rounded rectangle</option>
                  <option value="obround">Obround</option>
                  <option value="library">Custom library shape</option>
                  <option value="home">Home plate · truncated nose</option>
                  <option value="crown">Crown · full triangular notch</option>
                  <option value="v">V homebase · notch with shoulders</option>
                  <option value="u">U · rectangular notch</option>
                </select>
              </label>
              {field('Shape width / diameter (mm)', edit.widthMm, (n) =>
                setEdit({
                  ...edit,
                  widthMm: n,
                  ...(edit.shape === 'circle' ? { heightMm: n } : {}),
                }),
              )}
              {edit.shape !== 'circle' &&
                field('Shape height (mm)', edit.heightMm, (n) => setEdit({ ...edit, heightMm: n }))}
              {edit.shape === 'rounded' &&
                field('Corner radius (mm)', edit.radiusMm, (n) =>
                  setEdit({ ...edit, radiusMm: n }),
                )}
              {['home', 'crown', 'v', 'u'].includes(edit.shape) && (
                <>
                  <p>
                    Directional end is +X before flip/rotation. Crown uses a full-height notch; V
                    retains shoulders.
                  </p>
                  <label>
                    Depth/mouth units
                    <select
                      aria-label="Directional parameter units"
                      value={edit.parameterUnits ?? 'mm'}
                      onChange={(e) =>
                        setEdit({ ...edit, parameterUnits: e.target.value as 'mm' | 'percent' })
                      }
                    >
                      <option value="mm">mm</option>
                      <option value="percent">% of width / height</option>
                    </select>
                  </label>
                  {field('Shoulder / notch depth', edit.depth ?? 1, (n) =>
                    setEdit({ ...edit, depth: n }),
                  )}
                  {edit.shape !== 'crown' &&
                    field('Nose / notch mouth height', edit.mouth ?? 1, (n) =>
                      setEdit({ ...edit, mouth: n }),
                    )}
                  {field('Directional corner radius (mm)', edit.radiusMm, (n) =>
                    setEdit({ ...edit, radiusMm: n }),
                  )}
                  {field('Split gap (mm; 0 disables)', edit.splitGapMm ?? 0, (n) =>
                    setEdit({ ...edit, splitGapMm: n }),
                  )}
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
                      onChange={(e) => setEdit({ ...edit, directionConfirmed: e.target.checked })}
                    />
                    Directional end reviewed
                  </label>
                  {field('Pair axis (world degrees)', pairAxis, (n) => {
                    setPairAxis(n);
                    setPairReviewed(false);
                  })}
                  <label>
                    <input
                      type="checkbox"
                      checked={pairReviewed}
                      onChange={(e) => setPairReviewed(e.target.checked)}
                    />
                    Pair axis reviewed
                  </label>
                  {([false, true] as const).map((out) => (
                    <button
                      key={String(out)}
                      type="button"
                      disabled={!pairReviewed || included.length !== 2 || disabled}
                      onClick={() => {
                        try {
                          if (!input) return;
                          setDirections(pairDirections(input, recipe, pairAxis, out));
                          setEdit({ ...edit, directionConfirmed: true });
                          setStatus('Pair directions assigned; review the overlay.');
                        } catch (error) {
                          setStatus(String(error));
                        }
                      }}
                    >
                      {out ? 'Face pair outward' : 'Face pair inward'}
                    </button>
                  ))}
                  <details>
                    <summary>Per-target world directions</summary>
                    <p>Overrides replace the shared rotation; empty uses the shared settings.</p>
                    {included.slice(visiblePage * 100, visiblePage * 100 + 100).map((id) => (
                      <label key={id}>
                        Target {id}
                        <input
                          aria-label={`Direction for stencil target ${id}`}
                          type="number"
                          step="any"
                          value={directions.find((d) => d.target === id)?.worldDegrees ?? ''}
                          onChange={(e) =>
                            setDirections([
                              ...directions.filter((d) => d.target !== id),
                              ...(e.target.value === ''
                                ? []
                                : [{ target: id, worldDegrees: Number(e.target.value) }]),
                            ])
                          }
                        />
                      </label>
                    ))}
                  </details>
                  <button type="button" onClick={() => setDirections([])}>
                    Clear target direction overrides
                  </button>
                </>
              )}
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
              {field('Shape offset X (mm)', edit.offset.x, (n) =>
                setEdit({ ...edit, offset: { ...edit.offset, x: n } }),
              )}
              {field('Shape offset Y (mm)', edit.offset.y, (n) =>
                setEdit({ ...edit, offset: { ...edit.offset, y: n } }),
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
              <p>
                Replacement uses the generated shape; original holes may be removed. Review
                topology.
              </p>
            </>
          )}
          <StencilSection title="Axes and orientation" storageKey="axes">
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
          </StencilSection>
        </div>
        <div hidden={view !== 'targets'} data-stencil-view="targets">
          <label>
            Targets
            <select
              aria-label="Stencil target mode"
              value={mode}
              disabled={!!adjust}
              onChange={(e) => {
                setMode(e.target.value as typeof mode);
                setTargets([]);
                setIncluded([]);
              }}
            >
              <option value="resolved">Resolved openings</option>
              <option value="flashes">Source flashes</option>
            </select>
          </label>
          {blocked && <p role="alert">{blocked}</p>}
          {mode === 'flashes' ? (
            <>
              <label>
                Definition
                <select
                  aria-label="Stencil aperture definition"
                  value={selectedDefinition?.key ?? ''}
                  disabled={!!adjust}
                  onChange={(e) => {
                    setDefinition(e.target.value);
                    setTargets([]);
                    setIncluded([]);
                  }}
                >
                  {definitions.map((t) => (
                    <option key={t.key} value={t.key}>
                      D{t.aperture} · {t.definition.template} · {t.indices.length} flashes · {t.key}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                {selectedDefinition?.unsupported ?? 0} draw/block uses excluded. Occurrences use
                source indices and world-mm origins.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={flashesOnly}
                  onChange={(e) => setFlashesOnly(e.target.checked)}
                />
                Explicitly modify flashes only
              </label>
              <button
                type="button"
                disabled={disabled || !!adjust}
                onClick={() => review(selectedDefinition?.indices.map(String) ?? [])}
              >
                Review matching definition flashes
              </button>
            </>
          ) : (
            <>
              <p>
                Complete connected openings with holes. Geometry matching is separate from
                definition matching.
              </p>
              <button type="button" disabled={disabled || !!adjust} onClick={() => review(ids)}>
                Review selected openings
              </button>
              <button
                type="button"
                disabled={disabled || !!adjust || selection?.result?.status !== 'complete'}
                onClick={() => review(selection?.result?.matches.flatMap((m) => m.itemIds) ?? [])}
              >
                Review geometry matches
              </button>
              {selection?.result?.status === 'incomplete' && (
                <p>Matching is incomplete; finish a complete search first.</p>
              )}
            </>
          )}
          {!!targets.length && (
            <>
              <p>
                {included.length} / {targets.length} included targets.
              </p>
              <button type="button" onClick={() => setIncluded(targets)}>
                Include all targets
              </button>
              <button type="button" onClick={() => setIncluded([])}>
                Exclude all targets
              </button>
              <table>
                <thead>
                  <tr>
                    <th>Use</th>
                    <th>Target</th>
                    <th>Origin / centre (mm)</th>
                  </tr>
                </thead>
                <tbody>
                  {targets.slice(visiblePage * 100, visiblePage * 100 + 100).map((id) => {
                    const item = items.find((i) => i.id === id);
                    const origin =
                      mode === 'flashes'
                        ? input?.sourceOperations?.[Number(id)]?.metadata.flash?.origin
                        : item
                          ? {
                              x: (item.bounds.min.x + item.bounds.max.x) / 2,
                              y: (item.bounds.min.y + item.bounds.max.y) / 2,
                            }
                          : null;
                    return (
                      <tr key={id}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Include stencil target ${id}`}
                            checked={included.includes(id)}
                            onChange={(e) =>
                              setIncluded(
                                e.target.checked
                                  ? [...included, id]
                                  : included.filter((t) => t !== id),
                              )
                            }
                          />
                        </td>
                        <td>
                          {mode === 'flashes'
                            ? `Flash ${id} · ${input?.sourceOperations?.[Number(id)]?.polarity}`
                            : id}
                        </td>
                        <td>
                          {origin
                            ? `${origin.x.toFixed(3)}, ${origin.y.toFixed(3)}`
                            : 'Unavailable'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <button
                type="button"
                disabled={!visiblePage}
                onClick={() => setPage(visiblePage - 1)}
              >
                Previous targets
              </button>
              <span> Page {visiblePage + 1} </span>
              <button
                type="button"
                disabled={(visiblePage + 1) * 100 >= targets.length}
                onClick={() => setPage(visiblePage + 1)}
              >
                Next targets
              </button>
            </>
          )}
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
            template={{
              version: 1,
              edit,
              frame,
              profile,
              customer: '',
              family: '',
              ...(edit.kind === 'shape' && edit.patternPin
                ? { customRevision: edit.patternPin }
                : {}),
            }}
            example={preview?.inserted}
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
          {field('Preview foil thickness (mm)', thickness, (thicknessMm) =>
            setProfile({
              ...profile,
              revision: profile.revision + 1,
              limits: { ...profile.limits, thicknessMm },
            }),
          )}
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
          <details>
            <summary>Manufacturing notes</summary>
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
          </details>
        </div>
        <div hidden={view !== 'operations'} data-stencil-view="operations">
          {!!stencilOperations.length && (
            <details open>
              <summary>Stencil operations</summary>
              {stencilOperations.map((op) => (
                <div key={op.id}>
                  <label>
                    <input
                      type="checkbox"
                      aria-label={`Enable stencil ${op.name}`}
                      disabled={editing?.disabled || busy || applying || !owner}
                      checked={op.enabled}
                      onChange={() => editing?.onReplacementToggle?.(layer?.id ?? '', op.id)}
                    />
                    {op.name}
                  </label>
                  <button
                    type="button"
                    disabled={editing?.disabled || busy || applying || !owner}
                    onClick={() => {
                      loadOperation(op);
                    }}
                  >
                    Adjust {op.name}
                  </button>
                </div>
              ))}
            </details>
          )}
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
                  {(preview.inserted.areaMm2 * thickness).toFixed(4)} mm³ at {thickness} mm.
                  Straight walls; transferred paste is process-dependent.
                </p>
              )}
              {preview.segmentation && (
                <p>
                  Actual windows {preview.segmentation.windows}; minimum world-axis span{' '}
                  {preview.segmentation.minimumSpanMm?.toFixed(4) ?? 'unavailable'} mm;
                  inter-opening gap {preview.segmentation.minimumGapMm?.toFixed(4) ?? 'unavailable'}{' '}
                  mm
                  {preview.segmentation.complete ? '' : ' (measurement incomplete)'}.
                </p>
              )}
              {edit.kind === 'grid' &&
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
                  report={(currentPreview ?? preview).report ?? preview.report}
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
              editing={editing}
              onOverlay={onOverlay}
              onFit={onFit}
            />
          )}
        </div>
        <div hidden={view !== 'legacy'} data-stencil-view="legacy">
          {legacy}{' '}
        </div>
      </div>
      <footer className={workspace.footer}>
        <div ref={setFooterHost} hidden={view !== 'rules'} />
        <div className={workspace.footerActions} hidden={view === 'rules'}>
          <label>
            <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} />
            Live preview
          </label>
          <p role="status">{status || 'Choose targets to start.'}</p>
          {preview && (
            <button type="button" onClick={() => setView('review')}>
              Checks finished ·{' '}
              {messages.warnings.length + (preview.analysis?.afterChecks.findings.length ?? 0)}{' '}
              findings · {preview.analysis?.skipped.length ?? 0} unavailable
            </button>
          )}
          <button
            type="button"
            disabled={disabled || !included.length || !name.trim()}
            onClick={() => requestPreview.current()}
          >
            Preview aperture modification
          </button>
          {busy && (
            <button
              type="button"
              onClick={() => {
                controller.current?.abort();
                setBusy(false);
                setLive(false);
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
                disabled={disabled || (!!messages.warnings.length && !ack)}
                onClick={() => {
                  if (!layer || !owner || !editing?.onReplacement) return;
                  setApplying(true);
                  void editing
                    .onReplacement(
                      layer.id,
                      owner,
                      {
                        ...(currentPreview ?? preview).operation,
                        id: adjust?.id ?? crypto.randomUUID(),
                        name: name.trim(),
                      },
                      adjust?.id,
                    )
                    .then((ok) => {
                      setStatus(
                        ok
                          ? 'Aperture modification applied.'
                          : 'Preview is stale or editing is busy.',
                      );
                      if (ok) {
                        setPreview(null);
                        setAdjust(null);
                        setTargets([]);
                        setIncluded([]);
                        onOverlay(null);
                      }
                    })
                    .catch((error) => setStatus(String(error)))
                    .finally(() => setApplying(false));
                }}
              >
                {adjust ? 'Apply aperture adjustment' : 'Apply aperture modification'}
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
                <button type="button" onClick={() => onFit?.(preview.removalMask)}>
                  Fit targets
                </button>
              </div>
              <button
                type="button"
                onClick={() =>
                  owner && layer && onOverlay({ layerId: layer.id, owner, preview, view: 'result' })
                }
              >
                Show aperture result
              </button>
              <button
                type="button"
                onClick={() => {
                  setLive(false);
                  setPreview(null);
                  onOverlay(null);
                }}
              >
                Discard aperture preview
              </button>
            </>
          )}
          {adjust && (
            <button
              type="button"
              onClick={() => {
                setAdjust(null);
                setTargets([]);
                setIncluded([]);
              }}
            >
              Cancel aperture adjustment
            </button>
          )}
        </div>
      </footer>
    </section>
  );
}
