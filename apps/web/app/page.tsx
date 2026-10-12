'use client';

import { type DxfOptions, exportDxfLayers } from '@gerber-studio/exporter-dxf';
import { exportSvgLayers, type SvgOptions } from '@gerber-studio/exporter-svg';
import {
  type GeometryDocument,
  type ProcessingProgress,
  selectionItems,
} from '@gerber-studio/geometry';
import type { ArtworkReplacement, BoardLayer } from '@gerber-studio/shared';
import { useEffect, useRef, useState } from 'react';
import { artworkSubset, pasteArtwork } from '../artwork/geometry';
import { emptyArtworkHistory, recordArtworkEdit, replayArtworkEdit } from '../artwork/history';
import {
  copySelectedLayers,
  newArtworkLayer,
  nextArtworkLayerName,
  transferToNewLayer,
} from '../artwork/layers';
import { bakeReplacements, replacementLayer } from '../artwork/operations';
import { replacementInWorker } from '../artwork/replacement-worker';
import { type ArtworkAction, isEditingText } from '../artwork/types';
import type { BatchOptions } from '../export/batch';
import { ExportSettingsDialog } from '../export/ExportSettingsDialog';
import { PdfExportDialog } from '../export/PdfExportDialog';
import type { PdfPrintSettings } from '../export/PdfSettingsFields';
import { exportInWorker, exportPdfInWorker } from '../export/worker';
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
import { progressPercent } from '../import/progress';
import { processInWorker } from '../import/worker';
import { LayersPanel } from '../layers/LayersPanel';
import { type LayerDrop, reorderLayer } from '../layers/order';
import { PaneBoundary } from '../viewer/PaneBoundary';
import { Viewer } from '../viewer/Viewer';
import styles from './page.module.css';

