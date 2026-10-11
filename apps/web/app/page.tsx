'use client';

import { type DxfOptions, exportDxfLayers } from '@gerber-studio/exporter-dxf';
import { exportSvgLayers, type SvgOptions } from '@gerber-studio/exporter-svg';
import type { GeometryDocument } from '@gerber-studio/geometry';
import type { BoardLayer } from '@gerber-studio/shared';
import { useEffect, useRef, useState } from 'react';
import { exportInWorker } from '../export/worker';
import { expandArchives } from '../import/archive';
import { extractInWorker } from '../import/archive-worker';
import {
  emptyBoard,
  type ImportFile,
  importFiles,
  importLimits,
  selectedFiles,
  withLayers,
} from '../import/board';
import { layerKinds } from '../import/classification';
import { isDiagnosticVisible } from '../import/config';
import { processInWorker } from '../import/worker';
import { Viewer } from '../viewer/Viewer';
import styles from './page.module.css';

function download(data: string | Uint8Array<ArrayBuffer>, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function Home() {
  const [board, setBoard] = useState(emptyBoard);
  const [selected, setSelected] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Choose or drop Gerber files.');
  const [svgMode, setSvgMode] = useState<'artwork' | 'outlines'>('artwork');
  const [svgUnits, setSvgUnits] = useState<'mm' | 'in'>('mm');
  const [dxfMode, setDxfMode] = useState<'outlines' | 'filled'>('outlines');
  const [dxfUnits, setDxfUnits] = useState<'mm' | 'in'>('mm');
  const [exporting, setExporting] = useState(false);
  const [batchFormat, setBatchFormat] = useState<'svg' | 'dxf'>('svg');
  const [arrangement, setArrangement] = useState<'individual' | 'grouped'>('individual');
  const exportController = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const queue = useRef(Promise.resolve());
  const layerCount = useRef(0),
    pending = useRef(0),
    generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const names = useRef<readonly string[]>([]);
  useEffect(
    () => () => {
      generation.current++;
      controller.current?.abort();
      exportController.current?.abort();
    },
    [],
  );
  const importBatch = (files: readonly ImportFile[]) => {
    if (!files.length) return;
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
        const expanded = await expandArchives(candidates, {
          signal: abort.signal,
          extract: (bytes) => extractInWorker(bytes, abort.signal, setStatus),
        });
        const chosen = expanded.slice(0, capacity),
          omitted = expanded.length - chosen.length + files.length - candidates.length;
        let currentName = '';
        const duplicate = chosen.filter(
          (file, index) =>
            names.current.includes(file.name) ||
            chosen.slice(0, index).some((previous) => previous.name === file.name),
        ).length;
        try {
          const layers = await importFiles(chosen, () => crypto.randomUUID(), layerCount.current, {
            signal: abort.signal,
            onProgress: (completed, total, name) => {
              currentName = name;
              setStatus(`${completed}/${total} · Reading ${name}`);
            },
            process: (source) =>
              processInWorker(source, abort.signal, (message) =>
                setStatus(`${currentName} · ${message}`),
              ),
          });
          if (token !== generation.current) return;
          layerCount.current += layers.length;
          names.current = [...names.current, ...layers.map((l) => l.sourceName)];
          setBoard((current) => withLayers([...current.layers, ...layers]));
          setSelected(layers.find((l) => l.state === 'ready')?.id ?? layers[0]?.id ?? null);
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
  const updateLayer = (id: string, patch: Partial<BoardLayer<GeometryDocument>>) =>
    setBoard((current) =>
      withLayers(current.layers.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer))),
    );
  const removeLayer = (id: string) =>
    setBoard((current) => {
      const layers = current.layers.filter((l) => l.id !== id);
      layerCount.current = layers.length;
      names.current = layers.map((l) => l.sourceName);
      if (selected === id) setSelected(null);
      return withLayers(layers);
    });
  const moveLayer = (id: string, delta: number) =>
    setBoard((current) => {
      const layers = [...current.layers],
        index = layers.findIndex((l) => l.id === id),
        next = index + delta;
      if (index < 0 || next < 0 || next >= layers.length) return current;
      const layer = layers[index];
      if (!layer) return current;
      layers.splice(index, 1);
      layers.splice(next, 0, layer);
      return withLayers(layers);
    });
  const settings: SvgOptions = { mode: svgMode, units: svgUnits };
  const dxfSettings: DxfOptions = { mode: dxfMode, units: dxfUnits };
  const save = (id: string, type: 'svg' | 'dxf') => {
    const layer = board.layers.find((l) => l.id === id);
    if (!layer?.geometry?.boundsMm) return;
    try {
      const data =
        type === 'svg'
          ? exportSvgLayers([{ ...layer, visible: true }], settings)
          : exportDxfLayers([{ ...layer, visible: true }], dxfSettings);
      const name =
        (layer.displayName.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*]/g, '_') || 'layer') +
        `.${type}`;
      download(data, name, type === 'svg' ? 'image/svg+xml' : 'application/dxf');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Export failed.');
    }
  };
  const saveBoard = (type: 'svg' | 'dxf') => {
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
  const saveZip = async () => {
    const abort = new AbortController();
    exportController.current = abort;
    setExporting(true);
    try {
      const bytes = await exportInWorker(
        {
          layers: board.layers.map((layer) => ({
            ...layer,
            source: '',
            parseResult: null,
            objectMetadata: [],
          })),
          options: { format: batchFormat, arrangement, svg: settings, dxf: dxfSettings },
        },
        abort.signal,
        setStatus,
      );
      if (abort.signal.aborted) return;
      download(
        Uint8Array.from(bytes),
        `board-${arrangement}-${batchFormat}.zip`,
        'application/zip',
      );
      setStatus('ZIP exported; report.json includes every layer and diagnostic.');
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
  const inspected = board.layers.find((l) => l.id === selected),
    bounds = board.boundsMm;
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
    <main className={styles.workspace}>
      <header className={styles.header}>
        <h1>Gerber Studio</h1>
        <button type="button" onClick={() => input.current?.click()}>
          Choose files
        </button>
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
        <button type="button" disabled={!busy} onClick={cancel}>
          Cancel import
        </button>
        <label>
          SVG{' '}
          <select
            aria-label="SVG mode"
            value={svgMode}
            onChange={(e) => setSvgMode(e.target.value as 'artwork' | 'outlines')}
          >
            <option value="artwork">Artwork</option>
            <option value="outlines">Outlines</option>
          </select>
        </label>
        <label>
          Units{' '}
          <select
            aria-label="SVG units"
            value={svgUnits}
            onChange={(e) => setSvgUnits(e.target.value as 'mm' | 'in')}
          >
            <option value="mm">mm</option>
            <option value="in">in</option>
          </select>
        </label>
        <button
          type="button"
          disabled={!board.layers.some((l) => l.visible && l.geometry?.boundsMm)}
          onClick={() => saveBoard('svg')}
        >
          Export visible SVG
        </button>
        <label>
          DXF{' '}
          <select
            aria-label="DXF mode"
            value={dxfMode}
            onChange={(e) => setDxfMode(e.target.value as 'outlines' | 'filled')}
          >
            <option value="outlines">Outlines</option>
            <option value="filled">Filled HATCH</option>
          </select>
        </label>
        <label>
          Units{' '}
          <select
            aria-label="DXF units"
            value={dxfUnits}
            onChange={(e) => setDxfUnits(e.target.value as 'mm' | 'in')}
          >
            <option value="mm">mm</option>
            <option value="in">in</option>
          </select>
        </label>
        <button
          type="button"
          disabled={!board.layers.some((l) => l.visible && l.geometry?.boundsMm)}
          onClick={() => saveBoard('dxf')}
        >
          Export visible DXF
        </button>
      </header>
      <aside className={styles.sidebar} aria-label="Layers and inspector">
        <div className={styles.layers}>
          <section className={styles.batch} aria-label="Batch export">
            <h2>Batch export</h2>
            <div className={styles.row}>
              <select
                aria-label="Export preset"
                value={
                  batchFormat === 'svg' && svgUnits === 'mm'
                    ? `svg-${svgMode}`
                    : batchFormat === 'dxf' && dxfUnits === 'mm'
                      ? `dxf-${dxfMode}`
                      : 'custom'
                }
                onChange={(e) => {
                  if (e.target.value === 'svg-artwork') {
                    setBatchFormat('svg');
                    setSvgMode('artwork');
                    setSvgUnits('mm');
                  } else if (e.target.value === 'svg-outlines') {
                    setBatchFormat('svg');
                    setSvgMode('outlines');
                    setSvgUnits('mm');
                  } else if (e.target.value === 'dxf-outlines') {
                    setBatchFormat('dxf');
                    setDxfMode('outlines');
                    setDxfUnits('mm');
                  } else if (e.target.value === 'dxf-filled') {
                    setBatchFormat('dxf');
                    setDxfMode('filled');
                    setDxfUnits('mm');
                  }
                }}
              >
                <option value="custom">Current settings</option>
                <option value="svg-artwork">SVG artwork · mm</option>
                <option value="svg-outlines">SVG outlines · mm</option>
                <option value="dxf-outlines">DXF outlines · mm</option>
                <option value="dxf-filled">DXF filled · mm</option>
              </select>
            </div>
            <div className={styles.row}>
              <select
                aria-label="Batch format"
                value={batchFormat}
                onChange={(e) => setBatchFormat(e.target.value as 'svg' | 'dxf')}
              >
                <option value="svg">SVG</option>
                <option value="dxf">DXF</option>
              </select>
              <select
                aria-label="Batch arrangement"
                value={arrangement}
                onChange={(e) => setArrangement(e.target.value as 'individual' | 'grouped')}
              >
                <option value="individual">Individual</option>
                <option value="grouped">Grouped</option>
              </select>
              <button
                type="button"
                disabled={exporting || !board.layers.some((l) => l.visible && l.geometry?.boundsMm)}
                onClick={saveZip}
              >
                Export ZIP
              </button>
            </div>
            {exporting && (
              <button type="button" onClick={() => exportController.current?.abort()}>
                Cancel export
              </button>
            )}
          </section>
          <h2>Layers ({board.layers.length})</h2>
          {board.layers.map((layer, index) => (
            <section
              key={layer.id}
              className={styles.layer}
              aria-label={`Layer ${index + 1}`}
              data-selected={layer.id === selected}
            >
              <div className={styles.row}>
                <input
                  type="checkbox"
                  aria-label={`Visible ${layer.displayName}`}
                  checked={layer.visible}
                  onChange={(e) => updateLayer(layer.id, { visible: e.target.checked })}
                />
                <input
                  className={styles.name}
                  aria-label={`Name of layer ${index + 1}`}
                  value={layer.displayName}
                  onFocus={() => setSelected(layer.id)}
                  onChange={(e) => updateLayer(layer.id, { displayName: e.target.value })}
                />
              </div>
              <span>
                {layer.sourceUnits ?? '—'} · {layer.state} · {layer.sourceName}
              </span>
              <div className={styles.row}>
                <select
                  aria-label={`Type of layer ${index + 1}`}
                  value={layer.classification ?? 'Unknown'}
                  onChange={(e) =>
                    updateLayer(layer.id, {
                      classification: e.target.value,
                      classificationSource: 'manual',
                    })
                  }
                >
                  {layerKinds.map((kind) => (
                    <option key={kind} value={kind}>
                      {kind}
                    </option>
                  ))}
                </select>
                <span>{layer.classificationSource ?? 'unknown'}</span>
              </div>
              <div className={styles.row}>
                <input
                  type="color"
                  aria-label={`Colour of layer ${index + 1}`}
                  value={layer.colour}
                  onChange={(e) => updateLayer(layer.id, { colour: e.target.value })}
                />
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  aria-label={`Opacity of layer ${index + 1}`}
                  value={layer.opacity}
                  onChange={(e) => updateLayer(layer.id, { opacity: Number(e.target.value) })}
                />
                <output>{Math.round(layer.opacity * 100)}%</output>
              </div>
              <div className={styles.row}>
                <button
                  type="button"
                  aria-label={`Move layer ${index + 1} up`}
                  disabled={index === 0}
                  onClick={() => moveLayer(layer.id, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={`Move layer ${index + 1} down`}
                  disabled={index === board.layers.length - 1}
                  onClick={() => moveLayer(layer.id, 1)}
                >
                  ↓
                </button>
                <button type="button" onClick={() => setSelected(layer.id)}>
                  Inspect
                </button>
                <button type="button" onClick={() => removeLayer(layer.id)}>
                  Remove
                </button>
              </div>
              {layer.diagnostics
                .filter((diagnostic) => isDiagnosticVisible(diagnostic))
                .map((diagnostic, diagnosticIndex) => (
                  <p
                    // biome-ignore lint/suspicious/noArrayIndexKey: This immutable import result can contain identical diagnostics for separate macro instantiations.
                    key={`${diagnostic.code}-${diagnostic.span?.startOffset}-${diagnosticIndex}`}
                  >
                    {diagnostic.span
                      ? `${diagnostic.span.startLine}:${diagnostic.span.startColumn} `
                      : ''}
                    {diagnostic.code}: {diagnostic.message}
                  </p>
                ))}
              <div className={styles.row}>
                <button
                  type="button"
                  disabled={!layer.geometry?.boundsMm}
                  onClick={() => save(layer.id, 'svg')}
                >
                  SVG {svgMode}
                </button>
                <button
                  type="button"
                  disabled={!layer.geometry?.boundsMm}
                  onClick={() => save(layer.id, 'dxf')}
                >
                  DXF {dxfMode}
                </button>
              </div>
            </section>
          ))}
        </div>
        <section className={styles.inspector} aria-label="Layer inspector">
          <h2>Inspector</h2>
          {inspected ? (
            <>
              <strong>{inspected.displayName}</strong>
              {inspected.archivePath && <p>{inspected.archivePath}</p>}
              {inspected.boundsMm && (
                <dl>
                  <dt>Bounds mm</dt>
                  <dd>
                    ({inspected.boundsMm.min.x.toFixed(3)}, {inspected.boundsMm.min.y.toFixed(3)})–(
                    {inspected.boundsMm.max.x.toFixed(3)}, {inspected.boundsMm.max.y.toFixed(3)})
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
                    {inspected.geometry?.components} components · {inspected.geometry?.holes} holes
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
      </aside>
      <section
        aria-label="Aligned Gerber preview"
        className={`${styles.preview} ${dragActive ? styles.dragActive : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setDragActive(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            setDragActive(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragActive(false);
          importBatch(selectedFiles(event.dataTransfer.files));
        }}
      >
        <Viewer board={board} onInspect={setSelected} activeLayerId={selected} />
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
        <span>{status}</span>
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
