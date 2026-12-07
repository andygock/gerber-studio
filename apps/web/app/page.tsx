'use client';

import { type DxfOptions, exportDxfLayers } from '@gerber-studio/exporter-dxf';
import type { SvgOptions } from '@gerber-studio/exporter-svg';
import {
  freezeGeometry,
  type GeometryDocument,
  type ProcessingProgress,
  selectionItems,
  unionBounds,
} from '@gerber-studio/geometry';
import type { InterpretationOptions } from '@gerber-studio/gerber-interpreter';
import type { ArtworkReplacement, BoardLayer, PointMm } from '@gerber-studio/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DxfSimplifyDialog } from '../artwork/DxfSimplifyDialog';
import { freezeDrawings } from '../artwork/drawing';
import { artworkSubset, pasteArtwork } from '../artwork/geometry';
import { restoreCustomGerberAnchors, setGerberAnchor } from '../artwork/gerber-anchors';
import {
  describeArtworkHistory,
  emptyArtworkHistory,
  recordArtworkEdit,
  replayArtworkEdit,
} from '../artwork/history';
import {
  copySelectedLayers,
  newArtworkLayer,
  nextArtworkLayerName,
  transferToNewLayer,
} from '../artwork/layers';
import type { MirrorAxis } from '../artwork/mirror';
import { mergeArtworkSubsets } from '../artwork/move';
import { bakeReplacements, replacementLayer } from '../artwork/operations';
import { replacementInWorker } from '../artwork/replacement-worker';
import {
  type ArtworkAction,
  type ArtworkSelection,
  isEditingText,
  type PlacementKind,
} from '../artwork/types';
import type { BatchOptions } from '../export/batch';
import { ExportSettingsDialog } from '../export/ExportSettingsDialog';
import { exportGerberLayers } from '../export/gerber';
import { hasGerberArtwork } from '../export/gerber-eligibility';
import { PdfExportDialog } from '../export/PdfExportDialog';
import type { PdfPrintSettings } from '../export/PdfSettingsFields';
import {
  exportInWorker,
  exportMapInWorker,
  exportPdfInWorker,
  exportSvgInWorker,
  type MapExportRequest,
} from '../export/worker';
import { expandArchives } from '../import/archive';
import { extractInWorker } from '../import/archive-worker';
import {
  emptyBoard,
  type ImportFile,
  importConcurrency,
  importFiles,
  importLimits,
  selectedFiles,
  withLayers,
} from '../import/board';
import { gerberOptions, isDiagnosticVisible, projectLimits } from '../import/config';
import { progressPercent } from '../import/progress';
import { abortError, processInWorker, processSvgInWorker } from '../import/worker';
import { LayersPanel } from '../layers/LayersPanel';
import { type LayerDrop, reorderLayer } from '../layers/order';
import {
  CentroidImportErrors,
  type CentroidImportIssue,
} from '../pick-and-place/CentroidImportErrors';
import {
  centroidCandidate,
  centroidFileExtensions,
  readCentroidFile,
} from '../pick-and-place/import';
import {
  type Centroid,
  type CentroidSet,
  centroidBounds,
  centroidLimits,
  noCentroidSets,
} from '../pick-and-place/model';
import {
  type CentroidUnit,
  type CentroidUnitSource,
  centroidGerberBounds,
  convertCentroidUnits,
  suggestCentroidUnit,
} from '../pick-and-place/units';
import { parseCentroidsInWorker } from '../pick-and-place/worker';
import { PreferencesDialog } from '../preferences/PreferencesDialog';
import { defaultExportSettings } from '../preferences/settings';
import { usePreferences } from '../preferences/usePreferences';
import type { ProjectSettings, ProjectSnapshot, ProjectView } from '../project/codec';
import { ProjectDialog, type ProjectQuestion } from '../project/ProjectDialog';
import { projectStateKey } from '../project/state';
import { projectInWorker } from '../project/worker';
import { AboutDialog, gerberStudioSourceUrl } from '../ui/AboutDialog';
import { TipsEnabled, Tooltip } from '../ui/Tooltip';
import { commandInputId } from '../viewer/CommandLine';
import { initialCamera } from '../viewer/camera';
import { effectiveBindings } from '../viewer/navigation';
import { PaneBoundary } from '../viewer/PaneBoundary';
import { Viewer, type ViewerCommands } from '../viewer/Viewer';
import styles from './page.module.css';

const doubleTabIntervalMs = 400;
const importPrompt = 'Choose or drop artwork or pick and place files, or open a project.';

function download(data: string | Uint8Array<ArrayBuffer>, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Give the browser time to start consuming the Blob before releasing its session URL.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function LayerLoadTime({ timing }: { timing: BoardLayer<GeometryDocument>['loadTiming'] }) {
  if (!timing) return <dd>—</dd>;
  const { totalMs, phases } = timing;
  const displayTime = (ms: number) => `${ms.toFixed(2)} ms`;
  const percent = (ms: number) => `${totalMs > 0 ? (100 * ms) / totalMs : 0}%`;
  let elapsed = 0;
  return (
    <Tooltip
      asChild
      heading="Load time breakdown"
      description={phases
        .map(({ label, durationMs }) => `${label} ${displayTime(durationMs)}`)
        .join('. ')}
      content={
        <div className={styles.loadWaterfall} aria-hidden="true">
          {phases.map(({ label, durationMs }) => {
            const offset = elapsed;
            elapsed += durationMs;
            return (
              <div key={label} className={styles.loadPhase}>
                <span>{label}</span>
                <span className={styles.loadTrack}>
                  <span
                    style={{ marginInlineStart: percent(offset), width: percent(durationMs) }}
                  />
                </span>
                <span>{displayTime(durationMs)}</span>
              </div>
            );
          })}
        </div>
      }
    >
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: The focusable value exposes the timing breakdown by keyboard. */}
      <dd tabIndex={0} className={styles.loadTime}>
        {displayTime(totalMs)}
      </dd>
    </Tooltip>
  );
}