function download(data: string | Uint8Array<ArrayBuffer>, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Give the browser time to start consuming the Blob before releasing its session URL.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// Owns session data and publishes board edits; the viewer owns transient camera/tool state.
export default function Home() {
  const [leftWidth, setLeftWidth] = useState(280);
  const [board, setBoard] = useState(emptyBoard);
  const [artworkHistory, setArtworkHistory] = useState(emptyArtworkHistory);
  const [artworkClipboard, setArtworkClipboard] = useState<GeometryDocument | null>(null);
  // Active inspection is separate from the layer group selected for bulk actions.
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const selectLayer = (id: string | null, ids: readonly string[] = id ? [id] : []) => {
    setSelected(id);
    setSelectedIds(ids);
  };
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [replacementApplying, setReplacementApplying] = useState(false);
  const [importSeconds, setImportSeconds] = useState(0);
  const [importPercent, setImportPercent] = useState<number | undefined>();
  const [status, setStatus] = useState('Choose or drop Gerber files.');
  const [svgMode, setSvgMode] = useState<'artwork' | 'outlines'>('artwork');
  const [svgUnits, setSvgUnits] = useState<'mm' | 'in'>('mm');
  const [dxfMode, setDxfMode] = useState<'outlines' | 'filled'>('outlines');
  const [dxfUnits, setDxfUnits] = useState<'mm' | 'in'>('mm');
  const [menuHost, setMenuHost] = useState<HTMLDivElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [batchFormat, setBatchFormat] = useState<'svg' | 'dxf' | 'pdf'>('svg');
  const [pdfSettings, setPdfSettings] = useState<PdfPrintSettings>({
    mode: 'outlines',
    pageSize: 'artwork',
    orientation: 'portrait',
    scale: 'actual',
    marginMm: 0,
    strokeWidthMm: 0.05,
  });
  // A pending modal owns the clicked layer snapshot; confirming later cannot export a different board.
  const [pdfExport, setPdfExport] = useState<
    | { kind: 'file'; layers: readonly BoardLayer<GeometryDocument>[]; name: string | null }
    | { kind: 'zip'; layers: readonly BoardLayer<GeometryDocument>[]; options: BatchOptions }
    | null
  >(null);
  const [arrangement, setArrangement] = useState<'individual' | 'grouped'>('individual');
  const exportController = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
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
    },
    [],
  );
  const importBatch = (files: readonly ImportFile[]) => {
    if (replacementController.current) {
      setStatus('Wait for the pattern operation before importing.');
      return;
    }
    if (!files.length) return;
    // Cancellation invalidates queued batches as well as callbacks from the currently running Workers.
    const token = generation.current;
    pending.current++;
    setBusy(true);
    queue.current = queue.current
      .then(async () => {
        if (token !== generation.current) return;
        const capacity = Math.max(0, importLimits.files - layerCount.current);
        if (!capacity) {
          setStatus('32 layer limit reached; remove layers before importing.');
          return;
        }
        // Every input yields at least one entry or failure row, so later roots cannot fit.
        const candidates = files.slice(0, capacity);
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
        const chosen = expanded.slice(0, capacity),
          omitted = expanded.length - chosen.length + files.length - candidates.length;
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
              `File ${index + 1}/${chosen.length} · ${current.name} · ${current.message} · ${completedFiles}/${chosen.length} files complete · ${active.size} active`,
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
            process: (source, file, index) =>
              processInWorker(source, abort.signal, (message, progress) => {
                if (!active.has(index)) return;
                active.set(index, { name: file.name, message, ...(progress ? { progress } : {}) });
                report();
              }),
          });
          if (token !== generation.current) return;
          // Append only a fully settled batch; partial cancelled work must never enter the board/history.
          setArtworkHistory(emptyArtworkHistory);
          layerCount.current += layers.length;
          names.current = [...names.current, ...layers.map((l) => l.sourceName)];
          setBoard((current) => withLayers([...current.layers, ...layers]));
          selectLayer(layers.find((l) => l.state === 'ready')?.id ?? layers[0]?.id ?? null);
          const rejected = layers.filter((l) => l.state === 'error').length + omitted;
          setStatus(
            `${layers.length - (rejected - omitted)} imported, ${rejected} rejected, ${duplicate} duplicate names retained${omitted ? ` · ${omitted} inputs/entries exceed the layer limit` : ''}.`,
          );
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
    setStatus('Import cancelled; existing layers retained.');
  };
  const updateLayer = (id: string, patch: Partial<BoardLayer<GeometryDocument>>) => {
    if (replacementController.current) return;
    setBoard((current) =>
      withLayers(current.layers.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer))),
    );
  };
  // Removing a layer breaks artwork-history ownership, so discard transactions before changing membership.
  const removeLayers = (ids: readonly string[]) => {
    if (replacementController.current) return;
    setArtworkHistory(emptyArtworkHistory);
    const remaining = board.layers.filter((layer) => !ids.includes(layer.id));
    if (selected && ids.includes(selected)) {
      const next = remaining.at(-1)?.id ?? null;
      selectLayer(next);
    } else {
      setSelectedIds((current) => current.filter((id) => !ids.includes(id)));
    }
    setBoard((current) => {
      const layers = current.layers.filter((layer) => !ids.includes(layer.id));
      layerCount.current = layers.length;
      names.current = layers.map((layer) => layer.sourceName);
      return withLayers(layers);
    });
  };
  // Publish multi-layer edits and their history together, including the active-layer destination.
  const publishArtworkEdit = (
    label: string,
    layers: readonly BoardLayer<GeometryDocument>[],
    active: string | null,
  ) => {
    setArtworkHistory((current) =>
      recordArtworkEdit(current, label, board.layers, layers, selected, active),
    );
    layerCount.current = layers.length;
    names.current = layers.map((layer) => layer.sourceName);
    setBoard(withLayers(layers));
    selectLayer(active);
  };
  const replayArtwork = (direction: 'undo' | 'redo') => {
    if (busy || exporting || replacementApplying) return;
    try {
      const restored = replayArtworkEdit(artworkHistory, board.layers, direction);
      if (!restored) return;
      setArtworkHistory(restored.history);
      layerCount.current = restored.layers.length;
      names.current = restored.layers.map((layer) => layer.sourceName);
      setBoard(withLayers(restored.layers));
      selectLayer(restored.active);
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
      setStatus('32 layer limit reached; remove layers before creating a layer.');
      return;
    }
    const layer = newArtworkLayer(crypto.randomUUID(), nextArtworkLayerName(board.layers));
    publishArtworkEdit('New layer', [...board.layers, layer], layer.id);
    setStatus(`Created ${layer.displayName}.`);
  };
  // Prepare all copies before publishing: a failed union/capacity check leaves originals untouched.
  const copyLayers = (merge: boolean) => {
    if (busy || exporting || replacementApplying) return;
    try {
      const layers = copySelectedLayers(
        board.layers,
        selectedIds,
        merge,
        () => crypto.randomUUID(),
        importLimits.files,
      );
      const copies = layers.slice(board.layers.length);
      publishArtworkEdit(
        merge ? 'Merge layer copies' : 'Duplicate layers',
        layers,
        copies.at(-1)?.id ?? null,
      );
      setSelectedIds(copies.map((layer) => layer.id));
      setStatus(
        merge
          ? `Merged ${selectedIds.length} layer copies into ${copies[0]?.displayName}. Originals retained.`
          : `Duplicated ${copies.length} layers.`,
      );
    } catch (error) {
      setStatus(`Layer copy failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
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
      if (action === 'copyToNew' || action === 'moveToNew') {
        const id = crypto.randomUUID();
        const layers = transferToNewLayer(
          board.layers,
          layerId,
          geometry,
          ids,
          id,
          action === 'moveToNew',
          importLimits.files,
        );
        publishArtworkEdit(
          action === 'moveToNew' ? 'Move to new layer' : 'Copy to new layer',
          layers,
          id,
        );
        setStatus(
          `${action === 'moveToNew' ? 'Moved' : 'Copied'} ${new Set(ids).size} artwork items to ${layers.at(-1)?.displayName}.`,
        );
        return;
      }
      const chosen = new Set(ids);
      const copied = artworkSubset(geometry, ids);
      const remaining =
        action === 'cut'
          ? artworkSubset(
              geometry,
              selectionItems(geometry)
                .filter((item) => !chosen.has(item.id))
                .map((item) => item.id),
            )
          : null;
      setArtworkClipboard(copied);
      if (remaining)
        publishArtworkEdit(
          'Cut artwork',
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
      setStatus(`${action === 'cut' ? 'Cut' : 'Copied'} ${new Set(ids).size} artwork items.`);
    } catch (error) {
      setStatus(
        `Artwork ${action} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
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
      const geometry = await replacementInWorker(
        { kind: 'replay', base: layer.artworkReplacementBase ?? layer.geometry, operations },
        controller.signal,
      );
      if (controller.signal.aborted) return false;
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
  const settings: SvgOptions = { mode: svgMode, units: svgUnits };
  const dxfSettings: DxfOptions = { mode: dxfMode, units: dxfUnits };
  // An explicit per-layer export includes that layer even when hidden; grouped exports honour visibility.
  const save = (id: string, type: 'svg' | 'dxf' | 'pdf') => {
    if (replacementController.current || exportController.current || busy) return;
    const layer = board.layers.find((l) => l.id === id);
    if (!layer?.geometry?.boundsMm) return;
    const name =
      (layer.displayName.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*]/g, '_') || 'layer') +
      `.${type}`;
    if (type === 'pdf') {
      void savePdf([{ ...layer, visible: true }], name);
      return;
    }
    try {
      const data =
        type === 'svg'
          ? exportSvgLayers([{ ...layer, visible: true }], settings)
          : exportDxfLayers([{ ...layer, visible: true }], dxfSettings);
      download(data, name, type === 'svg' ? 'image/svg+xml' : 'application/dxf');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Export failed.');
    }
  };
  const saveBoard = (type: 'svg' | 'dxf' | 'pdf') => {
    if (replacementController.current || exportController.current || busy) return;
    if (type === 'pdf') {
      savePdf(board.layers, null);
      return;
    }
    try {
      if (type === 'svg')
        download(exportSvgLayers(board.layers, settings), `board-${svgMode}.svg`, 'image/svg+xml');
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
  // Workers need resolved artwork and diagnostics, not original source text or parser/object snapshots.
  const exportSnapshot = (layers: readonly BoardLayer<GeometryDocument>[]) =>
    layers.map((layer) => ({
      ...layer,
      source: '',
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
  const saveZip = () => {
    const request = {
      layers: exportSnapshot(board.layers),
      options: {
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
  const inspected = board.layers.find((l) => l.id === selected),
    bounds = board.boundsMm;
  // Repeated/block-expanded operands may share metadata; deduplicate the compact source summary only.
  const attributeObjects = [
    ...new Map(
      (inspected?.objectMetadata ?? [])
        .filter((object) => Object.keys(object.objectAttributes).length > 0)
        .map(
          (object) =>
            [
              JSON.stringify([object.span.startOffset, object.aperture, object.objectAttributes]),
              object,
            ] as const,
        ),
    ).entries(),
  ];
  return (
    <main
      className={styles.workspace}
      style={{ gridTemplateColumns: `${leftWidth}px 6px minmax(0, 1fr)` }}
      onPasteCapture={(event) => {
        if (!isEditingText(event.target) && canPaste) {
          event.preventDefault();
          pasteToLayer();
        }
      }}
      onKeyDown={(event) => {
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
          pasteToLayer();
        }
      }}
    >
      <header className={styles.header}>
        <h1>Gerber Studio</h1>
        <div ref={setMenuHost} className={styles.menuHost} />
        <input
          ref={input}
          className={styles.fileInput}
          aria-label="Choose Gerber files"
          type="file"
          multiple
          onChange={(event) => {
            if (event.target.files) importBatch(selectedFiles(event.target.files));
            event.target.value = '';
          }}
        />
      </header>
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
          arrangement={arrangement}
          setArrangement={setArrangement}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {pdfExport && (
        <PdfExportDialog
          pdf={pdfSettings}
          setPdf={(patch) => setPdfSettings((current) => ({ ...current, ...patch }))}
          name={pdfName}
          zip={pdfExport.kind === 'zip'}
          onClose={() => setPdfExport(null)}
          onExport={confirmPdfExport}
        />
      )}
      <aside className={styles.sidebar} aria-label="Layers and inspector">
        <LayersPanel
          layers={board.layers}
          selected={selected}
          selectedIds={selectedIds}
          onSelect={selectLayer}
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
          onPaste={pasteToLayer}
          canPaste={!busy && !exporting && !replacementApplying && !!artworkClipboard}
          onFiles={(files) => importBatch(selectedFiles(files))}
          details={
            <section className={styles.inspector} aria-label="Layer inspector">
              {inspected ? (
                <>
                  <strong>{inspected.displayName}</strong>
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
      <PaneBoundary label="Resize left pane" side="left" width={leftWidth} onWidth={setLeftWidth} />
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
          importBatch(selectedFiles(event.dataTransfer.files));
        }}
      >
        <Viewer
          board={board}
          onInspect={selectLayer}
          activeLayerId={selected}
          editing={{
            disabled: busy || exporting || replacementApplying,
            onAction: editArtwork,
            canPaste,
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
          applicationMenus={[
            {
              label: 'File',
              actions: [
                { label: 'Open…', run: () => input.current?.click() },
                {
                  label: 'New layer',
                  run: createLayer,
                  disabled:
                    busy ||
                    exporting ||
                    replacementApplying ||
                    layerCount.current >= importLimits.files,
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
        {(!board.layers.length || dragActive) && (
          <button
            type="button"
            className={styles.dropPrompt}
            onClick={() => input.current?.click()}
          >
            {dragActive ? 'Drop files to append layers' : 'Drop Gerber files here or choose files'}
          </button>
        )}
      </section>
      <footer
        className={styles.status}
        role="status"
        aria-label="Import status"
        aria-live="polite"
        aria-busy={busy}
      >
        <span className={styles.statusMessage} title={status}>
          {status}
        </span>
        {(busy || exporting || replacementApplying) && (
          <div className={styles.activity}>
            {busy && <span>{importSeconds} s elapsed</span>}
            {busy && importPercent !== undefined && <span>Stage {importPercent}%</span>}
            <progress
              aria-label={
                busy
                  ? 'Import progress'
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
                Cancel import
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
      </footer>
    </main>
  );
}