// Owns the board and publishes edits. The viewer owns camera state and tab-local tool settings.
export default function Home() {
  const { preferences, update: updatePreferences, persistent } = usePreferences();
  const [gerberProfile, setGerberProfile] = useState<'x1' | 'x2'>('x2');
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [dxfOpen, setDxfOpen] = useState(false);
  const [dxfFile, setDxfFile] = useState<ImportFile | null>(null);
  const leftWidth = preferences.leftWidth;
  const setLeftWidth = (width: number) => updatePreferences({ leftWidth: width });
  const [board, setBoardState] = useState(emptyBoard);
  // Consecutive import batches can settle before React renders the updated artwork.
  const currentBoard = useRef(emptyBoard);
  const setBoard = (
    update: typeof emptyBoard | ((current: typeof emptyBoard) => typeof emptyBoard),
  ) => {
    const next = typeof update === 'function' ? update(currentBoard.current) : update;
    currentBoard.current = next;
    setBoardState(next);
  };
  const [centroidSets, setCentroidSets] = useState(noCentroidSets);
  const [centroidImportIssues, setCentroidImportIssues] = useState<readonly CentroidImportIssue[]>(
    [],
  );
  // The queued importer needs the last published set list even before React renders it.
  const currentCentroids = useRef(noCentroidSets);
  // Key by the point array so visibility changes preserve the source and alignment invalidates it.
  const centroidUnitSources = useRef(new WeakMap<readonly Centroid[], CentroidUnitSource>());
  const publishCentroids = (sets: readonly CentroidSet[]) => {
    currentCentroids.current = sets;
    setCentroidSets(sets);
  };
  // The suggested first filename is also a valid name for an established project.
  const [savedFilename, setSavedFilename] = useState<string | null>(null);
  const projectName = savedFilename ?? 'Untitled.gerberstudio';
  const [projectEpoch, setProjectEpoch] = useState(0);
  const [initialProjectView, setInitialProjectView] = useState<ProjectView | undefined>();
  const [projectView, setProjectView] = useState<ProjectView>({ camera: initialCamera, pins: [] });
  const [projectExtras, setProjectExtras] = useState<Record<string, unknown>>({});
  const [projectInterpretationOptions, setProjectInterpretationOptions] =
    useState<InterpretationOptions>(gerberOptions);
  const [projectKind, setProjectKind] = useState<'open' | 'save' | null>(null);
  const [stencilOperationRequest, setStencilOperationRequest] = useState<{
    layerId: string;
    operationId: string;
    nonce: string;
  } | null>(null);
  const viewerCommands = useRef<ViewerCommands>(null);
  const lastTab = useRef<{ time: number; from: HTMLElement; returnTo: HTMLElement | null }>(null);
  const commandReturnFocus = useRef<HTMLElement | null>(null);
  const projectController = useRef<AbortController | null>(null);
  const projectInput = useRef<HTMLInputElement>(null);
  const [projectQuestion, setProjectQuestion] = useState<ProjectQuestion | null>(null);
  const questionAnswer = useRef<((answer: string | null) => void) | null>(null);
  // Resolve modal decisions without native JavaScript prompts; pending questions also guard queued drops.
  const askProjectQuestion = (question: ProjectQuestion) =>
    new Promise<string | null>((resolve) => {
      questionAnswer.current = resolve;
      setProjectQuestion(question);
    });
  const answerProjectQuestion = (answer: string | null) => {
    questionAnswer.current?.(answer);
    questionAnswer.current = null;
    setProjectQuestion(null);
  };
  const [savedProject, setSavedProject] = useState<{
    board: typeof board;
    settings: string | null;
    viewer: string | null;
    selected: string | null;
    centroidSets: readonly CentroidSet[];
  }>({
    board: emptyBoard,
    settings: null,
    viewer: null,
    selected: null,
    centroidSets: noCentroidSets,
  });
  const captureProjectView = useCallback((view: ProjectView) => {
    setProjectView((current) =>
      projectStateKey(current) === projectStateKey(view) ? current : view,
    );
  }, []);
  const [artworkHistory, setArtworkHistory] = useState(emptyArtworkHistory);
  const [artworkClipboard, setArtworkClipboard] = useState<GeometryDocument | null>(null);
  // Active inspection is separate from the layer group selected for bulk actions.
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [hasObjectSelection, setHasObjectSelection] = useState(false);
  // Queued imports capture the selection at publication, including preceding batches in the same render.
  const currentSelection = useRef({ active: selected, ids: selectedIds });
  const selectLayer = (id: string | null, ids: readonly string[] = id ? [id] : []) => {
    currentSelection.current = { active: id, ids };
    setSelected(id);
    setSelectedIds(ids);
  };
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [replacementApplying, setReplacementApplying] = useState(false);
  const [importSeconds, setImportSeconds] = useState(0);
  const [importPercent, setImportPercent] = useState<number | undefined>();
  const [status, setStatus] = useState(importPrompt);
  const {
    svgMode,
    svgUnits,
    dxfMode,
    dxfUnits,
    batchFormat,
    arrangement,
    pdf: pdfSettings,
  } = preferences.exports;
  // Export defaults are browser-owned. The v1 project settings field is retained as a compatibility
  // snapshot, but opening/newing a project must never overwrite the user's preferences.
  const setExports = (patch: Partial<ProjectSettings>) =>
    updatePreferences((current) => ({ exports: { ...current.exports, ...patch } }));
  const setSvgMode = (value: ProjectSettings['svgMode']) => setExports({ svgMode: value });
  const setSvgUnits = (value: ProjectSettings['svgUnits']) => setExports({ svgUnits: value });
  const setDxfMode = (value: ProjectSettings['dxfMode']) => setExports({ dxfMode: value });
  const setDxfUnits = (value: ProjectSettings['dxfUnits']) => setExports({ dxfUnits: value });
  const setBatchFormat = (value: ProjectSettings['batchFormat']) =>
    setExports({ batchFormat: value });
  const setArrangement = (value: ProjectSettings['arrangement']) =>
    setExports({ arrangement: value });
  const setPdfSettings = (
    update: PdfPrintSettings | ((current: PdfPrintSettings) => PdfPrintSettings),
  ) =>
    updatePreferences((current) => ({
      exports: {
        ...current.exports,
        pdf: typeof update === 'function' ? update(current.exports.pdf) : update,
      },
    }));
  const [menuHost, setMenuHost] = useState<HTMLDivElement | null>(null);
  const [selectionStatusHost, setSelectionStatusHost] = useState<HTMLDivElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  // A pending modal owns the clicked layer snapshot; confirming later cannot export a different board.
  const [pdfExport, setPdfExport] = useState<
    | { kind: 'file'; layers: readonly BoardLayer<GeometryDocument>[]; name: string | null }
    | { kind: 'zip'; layers: readonly BoardLayer<GeometryDocument>[]; options: BatchOptions }
    | { kind: 'map'; name: string; request: Omit<MapExportRequest, 'kind' | 'pdf'> }
    | null
  >(null);
  const projectSettings = {
    ...(projectExtras.settings as ProjectSettings | undefined),
    svgMode,
    svgUnits,
    dxfMode,
    dxfUnits,
    pdf: pdfSettings,
    batchFormat,
    arrangement,
  };
  const viewerJson = projectStateKey(projectView);
  const projectDirty =
    board !== savedProject.board ||
    centroidSets !== savedProject.centroidSets ||
    viewerJson !== (savedProject.viewer ?? projectStateKey({ camera: initialCamera, pins: [] })) ||
    selected !== savedProject.selected;
  const dirtyRef = useRef(projectDirty);
  dirtyRef.current = projectDirty;
  useEffect(() => {
    // Even a clean board may have an undelivered download or an unpublished import.
    if (!projectDirty && !busy && !exporting && !replacementApplying) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [projectDirty, busy, exporting, replacementApplying]);
  const exportController = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const centroidInput = useRef<HTMLInputElement>(null);
  const chooseCentroidFiles = () => centroidInput.current?.click();
  // Serialise batches so capacity reservations see earlier imports; files within a batch run in parallel.
  const queue = useRef(Promise.resolve());
  const layerCount = useRef(0),
    pending = useRef(0),
    generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const names = useRef<readonly string[]>([]);
  useEffect(() => {
    setImportSeconds(0);
    if (!busy) return;
    const started = performance.now();
    const timer = setInterval(
      () => setImportSeconds(Math.floor((performance.now() - started) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [busy]);
  useEffect(
    () => () => {
      generation.current++;
      controller.current?.abort();
      exportController.current?.abort();
      projectController.current?.abort();
      questionAnswer.current?.(null);
    },
    [],
  );
  const importBatch = (files: readonly ImportFile[], placementsOnly = false) => {
    if (projectController.current || questionAnswer.current) return;
    if (replacementController.current) {
      setStatus('Wait for the pattern operation before importing.');
      return;
    }
    if (!files.length) return;
    const requestedAt = performance.now();
    // Cancellation invalidates queued batches as well as callbacks from the currently running Workers.
    const token = generation.current;
    pending.current++;
    setBusy(true);
    queue.current = queue.current
      .then(async () => {
        if (token !== generation.current) return;
        const startedAt = performance.now();
        const capacity = Math.max(0, importLimits.files - layerCount.current);
        const mayContainCentroids =
          placementsOnly || files.some((file) => centroidCandidate(file.name));
        if (!capacity && !mayContainCentroids) {
          setStatus(`${importLimits.files} layer limit reached; remove layers before importing.`);
          return;
        }
        // Artwork-only roots can be capped immediately. Mixed batches need content classification first.
        const candidates = files.slice(0, mayContainCentroids ? importLimits.files : capacity);
        const abort = new AbortController();
        controller.current = abort;
        setImportPercent(undefined);
        setStatus('Preparing imports');
        const expanded = await expandArchives(candidates, {
          signal: abort.signal,
          extract: (bytes) => {
            setStatus('Inspecting archive');
            setImportPercent(undefined);
            return extractInWorker(bytes, abort.signal, (message, progress) => {
              if (token !== generation.current) return;
              setStatus(message);
              setImportPercent(progressPercent(progress));
            });
          },
        });
        const artwork: ImportFile[] = [];
        const centroids: { set: CentroidSet; declaredUnit: CentroidUnit | null }[] = [];
        const centroidIssues: CentroidImportIssue[] = [];
        const omittedPlacements = files
          .slice(candidates.length)
          .filter((file) => placementsOnly || centroidCandidate(file.name, false));
        if (omittedPlacements.length)
          centroidIssues.push({
            name: omittedPlacements[0]?.name ?? 'Pick and place files',
            detail: `${omittedPlacements.length} placement file(s) were skipped from this point in the selection. Import the remaining files in a new batch of up to ${importLimits.files} inputs.`,
          });
        let skippedRows = 0;
        // Split by admitted content after archive expansion, before applying the artwork layer limit.
        for (const file of expanded) {
          if (token !== generation.current) return;
          if (placementsOnly || centroidCandidate(file.name)) {
            try {
              setStatus(`Reading placement data: ${file.name}`);
              const parsed = await readCentroidFile(file, placementsOnly, (input) =>
                parseCentroidsInWorker(input, abort.signal),
              );
              if (abort.signal.aborted) throw abortError();
              if (parsed) {
                if (currentCentroids.current.length + centroids.length >= centroidLimits.files)
                  throw new Error(
                    `The workspace already has ${centroidLimits.files} pick and place files. Remove one before importing this file.`,
                  );
                centroids.push({
                  set: {
                    id: crypto.randomUUID(),
                    name: (file.archivePath ?? file.name).slice(0, centroidLimits.fieldLength),
                    visible: true,
                    points: parsed.points,
                  },
                  declaredUnit: parsed.unit,
                });
                skippedRows += parsed.rejected;
                continue;
              }
            } catch (error) {
              if (abort.signal.aborted) throw error;
              centroidIssues.push({
                name: file.archivePath ?? file.name,
                ...(file.failure ? {} : { bytes: file.size }),
                detail: error instanceof Error ? error.message : String(error),
              });
              continue;
            }
          }
          artwork.push(file);
        }
        const publishCentroidImports = () => {
          if (centroids.length) {
            // In a mixed batch the Gerber layers have already settled and joined the board.
            const bounds = centroidGerberBounds(currentBoard.current.layers);
            const imports = centroids.map(({ set, declaredUnit }) => {
              const detected = declaredUnit
                ? null
                : suggestCentroidUnit(centroidBounds(set.points), bounds);
              const converted = detected && convertCentroidUnits(set.points, detected);
              const points = converted || set.points;
              centroidUnitSources.current.set(points, {
                points: set.points,
                declaredUnit,
                chosenUnit: converted ? detected : null,
              });
              return { ...set, points };
            });
            publishCentroids([...currentCentroids.current, ...imports]);
          }
          // Queued batches can finish while a report is open. Keep each failure until dismissal.
          if (centroidIssues.length)
            setCentroidImportIssues((current) => [...current, ...centroidIssues]);
          const points = centroids.reduce((total, { set }) => total + set.points.length, 0);
          return [
            centroids.length
              ? `${centroids.length} pick and place file${centroids.length === 1 ? '' : 's'}, ${points} centroid${points === 1 ? '' : 's'}`
              : '',
            skippedRows ? `${skippedRows} invalid centroid row(s) skipped` : '',
            centroidIssues.length ? 'Pick and place files rejected' : '',
          ]
            .filter(Boolean)
            .join(' · ');
        };
        const chosen = artwork.slice(0, capacity),
          omitted = artwork.length - chosen.length + files.length - candidates.length;
        if (token !== generation.current) return;
        if (!chosen.length) {
          setStatus(
            [
              publishCentroidImports(),
              omitted ? `${omitted} inputs/entries exceed the import or artwork layer limit` : '',
            ]
              .filter(Boolean)
              .join(' · ') || 'No files to import.',
          );
          if (controller.current === abort) controller.current = null;
          return;
        }
        const active = new Map<
          number,
          { name: string; message: string; progress?: ProcessingProgress }
        >();
        let completedFiles = 0;
        // Show the earliest unfinished file consistently rather than jumping between Worker messages.
        const report = () => {
          if (token !== generation.current) return;
          const index = Math.min(...active.keys()),
            current = active.get(index);
          setImportPercent(progressPercent(current?.progress));
          if (current)
            setStatus(
              `File ${index + 1}/${chosen.length} · ${current.name} · ${completedFiles}/${chosen.length} files complete · ${active.size} active · ${current.message}`,
            );
        };
        const duplicate = chosen.filter(
          (file, index) =>
            names.current.includes(file.name) ||
            chosen.slice(0, index).some((previous) => previous.name === file.name),
        ).length;
        try {
          const layers = await importFiles(chosen, () => crypto.randomUUID(), layerCount.current, {
            signal: abort.signal,
            batchTiming: { requestedAt, startedAt },
            concurrency: importConcurrency(navigator.hardwareConcurrency ?? 4),
            onProgress: (_completed, _total, name, index) => {
              active.set(index, { name, message: 'Reading source' });
              report();
            },
            onSettled: (completed, _total, index) => {
              completedFiles = completed;
              active.delete(index);
              report();
            },
            process: (source, file, index) => {
              active.set(index, { name: file.name, message: 'Starting worker' });
              report();
              return file.name.toLowerCase().endsWith('.svg')
                ? processSvgInWorker(source, abort.signal)
                : processInWorker(source, abort.signal, (message, progress) => {
                    if (!active.has(index)) return;
                    active.set(index, {
                      name: file.name,
                      message,
                      ...(progress ? { progress } : {}),
                    });
                    report();
                  });
            },
          });
          if (token !== generation.current) return;
          // Append only a fully settled batch; partial cancelled work must never enter the board/history.
          const importedLayer =
            layers.find((layer) => layer.state === 'ready')?.id ?? layers[0]?.id;
          if (importedLayer)
            publishArtworkEdit(
              'Import layers',
              [...currentBoard.current.layers, ...layers],
              importedLayer,
            );
          const rejected = layers.filter((l) => l.state === 'error').length + omitted;
          const summary = `${layers.length - (rejected - omitted)} imported, ${rejected} rejected, ${duplicate} duplicate names retained${omitted ? ` · ${omitted} inputs/entries exceed the layer limit` : ''}.`;
          const centroidSummary = publishCentroidImports();
          setStatus(centroidSummary ? `${summary} · ${centroidSummary}` : summary);
        } catch (error) {
          if (token === generation.current)
            setStatus(
              error instanceof Error && error.name === 'AbortError'
                ? 'Import cancelled.'
                : `Import failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
            );
        } finally {
          if (controller.current === abort) controller.current = null;
        }
      })
      .catch((error) => {
        controller.current = null;
        if (token === generation.current)
          setStatus(
            error instanceof Error && error.name === 'AbortError'
              ? 'Import cancelled; existing layers retained.'
              : `Import failed: ${String(error)}`,
          );
      })
      .finally(() => {
        pending.current--;
        setBusy(pending.current > 0);
      });
  };
  const cancel = () => {
    generation.current++;
    controller.current?.abort();
    projectController.current?.abort();
    setStatus(
      projectKind
        ? 'Project operation cancelled; current project retained.'
        : 'Import cancelled; existing layers retained.',
    );
  };
  const updateLayer = (id: string, patch: Partial<BoardLayer<GeometryDocument>>) => {
    if (replacementController.current || projectController.current) return;
    setBoard((current) =>
      withLayers(current.layers.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer))),
    );
  };
  const removeLayers = (ids: readonly string[]) => {
    if (replacementController.current || projectController.current) return;
    const remaining = currentBoard.current.layers.filter((layer) => !ids.includes(layer.id));
    const removedActive = selected !== null && ids.includes(selected);
    const active = removedActive ? (remaining.at(-1)?.id ?? null) : selected;
    publishArtworkEdit(
      'Remove layers',
      remaining,
      active,
      removedActive ? undefined : selectedIds.filter((id) => !ids.includes(id)),
    );
  };
  // Publish multi-layer edits and their history together, including the active-layer destination.
  const publishArtworkEdit = (
    label: string,
    layers: readonly BoardLayer<GeometryDocument>[],
    active: string | null,
    layerSelection?: readonly string[],
  ) => {
    const before = currentBoard.current.layers;
    const selection = currentSelection.current;
    setArtworkHistory((current) =>
      recordArtworkEdit(
        current,
        label,
        before,
        layers,
        selection.active,
        active,
        selection.ids,
        layerSelection,
      ),
    );
    layerCount.current = layers.length;
    names.current = layers.map((layer) => layer.sourceName);
    setBoard(withLayers(layers));
    selectLayer(active, layerSelection);
  };
  const replayArtwork = (direction: 'undo' | 'redo') => {
    if (busy || exporting || replacementApplying || replacementController.current) return;
    try {
      const restored = replayArtworkEdit(artworkHistory, board.layers, direction);
      if (!restored) return;
      setArtworkHistory(restored.history);
      layerCount.current = restored.layers.length;
      names.current = restored.layers.map((layer) => layer.sourceName);
      setBoard(withLayers(restored.layers));
      selectLayer(restored.active, restored.selection);
      setStatus(`${direction === 'undo' ? 'Undid' : 'Redid'} ${restored.label.toLowerCase()}.`);
    } catch (error) {
      setStatus(
        `Artwork ${direction} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };
  const createLayer = () => {
    if (busy || exporting || replacementApplying) return;
    if (layerCount.current >= importLimits.files) {
      setStatus(
        `${importLimits.files} layer limit reached; remove layers before creating a layer.`,
      );
      return;
    }
    const layer = newArtworkLayer(
      crypto.randomUUID(),
      nextArtworkLayerName(board.layers),
      undefined,
      board.layers,
    );
    publishArtworkEdit('New layer', [...board.layers, layer], layer.id);
    setStatus(`Created ${layer.displayName}.`);
  };
  // Prepare all copies before publishing: a failed union/capacity check leaves originals untouched.
  const copyLayers = (merge: boolean, ids: readonly string[]) => {
    if (busy || exporting || replacementApplying) return;
    try {
      const layers = copySelectedLayers(
        board.layers,
        ids,
        merge,
        () => crypto.randomUUID(),
        importLimits.files,
      );
      const copies = layers.slice(board.layers.length);
      publishArtworkEdit(
        merge ? 'Merge layer copies' : 'Duplicate layers',
        layers,
        copies.at(-1)?.id ?? null,
        copies.map((layer) => layer.id),
      );
      setStatus(
        merge
          ? `Merged ${ids.length} layer copies into ${copies[0]?.displayName}. Originals retained.`
          : `Duplicated ${copies.length} layers.`,
      );
    } catch (error) {
      setStatus(`Layer copy failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  // Session clipboard base is independent of UCS and survives later frame changes.
  const clipboardBase = useRef({ x: 0, y: 0 });
  const pasteToLayer = (id: string | null = selected) => {
    if (busy || exporting || replacementApplying || !artworkClipboard || !id) return;
    const target = board.layers.find((layer) => layer.id === id);
    if (!target?.geometry || target.state !== 'ready') {
      setStatus('Choose a ready layer before pasting artwork.');
      return;
    }
    try {
      const geometry = pasteArtwork(target.geometry, artworkClipboard);
      publishArtworkEdit(
        'Paste artwork',
        board.layers.map((layer) =>
          layer.id === id
            ? {
                ...bakeReplacements(layer),
                geometry,
                boundsMm: geometry.boundsMm,
                artworkEdited: true,
                objectMetadata: [],
              }
            : layer,
        ),
        id,
      );
      setStatus(`Pasted artwork into ${target.displayName}.`);
    } catch (error) {
      setStatus(`Artwork paste failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const pasteAtPoint = async (point: { x: number; y: number }) => {
    const target = board.layers.find((entry) => entry.id === selected);
    if (
      busy ||
      exporting ||
      replacementApplying ||
      replacementController.current ||
      !artworkClipboard ||
      !target?.geometry
    )
      return;
    const owner = new AbortController();
    replacementController.current = owner;
    setReplacementApplying(true);
    try {
      const geometry = await replacementInWorker(
        {
          kind: 'paste',
          target: target.geometry,
          copied: artworkClipboard,
          offset: { x: point.x - clipboardBase.current.x, y: point.y - clipboardBase.current.y },
        },
        owner.signal,
      );
      if (owner.signal.aborted) return;
      publishArtworkEdit(
        'Paste with reference',
        board.layers.map((entry) =>
          entry.id === target.id
            ? {
                ...bakeReplacements(entry),
                geometry,
                boundsMm: geometry.boundsMm,
                artworkEdited: true,
                objectMetadata: [],
              }
            : entry,
        ),
        target.id,
      );
      setStatus('Pasted artwork at reference destination.');
    } catch (error) {
      if (!owner.signal.aborted) setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      if (replacementController.current === owner) {
        replacementController.current = null;
        setReplacementApplying(false);
      }
    }
  };
  // Menus, native paste events and layer actions share the viewer's destination prompt.
  const requestPaste = (id: string | null = selected) => {
    if (busy || exporting || replacementApplying || !artworkClipboard || !id) return;
    selectLayer(id);
    viewerCommands.current?.paste(id);
  };
  const canPaste =
    !busy &&
    !replacementApplying &&
    !exporting &&
    !!artworkClipboard &&
    !!board.layers.find(
      (layer) => layer.id === selected && layer.state === 'ready' && layer.geometry,
    );
  // Commands carry the geometry that was selected; reject stale IDs before copying or cutting material.
  const editArtwork = (
    action: ArtworkAction,
    layerId: string,
    geometry: GeometryDocument,
    ids: readonly string[],
  ) => {
    if (busy || exporting || replacementApplying || !ids.length) return;
    const layer = board.layers.find((candidate) => candidate.id === layerId);
    if (layer?.geometry !== geometry) {
      setStatus('Selected artwork is no longer available.');
      return;
    }
    try {
      const chosen = new Set(ids);
      const copied = artworkSubset(geometry, ids);
      const remaining =
        action === 'cut' || action === 'delete'
          ? artworkSubset(
              geometry,
              selectionItems(geometry)
                .filter((item) => !chosen.has(item.id))
                .map((item) => item.id),
            )
          : null;
      // Deletion retains the session clipboard; Cut deliberately replaces it.
      if (action !== 'delete') {
        setArtworkClipboard(copied);
        clipboardBase.current = { x: 0, y: 0 };
      }
      if (remaining)
        publishArtworkEdit(
          action === 'delete' ? 'Delete artwork' : 'Cut artwork',
          board.layers.map((candidate) =>
            candidate.id === layerId
              ? {
                  ...bakeReplacements(candidate),
                  geometry: remaining,
                  boundsMm: remaining.boundsMm,
                  artworkEdited: true,
                  objectMetadata: [],
                }
              : candidate,
          ),
          layerId,
        );
      setStatus(
        `${action === 'delete' ? 'Deleted' : action === 'cut' ? 'Cut' : 'Copied'} ${new Set(ids).size} artwork items.`,
      );
    } catch (error) {
      setStatus(
        `Artwork ${action} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };
  // Drafting replays against a fixed baseline. The edit lock protects all board mutation while the Worker runs.
  const applyDrawings = async (
    layerId: string,
    expected: GeometryDocument,
    drawings: readonly import('@gerber-studio/shared').DrawingDefinition[],
  ) => {
    if (busy || exporting || replacementApplying || replacementController.current) return false;
    const layer = board.layers.find((entry) => entry.id === layerId);
    if (!layer || layer.geometry !== expected) {
      setStatus('Drawing owner is stale.');
      return false;
    }
    const owner = new AbortController();
    replacementController.current = owner;
    setReplacementApplying(true);
    try {
      const base = layer.drawingBase ?? expected;
      const definitions = freezeDrawings(drawings);
      const resolved = await replacementInWorker(
        { kind: 'drawing', base, drawings: definitions },
        owner.signal,
      );
      if (owner.signal.aborted) return false;
      const geometry = restoreCustomGerberAnchors(resolved, expected);
      publishArtworkEdit(
        'Draw artwork',
        board.layers.map((entry) =>
          entry.id === layerId
            ? {
                ...entry,
                geometry,
                boundsMm: geometry.boundsMm,
                drawingBase: base,
                drawings: definitions,
                artworkReplacementBase: null,
                artworkReplacements: [],
                artworkEdited: true,
                objectMetadata: [],
              }
            : entry,
        ),
        layerId,
      );
      setStatus(`Drawing updated in ${layer.displayName}; ${drawings.length} editable shapes.`);
      return true;
    } catch (error) {
      if (!owner.signal.aborted)
        setStatus(`Drawing failed: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    } finally {
      if (replacementController.current === owner) {
        replacementController.current = null;
        setReplacementApplying(false);
      }
    }
  };
  // Terminate expensive unions on cancellation and publish one atomic history transaction.
  const applyMaterialArray = async (
    layerId: string,
    expected: GeometryDocument,
    ids: readonly string[],
    array: import('@gerber-studio/shared').DrawingArray,
  ) => {
    if (busy || exporting || replacementApplying || replacementController.current || !ids.length)
      return false;
    const layer = board.layers.find((entry) => entry.id === layerId);
    if (layer?.geometry !== expected) return false;
    const owner = new AbortController();
    replacementController.current = owner;
    setReplacementApplying(true);
    try {
      const geometry = await replacementInWorker(
        { kind: 'array', geometry: expected, ids, array },
        owner.signal,
      );
      if (owner.signal.aborted) return false;
      publishArtworkEdit(
        array.kind === 'polar' ? 'Polar array' : 'Rectangular array',
        board.layers.map((entry) =>
          entry.id === layerId
            ? {
                ...bakeReplacements(entry),
                geometry,
                boundsMm: geometry.boundsMm,
                artworkEdited: true,
                objectMetadata: [],
              }
            : entry,
        ),
        layerId,
      );
      setStatus('Array applied to selected material; drawing definitions baked.');
      return true;
    } catch (error) {
      if (!owner.signal.aborted)
        setStatus(error instanceof Error ? error.message : 'Array failed.');
      return false;
    } finally {
      if (replacementController.current === owner) {
        replacementController.current = null;
        setReplacementApplying(false);
      }
    }
  };
  const applyStencil = async (
    layerId: string,
    expected: GeometryDocument,
    geometry: GeometryDocument,
    name: string,
  ) => {
    if (
      busy ||
      exporting ||
      replacementApplying ||
      replacementController.current ||
      board.layers.find((l) => l.id === layerId)?.geometry !== expected
    )
      return false;
    // The preview Worker already resolves canonical geometry. Bake definitions to prevent later replay overwriting this edit.
    publishArtworkEdit(
      name,
      board.layers.map((entry) =>
        entry.id === layerId
          ? {
              ...bakeReplacements(entry),
              geometry: freezeGeometry(geometry),
              boundsMm: geometry.boundsMm,
              artworkEdited: true,
              objectMetadata: [],
            }
          : entry,
      ),
      layerId,
    );
    setStatus(`${name} applied; undo available.`);
    return true;
  };
  const selectionIsCurrent = (targets: readonly ArtworkSelection[]) =>
    targets.length > 0 &&
    targets.every(
      ({ layerId, geometry, ids }) =>
        ids.length > 0 &&
        board.layers.some(
          (layer) => layer.id === layerId && layer.state === 'ready' && layer.geometry === geometry,
        ),
    );

  const placeSelection = async (
    kind: PlacementKind | 'mirror',
    targets: readonly ArtworkSelection[],
    placement?: PointMm | { axis: MirrorAxis; keepOriginals: boolean },
    copied?: readonly GeometryDocument[],
  ) => {
    if (busy || exporting || replacementApplying || replacementController.current) return;
    if (!selectionIsCurrent(targets)) {
      setStatus('Selection is stale.');
      return;
    }
    const reflection = placement && 'axis' in placement ? placement : undefined;
    const offset = placement && 'x' in placement ? placement : undefined;
    const toNew = kind === 'moveToNew' || kind === 'copyToNew';
    const moving = kind === 'move' || kind === 'moveToNew';
    const verb = moving ? 'Move' : 'Copy';
    const count = targets.reduce((total, { ids }) => total + ids.length, 0);
    const label = reflection
      ? reflection.keepOriginals
        ? 'Mirror artwork with originals'
        : 'Flip artwork'
      : toNew
        ? `${verb} to new layer${offset ? ' with reference' : ''}`
        : `${verb} artwork`;
    if (toNew && layerCount.current >= importLimits.files) {
      setStatus(
        `${importLimits.files} layer limit reached; remove layers before creating a layer.`,
      );
      return;
    }
    if (kind === 'move' && offset?.x === 0 && offset.y === 0) {
      setStatus('Objects are already at the requested position.');
      return;
    }
    // Bound all world-mm placement offsets, including repeated copies of the original subsets.
    if (
      offset &&
      (![offset.x, offset.y].every(Number.isFinite) ||
        Math.max(Math.abs(offset.x), Math.abs(offset.y)) > 1000000)
    ) {
      setStatus('Placement offsets must be finite and within 1000000 mm.');
      return;
    }
    const owner = new AbortController();
    replacementController.current = owner;
    if (placement) setReplacementApplying(true);
    try {
      if (toNew) {
        const destination = offset
          ? await replacementInWorker({ kind: 'transfer', targets, offset }, owner.signal)
          : undefined;
        if (owner.signal.aborted) return;
        const id = crypto.randomUUID();
        const layers = transferToNewLayer(
          board.layers,
          targets,
          id,
          moving,
          importLimits.files,
          destination,
        );
        publishArtworkEdit(label, layers, id);
        setStatus(
          `${moving ? 'Moved' : 'Copied'} ${count} artwork items to ${layers.at(-1)?.displayName}.`,
        );
        return;
      }
      // Resolve one layer at a time to bound Worker memory. Publish only if every layer succeeds.
      const results = new Map<string, GeometryDocument>();
      for (const [index, { layerId, geometry, ids }] of targets.entries()) {
        const original = copied?.[index];
        const job =
          kind === 'mirror' && reflection
            ? { kind, geometry, ids, ...reflection }
            : (kind === 'copy' || kind === 'move') && offset
              ? kind === 'copy' && original
                ? { kind: 'paste' as const, target: geometry, copied: original, offset }
                : { kind, geometry, ids, offset }
              : null;
        if (!job) return;
        const result = await replacementInWorker(job, owner.signal);
        if (owner.signal.aborted) return;
        results.set(layerId, result);
      }
      publishArtworkEdit(
        label,
        board.layers.map((entry) => {
          const geometry = results.get(entry.id);
          return geometry
            ? {
                ...bakeReplacements(entry),
                geometry,
                boundsMm: geometry.boundsMm,
                artworkEdited: true,
                objectMetadata: [],
              }
            : entry;
        }),
        selected,
        selectedIds,
      );
      setStatus(
        offset
          ? `${moving ? 'Moved' : 'Copied'} ${count} objects by (${offset.x.toFixed(3)}, ${offset.y.toFixed(3)}) mm.`
          : `${reflection?.keepOriginals ? 'Mirrored' : 'Flipped'} ${count} objects.`,
      );
      return [...results.values()];
    } catch (error) {
      if (!owner.signal.aborted)
        setStatus(`${label} failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      if (replacementController.current === owner) {
        replacementController.current = null;
        if (placement) setReplacementApplying(false);
      }
    }
  };
  const reorder = (id: string, target: LayerDrop) => {
    if (replacementController.current) return;
    setBoard((current) => {
      const layers = reorderLayer(current.layers, id, target);
      return layers === current.layers ? current : withLayers(layers);
    });
    setStatus('Layer order updated; topmost layer is shown first.');
  };
  const replacementController = useRef<AbortController | null>(null);
  useEffect(() => () => replacementController.current?.abort(), []);
  // Layer/import mutations are guarded during replay so its result can be published as one consistent history edit.
  const publishReplacementOperations = async (
    layer: BoardLayer<GeometryDocument>,
    operations: readonly ArtworkReplacement<GeometryDocument>[],
    label: string,
  ): Promise<boolean> => {
    if (busy || exporting || replacementController.current || !layer.geometry) return false;
    const controller = new AbortController();
    replacementController.current = controller;
    setReplacementApplying(true);
    setStatus('Applying pattern operation…');
    try {
      const resolved = await replacementInWorker(
        { kind: 'replay', base: layer.artworkReplacementBase ?? layer.geometry, operations },
        controller.signal,
      );
      if (controller.signal.aborted) return false;
      const geometry = restoreCustomGerberAnchors(resolved, layer.geometry);
      publishArtworkEdit(
        label,
        board.layers.map((candidate) =>
          candidate.id === layer.id ? replacementLayer(layer, operations, geometry) : candidate,
        ),
        layer.id,
      );
      setStatus(`${label}; original source retained.`);
      return true;
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Pattern operation failed.');
      return false;
    } finally {
      if (replacementController.current === controller) replacementController.current = null;
      setReplacementApplying(false);
    }
  };
  // Worker previews carry an ownership snapshot; stale results must not overwrite subsequent artwork edits.
  const applyReplacement = async (
    layerId: string,
    expectedGeometry: GeometryDocument,
    operation: ArtworkReplacement<GeometryDocument>,
    adjustId?: string,
  ): Promise<boolean> => {
    const layer = board.layers.find((candidate) => candidate.id === layerId);
    if (layer?.geometry !== expectedGeometry) {
      setStatus('Replacement preview is stale; preview again.');
      return false;
    }
    const previous = layer.artworkReplacements ?? [];
    if (adjustId && !previous.some((item) => item.id === adjustId)) {
      setStatus('Replacement operation is no longer available.');
      return false;
    }
    const operations = adjustId
      ? previous.map((item) => (item.id === adjustId ? { ...operation, id: adjustId } : item))
      : [...previous, operation];
    return publishReplacementOperations(
      layer,
      operations,
      `${adjustId ? 'Adjust' : 'Apply'} ${operation.name}`,
    );
  };
  const toggleReplacement = (layerId: string, operationId: string) => {
    const layer = board.layers.find((candidate) => candidate.id === layerId);
    if (!layer?.artworkReplacements?.some((item) => item.id === operationId)) return;
    const operations = layer.artworkReplacements.map((item) =>
      item.id === operationId ? { ...item, enabled: !item.enabled } : item,
    );
    void publishReplacementOperations(layer, operations, 'Toggle pattern replacement');
  };
  const settings: SvgOptions = { mode: svgMode, units: svgUnits, preserveBoard: true };
  const dxfSettings: DxfOptions = { mode: dxfMode, units: dxfUnits };
  // An explicit per-layer export includes that layer even when hidden; grouped exports honour visibility.
  const save = (id: string, type: 'svg' | 'dxf' | 'pdf' | 'gbr') => {
    if (replacementController.current || exportController.current || busy) return;
    const layer = board.layers.find((l) => l.id === id);
    if (!layer?.geometry || !(type === 'gbr' ? hasGerberArtwork(layer) : layer.geometry.boundsMm))
      return;
    const name =
      (layer.displayName.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*]/g, '_') || 'layer') +
      `.${type}`;
    if (type === 'pdf') {
      void savePdf([{ ...layer, visible: true }], name);
      return;
    }
    if (type === 'svg') {
      void saveSvg([{ ...layer, visible: true }], name);
      return;
    }
    try {
      const data =
        type === 'gbr'
          ? exportGerberLayers([{ ...layer, visible: true }], gerberProfile, setStatus)
          : exportDxfLayers([{ ...layer, visible: true }], dxfSettings);
      download(data, name, type === 'gbr' ? 'application/vnd.gerber' : 'application/dxf');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Export failed.');
    }
  };
  const saveBoard = (type: 'svg' | 'dxf' | 'pdf' | 'gbr') => {
    if (replacementController.current || exportController.current || busy) return;
    if (type === 'pdf') {
      savePdf(board.layers, null);
      return;
    }
    if (type === 'svg') {
      void saveSvg(board.layers, `board-${svgMode}.svg`);
      return;
    }
    try {
      if (type === 'gbr')
        download(
          exportGerberLayers(board.layers, gerberProfile, setStatus),
          'board.gbr',
          'application/vnd.gerber',
        );
      else
        download(
          exportDxfLayers(board.layers, dxfSettings),
          `board-${dxfMode}.dxf`,
          'application/dxf',
        );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Export failed.');
    }
  };
  // Gerber ZIP replay verifies source tools against the clicked snapshot.
  // Other formats need only resolved artwork and diagnostics.
  const exportSnapshot = (layers: readonly BoardLayer<GeometryDocument>[], retainSource = false) =>
    layers.map((layer) => ({
      ...layer,
      source: retainSource ? layer.source : '',
      parseResult: null,
      objectMetadata: [],
    }));
  // Async jobs retain the clicked snapshot; the controller guards repeat clicks before React rerenders.
  const runExport = async (
    render: (signal: AbortSignal) => Promise<Uint8Array>,
    name: string,
    mime: string,
    complete: string,
  ) => {
    if (replacementController.current || exportController.current || busy) return;
    const abort = new AbortController();
    exportController.current = abort;
    setExporting(true);
    try {
      const bytes = await render(abort.signal);
      if (abort.signal.aborted) return;
      download(Uint8Array.from(bytes), name, mime);
      setStatus(complete);
    } catch (error) {
      setStatus(
        error instanceof Error && error.name === 'AbortError'
          ? 'Export cancelled.'
          : error instanceof Error
            ? error.message
            : 'Export failed.',
      );
    } finally {
      if (exportController.current === abort) exportController.current = null;
      setExporting(false);
    }
  };
  const savePdf = (layers: readonly BoardLayer<GeometryDocument>[], name: string | null) => {
    setPdfExport({ kind: 'file', layers: exportSnapshot(layers), name });
  };
  const saveSvg = (layers: readonly BoardLayer<GeometryDocument>[], name: string) => {
    const request = { layers: exportSnapshot(layers), options: settings };
    return runExport(
      (signal) => exportSvgInWorker(request, signal),
      name,
      'image/svg+xml',
      `SVG exported: ${name}`,
    );
  };
  const saveZip = () => {
    const request = {
      layers: exportSnapshot(board.layers, batchFormat === 'gbr'),
      options: {
        gerberProfile,
        format: batchFormat,
        arrangement,
        svg: settings,
        dxf: dxfSettings,
        pdf: { ...pdfSettings, appearance: 'black' as const },
      },
    };
    if (batchFormat === 'pdf') {
      setPdfExport({ kind: 'zip', ...request });
      return;
    }
    return runExport(
      (signal) => exportInWorker(request, signal, setStatus),
      `board-${arrangement}-${batchFormat}.zip`,
      'application/zip',
      'ZIP exported; report.json includes every layer and diagnostic.',
    );
  };
  const pdfName =
    pdfExport?.kind === 'zip'
      ? `board-${pdfExport.options.arrangement}-pdf.zip`
      : (pdfExport?.name ?? `board-${pdfSettings.mode}.pdf`);
  const confirmPdfExport = () => {
    if (!pdfExport) return;
    if (pdfExport.kind === 'map') {
      const request = {
        ...pdfExport.request,
        pdf: { strokeWidthMm: pdfSettings.strokeWidthMm, arrowheads: preferences.mapPdfArrowheads },
      };
      void runExport(
        (signal) => exportMapInWorker(request, signal),
        pdfName,
        'application/pdf',
        `Map exported: ${pdfName}`,
      );
      return;
    }
    // Black is a printing contract, not a saved appearance choice; enforce it for both file and ZIP jobs.
    const options = { ...pdfSettings, appearance: 'black' as const };
    if (pdfExport.kind === 'file') {
      const request = { layers: pdfExport.layers, options };
      void runExport(
        (signal) => exportPdfInWorker(request, signal, setStatus),
        pdfName,
        'application/pdf',
        options.scale === 'fit'
          ? 'PDF exported; fitted scale is labelled on the page.'
          : 'PDF exported at actual size; print at Actual size / 100%.',
      );
    } else {
      const request = { layers: pdfExport.layers, options: { ...pdfExport.options, pdf: options } };
      void runExport(
        (signal) => exportInWorker(request, signal, setStatus),
        pdfName,
        'application/zip',
        'ZIP exported; report.json includes every layer and diagnostic.',
      );
    }
  };
  const newProject = async () => {
    if (
      busy ||
      exporting ||
      replacementApplying ||
      projectController.current ||
      questionAnswer.current
    )
      return;
    if (
      dirtyRef.current &&
      !(await askProjectQuestion({
        kind: 'discard',
        message: 'Discard unsaved changes and start a new project?',
      }))
    )
      return;
    generation.current++;
    layerCount.current = 0;
    names.current = [];
    setBoard(emptyBoard);
    publishCentroids(noCentroidSets);
    selectLayer(null);
    setArtworkHistory(emptyArtworkHistory);
    setArtworkClipboard(null);
    const view = { camera: initialCamera, pins: [] };
    setProjectView(view);
    setInitialProjectView(view);
    setProjectEpoch((epoch) => epoch + 1);
    setProjectExtras({});
    setProjectInterpretationOptions(gerberOptions);
    setSavedFilename(null);
    setSavedProject({
      board: emptyBoard,
      settings: projectStateKey(defaultExportSettings),
      viewer: projectStateKey(view),
      selected: null,
      centroidSets: noCentroidSets,
    });
    setStatus(`New project. ${importPrompt}`);
  };
  const saveProject = async (saveAs = false) => {
    if (
      busy ||
      exporting ||
      replacementApplying ||
      projectController.current ||
      questionAnswer.current
    )
      return;
    let name = projectName;
    if (saveAs || savedFilename === null) {
      const answer = await askProjectQuestion({ kind: 'filename', initial: name });
      if (answer === null) return;
      name = answer;
    }
    const snapshot: ProjectSnapshot = {
      board,
      selected,
      settings: projectSettings,
      viewer: projectView,
      centroidSets,
      extras: projectExtras,
      interpretationOptions: projectInterpretationOptions,
    };
    const abort = new AbortController();
    projectController.current = abort;
    setBusy(true);
    setProjectKind('save');
    setImportPercent(undefined);
    setStatus('Saving project');
    try {
      const result = await projectInWorker({ kind: 'save', snapshot }, abort.signal);
      if (abort.signal.aborted || result.kind !== 'saved') return;
      download(Uint8Array.from(result.bytes), name, 'application/zip');
      setSavedFilename(name);
      // Mark the captured snapshot saved, not any camera/selection changes made during compression.
      setSavedProject({
        board: snapshot.board,
        settings: projectStateKey(snapshot.settings),
        viewer: projectStateKey(snapshot.viewer),
        selected: snapshot.selected,
        centroidSets,
      });
      setStatus(`Project saved: ${name} · ${(result.bytes.length / 1024).toFixed(1)} KiB`);
    } catch (error) {
      setStatus(
        abort.signal.aborted
          ? 'Project save cancelled.'
          : `Project save failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    } finally {
      if (projectController.current === abort) projectController.current = null;
      setBusy(false);
      setProjectKind(null);
    }
  };
  const openProject = async (file: ImportFile) => {
    if (
      busy ||
      exporting ||
      replacementApplying ||
      projectController.current ||
      questionAnswer.current
    ) {
      setStatus('Wait for the current operation before opening a project.');
      return;
    }
    if (!file.arrayBuffer || file.size > projectLimits.compressed) {
      setStatus(`Project cannot be read or exceeds ${projectLimits.compressed} bytes.`);
      return;
    }
    const abort = new AbortController();
    projectController.current = abort;
    setBusy(true);
    setProjectKind('open');
    setImportPercent(undefined);
    setStatus(`Opening project: ${file.name}`);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (abort.signal.aborted) return;
      const result = await projectInWorker({ kind: 'open', bytes }, abort.signal);
      if (abort.signal.aborted || result.kind !== 'opened') return;
      // Validate first, then ask about replacing unsaved work. Damaged files never discard the open board.
      if (
        dirtyRef.current &&
        !(await askProjectQuestion({
          kind: 'discard',
          message: `Discard unsaved changes and open ${file.name}?`,
        }))
      ) {
        setStatus('Project open cancelled; current project retained.');
        return;
      }
      const snapshot = result.snapshot;
      // Structured clone drops Object.freeze; restore shared immutable geometry identity at publication.
      for (const layer of snapshot.board.layers) {
        if (layer.geometry) freezeGeometry(layer.geometry);
        if (layer.artworkReplacementBase) freezeGeometry(layer.artworkReplacementBase);
        for (const operation of layer.artworkReplacements ?? []) {
          freezeGeometry(operation.removalMask);
          freezeGeometry(operation.inserted);
          freezeGeometry(operation.inputGeometry);
        }
      }
      generation.current++;
      layerCount.current = snapshot.board.layers.length;
      names.current = snapshot.board.layers.map((layer) => layer.sourceName);
      setBoard(snapshot.board);
      const restoredCentroids = snapshot.centroidSets ?? noCentroidSets;
      publishCentroids(restoredCentroids);
      selectLayer(snapshot.selected);
      setArtworkHistory(emptyArtworkHistory);
      setArtworkClipboard(null);
      setProjectExtras(snapshot.extras ?? {});
      setProjectInterpretationOptions(snapshot.interpretationOptions);
      setProjectView(snapshot.viewer);
      setInitialProjectView(snapshot.viewer);
      setProjectEpoch((epoch) => epoch + 1);
      setSavedFilename(file.name);
      setSettingsOpen(false);
      setPdfExport(null);
      setSavedProject({
        board: snapshot.board,
        settings: projectStateKey(snapshot.settings),
        viewer: projectStateKey(snapshot.viewer),
        selected: snapshot.selected,
        centroidSets: restoredCentroids,
      });
      setStatus(`Project opened: ${file.name} · ${snapshot.board.layers.length} layers`);
    } catch (error) {
      setStatus(
        abort.signal.aborted
          ? 'Project open cancelled; current project retained.'
          : `Project open failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    } finally {
      if (projectController.current === abort) projectController.current = null;
      setBusy(false);
      setProjectKind(null);
    }
  };
  // Picker, layer drop and canvas drop share this routing. Projects replace a whole session, whereas
  // Artwork and centroid imports append to the session. DXF opens a separate review before publication.
  // Mixing session replacement or DXF review with other files would make publication order ambiguous.
  const receiveFiles = (files: readonly ImportFile[]) => {
    const dxfs = files.filter((file) => /\.dxf$/i.test(file.name));
    if (dxfs.length) {
      if (files.length !== 1) {
        setStatus('Open one DXF at a time, separately from other files.');
        return;
      }
      if (
        busy ||
        exporting ||
        replacementApplying ||
        projectController.current ||
        questionAnswer.current
      ) {
        setStatus('Wait for the current operation before opening a DXF.');
        return;
      }
      setDxfFile(dxfs[0] ?? null);
      setDxfOpen(true);
      return;
    }
    const projects = files.filter((file) => /\.gerberstudio$/i.test(file.name));
    if (projects.length) {
      if (files.length !== 1) {
        setStatus('Open one project at a time, separately from artwork files.');
        return;
      }
      void openProject(projects[0] as ImportFile);
    } else importBatch(files);
  };
  const inspected = board.layers.find((l) => l.id === selected),
    bounds = board.boundsMm;
  const objectMetadata = inspected?.objectMetadata;
  const attributeObjects = useMemo(() => {
    const nonempty = new WeakMap<object, boolean>();
    const records = new Map<string, NonNullable<typeof objectMetadata>[number]>();
    for (const object of objectMetadata ?? []) {
      const attributes = object.objectAttributes;
      const hasAttributes = nonempty.get(attributes) ?? Object.keys(attributes).length > 0;
      nonempty.set(attributes, hasAttributes);
      // Expanded operands from one command share its attributes and source position.
      if (hasAttributes) records.set(`${object.span.startOffset}:${object.aperture}`, object);
    }
    return [...records];
  }, [objectMetadata]);
  const snapShortcut = effectiveBindings(preferences.navigation).snap;

  // Nested drop zones prevent default; the workspace handles only unclaimed drops to avoid duplicate jobs.
  const workspace = (
    <main
      className={styles.workspace}
      onDragOver={(event) => {
        if (!event.defaultPrevented && Array.from(event.dataTransfer.types).includes('Files')) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={(event) => {
        if (!event.defaultPrevented && event.dataTransfer.files.length) {
          event.preventDefault();
          receiveFiles(selectedFiles(event.dataTransfer.files));
        }
      }}
      style={{ gridTemplateColumns: `${leftWidth}px 6px minmax(0, 1fr)` }}
      onFocusCapture={(event) => {
        // Both the menu and the keyboard shortcut can enter the command line.
        if (
          event.target.id === commandInputId &&
          event.relatedTarget instanceof HTMLElement &&
          event.currentTarget.contains(event.relatedTarget) &&
          !event.relatedTarget.closest('[data-command-line]')
        )
          commandReturnFocus.current = event.relatedTarget;
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
          lastTab.current = null;
          commandReturnFocus.current = null;
        } else if (
          commandReturnFocus.current &&
          event.target.closest('[data-command-line]') &&
          !(next instanceof Element && next.closest('[data-command-line]'))
        ) {
          // Normal navigation out of the command panel ends the shortcut's focus session.
          commandReturnFocus.current = null;
        }
      }}
      onPointerDownCapture={() => {
        lastTab.current = null;
      }}
      onKeyDownCapture={(event) => {
        const previous = lastTab.current;
        lastTab.current = null;
        if (
          event.defaultPrevented ||
          event.key !== 'Tab' ||
          event.repeat ||
          event.nativeEvent.isComposing ||
          event.shiftKey ||
          event.ctrlKey ||
          event.altKey ||
          event.metaKey ||
          !(event.target instanceof HTMLElement) ||
          event.target.closest('dialog, [role="menu"]')
        )
          return;
        const now = performance.now();
        const inCommandInput = event.target.id === commandInputId;
        if (!previous || now - previous.time > doubleTabIntervalMs) {
          // The first Tab keeps normal traversal. Hold its return target even if focus leaves the panel.
          const returnTo = inCommandInput ? commandReturnFocus.current : null;
          if (!inCommandInput || returnTo)
            lastTab.current = { time: now, from: event.target, returnTo };
          return;
        }

        const viewer = viewerCommands.current;
        if (!viewer) return;
        if (previous.returnTo) {
          const destination = previous.returnTo;
          commandReturnFocus.current = null;
          // Edits can remove or disable the original control while the command line owns focus.
          if (!event.currentTarget.contains(destination)) return;
          destination.focus();
          if (document.activeElement !== destination) return;
        } else {
          viewer.focusCommandLine();
          // Focus capture sees the intermediate control reached by the first Tab.
          commandReturnFocus.current = previous.from;
        }
        event.preventDefault();
        event.stopPropagation();
      }}
      onPasteCapture={(event) => {
        if (event.target instanceof Element && event.target.closest('dialog')) return;
        if (!isEditingText(event.target) && canPaste) {
          event.preventDefault();
          requestPaste();
        }
      }}
      onKeyDown={(event) => {
        // A modal owns its keyboard input, including when a bulk deletion is awaiting confirmation.
        if (event.target instanceof Element && event.target.closest('dialog')) return;
        if ((event.ctrlKey || event.metaKey) && !event.altKey && !isEditingText(event.target)) {
          const key = event.key.toLowerCase();
          if (key === 's' || key === 'o') {
            event.preventDefault();
            if (key === 's') void saveProject(event.shiftKey);
            else if (!busy && !exporting && !replacementApplying) projectInput.current?.click();
            return;
          }
        }
        if (
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          event.key.toLowerCase() === 'z' &&
          !isEditingText(event.target)
        ) {
          event.preventDefault();
          replayArtwork(event.shiftKey ? 'redo' : 'undo');
          return;
        }
        if (
          !event.defaultPrevented &&
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          event.key.toLowerCase() === 'v' &&
          !isEditingText(event.target) &&
          canPaste
        ) {
          event.preventDefault();
          requestPaste();
        }
      }}
    >
      <header className={styles.header}>
        <h1>Gerber Studio (Alpha)</h1>
        <div ref={setMenuHost} className={styles.menuHost} />
        <Tooltip asChild description={projectName}>
          <output className={styles.projectName} aria-label="Project filename">
            {projectName}
            {projectDirty ? ' *' : ''}
          </output>
        </Tooltip>
        <input
          ref={projectInput}
          className={styles.fileInput}
          tabIndex={-1}
          aria-label="Open project file"
          type="file"
          accept=".gerberstudio"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void openProject(file);
            event.target.value = '';
          }}
        />
        <input
          ref={input}
          className={styles.fileInput}
          tabIndex={-1}
          aria-label="Choose Gerber, NC drill, SVG or DXF files"
          type="file"
          multiple
          onChange={(event) => {
            if (event.target.files) receiveFiles(selectedFiles(event.target.files));
            event.target.value = '';
          }}
        />
        <input
          ref={centroidInput}
          className={styles.fileInput}
          tabIndex={-1}
          aria-label="Choose pick and place files"
          type="file"
          accept={centroidFileExtensions}
          multiple
          onChange={(event) => {
            if (event.target.files) importBatch(selectedFiles(event.target.files), true);
            event.target.value = '';
          }}
        />
      </header>
      {centroidImportIssues.length > 0 && (
        <CentroidImportErrors
          issues={centroidImportIssues}
          onClose={() => setCentroidImportIssues([])}
        />
      )}
      {projectQuestion && (
        <ProjectDialog question={projectQuestion} onAnswer={answerProjectQuestion} />
      )}
      {dxfOpen && (
        <DxfSimplifyDialog
          initialFile={dxfFile ?? undefined}
          onClose={() => {
            setDxfOpen(false);
            setDxfFile(null);
          }}
          onGerberImport={async (files, signal) => {
            if (
              busy ||
              exporting ||
              replacementApplying ||
              layerCount.current + files.length > importLimits.files
            )
              throw new Error('Cannot import Gerber layers while busy or at the layer limit.');
            const layers = await importFiles(
              files.map((file) => ({
                name: file.name,
                size: file.text.length,
                text: async () => file.text,
              })),
              () => crypto.randomUUID(),
              layerCount.current,
              {
                signal,
                process: (source) => processInWorker(source, signal, () => {}),
              },
            );
            if (signal.aborted) return;
            // One transaction: an unsupported generated aperture or cancelled outline must never
            // leave only half the requested stencil import in the board or undo history.
            const failed = layers.find((layer) => layer.state !== 'ready');
            if (failed)
              throw new Error(
                failed.diagnostics
                  .filter((diagnostic) => isDiagnosticVisible(diagnostic))
                  .map((diagnostic) => diagnostic.message)
                  .join('; ') || 'Generated Gerber contains no supported material.',
              );
            publishArtworkEdit(
              'Import DXF as Gerber',
              [...board.layers, ...layers],
              layers[0]?.id ?? null,
            );
            const bounds = unionBounds(layers.map((layer) => layer.boundsMm));
            if (bounds) viewerCommands.current?.fit(bounds);
            setStatus(`Imported ${layers.length} Gerber layers from DXF with shared apertures.`);
          }}
          onImport={(geometry, name) => {
            if (
              busy ||
              exporting ||
              replacementApplying ||
              layerCount.current >= importLimits.files
            ) {
              setStatus('Cannot add a layer while busy or at the layer limit.');
              return false;
            }
            const layer = newArtworkLayer(crypto.randomUUID(), name, geometry, board.layers);
            publishArtworkEdit('Import DXF material', [...board.layers, layer], layer.id);
            // Fit the imported physical bounds so remote source coordinates and small apertures are immediately readable.
            if (geometry.boundsMm) viewerCommands.current?.fit(geometry.boundsMm);
            setStatus('Imported DXF material.');
            return true;
          }}
        />
      )}
      {aboutOpen && <AboutDialog onClose={() => setAboutOpen(false)} />}
      {preferencesOpen && (
        <PreferencesDialog
          preferences={preferences}
          onChange={updatePreferences}
          persistent={persistent}
          onClose={() => setPreferencesOpen(false)}
          onExports={() => setSettingsOpen(true)}
        />
      )}
      {settingsOpen && (
        <ExportSettingsDialog
          svgMode={svgMode}
          setSvgMode={setSvgMode}
          svgUnits={svgUnits}
          setSvgUnits={setSvgUnits}
          dxfMode={dxfMode}
          setDxfMode={setDxfMode}
          dxfUnits={dxfUnits}
          setDxfUnits={setDxfUnits}
          pdf={pdfSettings}
          setPdf={(patch) => setPdfSettings((current) => ({ ...current, ...patch }))}
          batchFormat={batchFormat}
          setBatchFormat={setBatchFormat}
          gerberProfile={gerberProfile}
          setGerberProfile={setGerberProfile}
          arrangement={arrangement}
          setArrangement={setArrangement}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {pdfExport && (
        <PdfExportDialog
          pdf={pdfSettings}
          setPdf={(patch) => setPdfSettings((current) => ({ ...current, ...patch }))}
          mapArrowheads={preferences.mapPdfArrowheads}
          setMapArrowheads={(patch) =>
            updatePreferences((current) => ({
              mapPdfArrowheads: { ...current.mapPdfArrowheads, ...patch },
            }))
          }
          name={pdfName}
          kind={pdfExport.kind}
          onClose={() => setPdfExport(null)}
          onExport={confirmPdfExport}
        />
      )}
      <aside className={styles.sidebar} aria-label="Layers and inspector">
        <LayersPanel
          onStencilEdit={(layerId, operationId) => {
            selectLayer(layerId);
            setStencilOperationRequest({ layerId, operationId, nonce: crypto.randomUUID() });
          }}
          onStencilToggle={toggleReplacement}
          stencilDisabled={busy || exporting || replacementApplying}
          ratio={preferences.layerSplit}
          onRatio={(ratio) => updatePreferences({ layerSplit: ratio })}
          layers={board.layers}
          selected={selected}
          selectedIds={selectedIds}
          onSelect={selectLayer}
          hasObjectSelection={hasObjectSelection}
          onSelectObjects={(id) => viewerCommands.current?.selectLayerObjects(id)}
          onUpdate={updateLayer}
          onRemove={removeLayers}
          onReorder={reorder}
          onExport={save}
          canExport={!busy && !exporting && !replacementApplying}
          onCopyLayers={copyLayers}
          canCopyLayers={!busy && !exporting && !replacementApplying}
          onCreate={createLayer}
          canCreate={
            !busy && !exporting && !replacementApplying && layerCount.current < importLimits.files
          }
          onPaste={requestPaste}
          canPaste={!busy && !exporting && !replacementApplying && !!artworkClipboard}
          onFiles={(files) => receiveFiles(selectedFiles(files))}
          details={
            <section className={styles.inspector} aria-label="Layer inspector">
              {inspected ? (
                <>
                  {inspected.archivePath && <p>{inspected.archivePath}</p>}
                  {inspected.boundsMm && (
                    <dl>
                      <dt>Bounds mm</dt>
                      <dd>
                        ({inspected.boundsMm.min.x.toFixed(3)},{' '}
                        {inspected.boundsMm.min.y.toFixed(3)})–(
                        {inspected.boundsMm.max.x.toFixed(3)}, {inspected.boundsMm.max.y.toFixed(3)}
                        )
                      </dd>
                      <dt>Size mm</dt>
                      <dd>
                        {(inspected.boundsMm.max.x - inspected.boundsMm.min.x).toFixed(3)} ×{' '}
                        {(inspected.boundsMm.max.y - inspected.boundsMm.min.y).toFixed(3)}
                      </dd>
                      <dt>Area mm²</dt>
                      <dd>{inspected.geometry?.areaMm2.toFixed(6)}</dd>
                      <dt>Topology</dt>
                      <dd>
                        {inspected.geometry?.components} components · {inspected.geometry?.holes}{' '}
                        holes
                      </dd>
                      <dt>Curves</dt>
                      <dd>
                        {inspected.geometry?.approximated
                          ? `Approximated ≤ ${inspected.geometry.toleranceMm} mm`
                          : 'Exact boundaries'}
                      </dd>
                      <dt>Processing</dt>
                      <dd>{inspected.processingMs?.toFixed(2) ?? '—'} ms</dd>
                      <dt>Load time</dt>
                      <LayerLoadTime timing={inspected.loadTiming} />
                    </dl>
                  )}
                  {Object.keys(inspected.attributes).length > 0 && (
                    <>
                      <h3>File attributes</h3>
                      <dl>
                        {Object.entries(inspected.attributes).map(([name, fields]) => (
                          <div key={name}>
                            <dt>{name}</dt>
                            <dd>{fields.join(', ') || '(empty)'}</dd>
                          </div>
                        ))}
                      </dl>
                    </>
                  )}
                  {attributeObjects.length > 0 && (
                    <>
                      <h3>Object attributes</h3>
                      {attributeObjects.length > 20 && (
                        <p>20 of {attributeObjects.length} source records</p>
                      )}
                      <dl>
                        {attributeObjects.slice(0, 20).map(([key, object]) => (
                          <div key={key}>
                            <dt>
                              Line {object.span.startLine} · D{object.aperture ?? 'region'}
                            </dt>
                            <dd>
                              {Object.entries(object.objectAttributes)
                                .map(([name, fields]) => `${name}: ${fields.join(', ')}`)
                                .join(' · ')}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </>
                  )}
                </>
              ) : (
                <p>Select a layer or use Inspect on the canvas.</p>
              )}
            </section>
          }
        />
      </aside>
      <PaneBoundary label="Resize left pane" edge="left" size={leftWidth} onSize={setLeftWidth} />
      <section
        aria-label="Aligned Gerber preview"
        className={`${styles.preview} ${dragActive ? styles.dragActive : ''}`}
        onDragOver={(event) => {
          if (!Array.from(event.dataTransfer.types).includes('Files')) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setDragActive(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            setDragActive(false);
        }}
        onDrop={(event) => {
          if (!event.dataTransfer.files.length) return;
          event.preventDefault();
          setDragActive(false);
          receiveFiles(selectedFiles(event.dataTransfer.files));
        }}
      >
        <Viewer
          stencilOperationRequest={stencilOperationRequest}
          preferences={preferences}
          onPreferences={updatePreferences}
          onShowPreferences={() => setPreferencesOpen(true)}
          key={projectEpoch}
          board={board}
          centroidSets={centroidSets}
          centroidUnitSources={centroidUnitSources.current}
          onImportCentroids={projectKind ? undefined : chooseCentroidFiles}
          onExportCentroidMap={(format, points, sourceName, side, layout) => {
            const stem = sourceName.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-');
            const filename = `${stem || 'centroids'}-${side}-map.${format}`;
            const request = {
              format,
              points,
              layout,
              sourceName,
              side,
              layers: exportSnapshot(board.layers),
            };
            if (format === 'pdf') {
              setPdfExport({ kind: 'map', name: filename, request });
              return;
            }
            void runExport(
              (signal) => exportMapInWorker(request, signal),
              filename,
              'image/svg+xml',
              `Map exported: ${filename}`,
            );
          }}
          onCentroidChange={(owner, next, unitSource) => {
            if (busy || projectController.current || !currentCentroids.current.includes(owner))
              return;
            if (next && unitSource) centroidUnitSources.current.set(next.points, unitSource);
            publishCentroids(
              currentCentroids.current.flatMap((set) =>
                set === owner ? (next ? [next] : []) : [set],
              ),
            );
          }}
          initialProjectView={initialProjectView}
          onProjectView={captureProjectView}
          onInspect={selectLayer}
          activeLayerId={selected}
          selectedLayerIds={selectedIds}
          onObjectSelectionChange={setHasObjectSelection}
          handleRef={viewerCommands}
          editing={{
            disabled: busy || exporting || replacementApplying,
            onAction: editArtwork,
            onDrawings: applyDrawings,
            onArray: applyMaterialArray,
            onStencil: applyStencil,
            onPlace: placeSelection,
            onGerberAnchor: (target, point) => {
              if (busy || exporting || replacementApplying || replacementController.current)
                return false;
              const match = /^item-(\d+)$/.exec(target.ids[0] ?? '');
              if (target.ids.length !== 1 || !match || !selectionIsCurrent([target])) {
                setStatus('Select one current pad to set its Gerber reference.');
                return false;
              }
              try {
                const geometry = setGerberAnchor(target.geometry, Number(match[1]), point);
                const label = 'Set Gerber reference point';
                publishArtworkEdit(
                  label,
                  board.layers.map((layer) =>
                    layer.id === target.layerId ? { ...layer, geometry } : layer,
                  ),
                  selected,
                  selectedIds,
                );
                setStatus('Gerber reference point saved.');
                return true;
              } catch (error) {
                setStatus(error instanceof Error ? error.message : String(error));
                return false;
              }
            },
            onMirror: (targets, axis, keepOriginals) => {
              void placeSelection('mirror', targets, { axis, keepOriginals });
            },
            onCopyBase: (targets, base) => {
              if (busy || exporting || replacementApplying || replacementController.current) return;
              if (!selectionIsCurrent(targets)) {
                setStatus('Selection is stale.');
                return;
              }
              try {
                setArtworkClipboard(mergeArtworkSubsets(targets));
                clipboardBase.current = base;
                setStatus('Copied artwork to the clipboard with a base point.');
              } catch (error) {
                setStatus(error instanceof Error ? error.message : String(error));
              }
            },
            onPasteAt: (point) => {
              void pasteAtPoint(point);
            },
            clipboardBase: artworkClipboard ? clipboardBase.current : undefined,
            hasClipboard: !!artworkClipboard,
            canPaste,
            describeUndoHistory: () => describeArtworkHistory(artworkHistory),
            historyActions: [
              {
                label: 'Undo',
                disabled: busy || exporting || replacementApplying || !artworkHistory.past.length,
                run: () => replayArtwork('undo'),
              },
              {
                label: 'Redo',
                disabled: busy || exporting || replacementApplying || !artworkHistory.future.length,
                run: () => replayArtwork('redo'),
              },
            ],
            canCreate: layerCount.current < importLimits.files,
            onPaste: () => pasteToLayer(),
            onReplacement: applyReplacement,
            onReplacementToggle: toggleReplacement,
          }}
          menuHost={menuHost}
          selectionStatusHost={selectionStatusHost}
          applicationMenus={[
            {
              label: 'File',
              actions: [
                {
                  label: 'New project',
                  run: newProject,
                  disabled: busy || exporting || replacementApplying,
                },
                {
                  label: 'Open project…',
                  run: () => projectInput.current?.click(),
                  disabled: busy || exporting || replacementApplying,
                },
                {
                  label: 'Save project',
                  run: () => {
                    void saveProject();
                  },
                  disabled: busy || exporting || replacementApplying,
                },
                {
                  label: 'Save project as…',
                  run: () => {
                    void saveProject(true);
                  },
                  disabled: busy || exporting || replacementApplying,
                },
                {
                  label: 'Import artwork or NC drill files…',
                  run: () => input.current?.click(),
                  disabled: !!projectKind,
                },
                {
                  label: 'Import pick and place…',
                  run: chooseCentroidFiles,
                  disabled: !!projectKind,
                },
                {
                  label: 'Import / simplify DXF…',
                  run: () => {
                    setDxfFile(null);
                    setDxfOpen(true);
                  },
                  disabled: busy || exporting || replacementApplying,
                },
                {
                  label: 'Preferences…',
                  run: () => setPreferencesOpen(true),
                },
                {
                  label: 'New layer',
                  run: createLayer,
                  disabled:
                    busy ||
                    exporting ||
                    replacementApplying ||
                    layerCount.current >= importLimits.files,
                },
                {
                  label: 'About',
                  run: () => setAboutOpen(true),
                },
              ],
            },
            {
              label: 'Export',
              actions: [
                {
                  label: 'Export visible SVG',
                  run: () => saveBoard('svg'),
                  disabled:
                    busy ||
                    exporting ||
                    replacementApplying ||
                    !board.layers.some((l) => l.visible && l.geometry?.boundsMm),
                },
                {
                  label: 'Export visible DXF',
                  run: () => saveBoard('dxf'),
                  disabled:
                    busy ||
                    exporting ||
                    replacementApplying ||
                    !board.layers.some((l) => l.visible && l.geometry?.boundsMm),
                },
                {
                  label: 'Export visible Gerber',
                  run: () => saveBoard('gbr'),
                  disabled:
                    busy ||
                    exporting ||
                    replacementApplying ||
                    !board.layers.some((l) => l.visible && hasGerberArtwork(l)),
                },
                {
                  label: 'Export visible PDF',
                  run: () => saveBoard('pdf'),
                  disabled:
                    busy ||
                    exporting ||
                    replacementApplying ||
                    !board.layers.some((l) => l.visible && l.geometry?.boundsMm),
                },
                {
                  label: 'Export ZIP',
                  run: saveZip,
                  disabled:
                    busy ||
                    exporting ||
                    replacementApplying ||
                    !board.layers.some((l) => l.visible && l.geometry?.boundsMm),
                },
                { label: 'Export settings…', run: () => setSettingsOpen(true) },
              ],
            },
          ]}
        />
        {((!board.layers.length && !centroidSets.length) || dragActive) && (
          <button
            type="button"
            className={styles.dropPrompt}
            onClick={() => input.current?.click()}
          >
            {dragActive
              ? 'Drop artwork, pick and place or project files'
              : 'Drop artwork, pick and place or project files here, or choose files'}
          </button>
        )}
      </section>
      <footer className={styles.status} data-tooltip-avoid>
        <div className={styles.selectionStatusHost} ref={setSelectionStatusHost} />
        <div
          className={styles.statusContent}
          role="status"
          aria-label="Import status"
          aria-live="polite"
          aria-busy={busy}
        >
          <Tooltip asChild description={status}>
            <span className={styles.statusMessage}>{status}</span>
          </Tooltip>
          {(busy || exporting || replacementApplying) && (
            <div className={styles.activity}>
              {busy && (
                <>
                  <span className={styles.activityElapsed}>{importSeconds} s elapsed</span>
                  <span className={styles.activityPercent}>
                    {importPercent === undefined ? null : `Stage ${importPercent}%`}
                  </span>
                </>
              )}
              <progress
                aria-label={
                  busy
                    ? projectKind
                      ? 'Project progress'
                      : 'Import progress'
                    : replacementApplying
                      ? 'Pattern operation progress'
                      : 'Export progress'
                }
                max={100}
                value={busy ? importPercent : undefined}
                aria-valuetext={
                  busy && importPercent !== undefined
                    ? `${importPercent}% of displayed stage`
                    : undefined
                }
              />
              {busy && (
                <button type="button" onClick={cancel}>
                  {projectKind ? 'Cancel project operation' : 'Cancel import'}
                </button>
              )}
              {exporting && (
                <button type="button" onClick={() => exportController.current?.abort()}>
                  Cancel export
                </button>
              )}
              {replacementApplying && (
                <button type="button" onClick={() => replacementController.current?.abort()}>
                  Cancel pattern operation
                </button>
              )}
            </div>
          )}
          {bounds && (
            <span>
              Bounds: ({bounds.min.x.toFixed(3)}, {bounds.min.y.toFixed(3)})–(
              {bounds.max.x.toFixed(3)}, {bounds.max.y.toFixed(3)}) mm · Y up
            </span>
          )}
        </div>
        <Tooltip
          asChild
          description={
            snapShortcut ? `Snap to geometry (${snapShortcut} on canvas)` : 'Snap to geometry'
          }
        >
          <button
            className={styles.statusToggle}
            type="button"
            aria-pressed={preferences.snapping}
            onClick={() => updatePreferences((current) => ({ snapping: !current.snapping }))}
          >
            Snap
          </button>
        </Tooltip>
        {/* The toggle explains how to turn tips back on even when the app-wide setting is off. */}
        <TipsEnabled.Provider value={true}>
          <Tooltip
            asChild
            description={preferences.tipsEnabled ? 'Hide tooltips' : 'Show tooltips'}
          >
            <button
              className={styles.statusToggle}
              type="button"
              aria-pressed={preferences.tipsEnabled}
              onClick={() =>
                updatePreferences((current) => ({ tipsEnabled: !current.tipsEnabled }))
              }
            >
              Tips
            </button>
          </Tooltip>
        </TipsEnabled.Provider>
        <Tooltip asChild description="View the Gerber Studio source on GitHub">
          <a
            className={styles.sourceLink}
            href={gerberStudioSourceUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            GitHub
          </a>
        </Tooltip>
      </footer>
    </main>
  );
  return <TipsEnabled.Provider value={preferences.tipsEnabled}>{workspace}</TipsEnabled.Provider>;
}
