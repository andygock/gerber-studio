'use client';

import { type DxfPrimitive, dxfLimits } from '@gerber-studio/exporter-dxf';
import { contourPath } from '@gerber-studio/exporter-svg';
import { GEOMETRY_GRID_MM, type GeometryDocument } from '@gerber-studio/geometry';
import { strToU8, zipSync } from 'fflate';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ImportFile } from '../import/board';
import type { DxfSimplification, ReplacementJob } from '../workers/replacement';
import { DxfImportFields } from './DxfImportFields';
import styles from './DxfSimplifyDialog.module.css';
import type { DxfImportSettings, DxfPattern } from './dxf';
import { ellipseClosed, ellipsePoint, ellipseSweep } from './dxf/ellipse';
import type { DxfGerber } from './dxf/gerber';
import { dxfReviewRole } from './dxf/review';
import { approximateSpline } from './dxf/spline';
import type { DxfInputUnits } from './dxf/units';
import { replacementInWorker } from './replacement-worker';

// SVG uses a camera-only Y flip; the authoritative primitives and downloaded coordinates stay Y up.
export function dxfPath(p: DxfPrimitive): string {
  if (p.type === 'LINE') return `M${p.start.join(',')} L${p.end.join(',')}`;
  if (p.type === 'CIRCLE') return '';
  if (p.type === 'SPLINE') {
    const points = approximateSpline(p).map(([x, y]) => `${x},${y}`);
    return `M${points.join(' L')}${p.closed ? ' Z' : ''}`;
  }
  if (p.type === 'ELLIPSE') {
    const radius = Math.hypot(...p.major);
    const rotation = (Math.atan2(p.major[1], p.major[0]) * 180) / Math.PI;
    const start = ellipsePoint(p, p.start).join(',');
    const arc = ` A${radius},${radius * p.ratio} ${rotation}`;
    if (ellipseClosed(p))
      return `M${start}${arc} 0 1 ${ellipsePoint(p, p.start + Math.PI).join(',')}${arc} 0 1 ${start} Z`;
    return `M${start}${arc} ${ellipseSweep(p) > Math.PI ? 1 : 0} 1 ${ellipsePoint(p, p.end).join(',')}`;
  }
  if (p.type === 'ARC') {
    const a = (p.start * Math.PI) / 180,
      b = (p.end * Math.PI) / 180,
      sweep = (((p.end - p.start) % 360) + 360) % 360;
    return `M${p.centre[0] + p.radius * Math.cos(a)},${p.centre[1] + p.radius * Math.sin(a)} A${p.radius},${p.radius} 0 ${sweep > 180 ? 1 : 0} 1 ${p.centre[0] + p.radius * Math.cos(b)},${p.centre[1] + p.radius * Math.sin(b)}`;
  }
  let path = `M${p.vertices[0]?.[0]},${p.vertices[0]?.[1]}`;
  for (let i = 0; i < p.vertices.length - (p.closed ? 0 : 1); i++) {
    const a = p.vertices[i],
      b = p.vertices[(i + 1) % p.vertices.length];
    if (!a || !b) continue;
    if (!a[2]) path += ` L${b[0]},${b[1]}`;
    else {
      const chord = Math.hypot(b[0] - a[0], b[1] - a[1]),
        radius = (chord * (1 + a[2] ** 2)) / (4 * Math.abs(a[2]));
      path += ` A${radius},${radius} 0 ${Math.abs(a[2]) > 1 ? 1 : 0} ${a[2] > 0 ? 1 : 0} ${b[0]},${b[1]}`;
    }
  }
  return path + (p.closed ? ' Z' : '');
}
export function DxfSimplifyDialog({
  onClose,
  onImport,
  onGerberImport,
  initialFile,
}: {
  initialFile?: ImportFile | undefined;
  onClose: () => void;
  onImport: (geometry: GeometryDocument, name: string) => boolean;
  onGerberImport?: (
    files: readonly { readonly name: string; readonly text: string }[],
    signal: AbortSignal,
  ) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    controller = useRef<AbortController | null>(null),
    title = useId();
  const [separateFrames, setSeparateFrames] = useState(true);
  const [lineWidthMm, setLineWidthMm] = useState(0.05);
  const [recognised, setRecognised] = useState<{ job: ReplacementJob; result: DxfGerber } | null>(
    null,
  );
  const [gerberFailure, setGerberFailure] = useState('');
  const [unitsConfirmed, setUnitsConfirmed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [failure, setFailure] = useState<{ operation: string; details: string } | null>(null);
  const [mergeOuter, setMergeOuter] = useState(true);
  const [closedAsLinework, setClosedAsLinework] = useState(false);
  const [pattern, setPattern] = useState<DxfPattern | null>(null),
    [name, setName] = useState('drawing');
  const [units, setUnits] = useState<DxfInputUnits>('mm'),
    [layers, setLayers] = useState<readonly string[]>([]);
  const [settings, setSettings] = useState<DxfImportSettings>({ mode: 'nested', types: [] });
  const [indices, setIndices] = useState<readonly number[]>([]),
    [unique, setUnique] = useState(false);
  const [outside, setOutside] = useState(false),
    [page, setPage] = useState(0);
  const [result, setResult] = useState<DxfSimplification | null>(null),
    [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = dialog.current;
    element?.showModal();
    return () => {
      controller.current?.abort();
      element?.close();
      opener?.focus();
    };
  }, []);
  const invalidate = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setBusy(false);
    setResult(null);
    setStatus('');
    setFailure(null);
  }, []);
  // Every new job owns its publication; cancellation/changed controls cannot publish a stale preview.
  const run = useCallback(
    async (action: (signal: AbortSignal) => Promise<void>, operation = 'Process DXF') => {
      controller.current?.abort();
      const owner = new AbortController();
      controller.current = owner;
      setBusy(true);
      setFailure(null);
      setStatus(`${operation}…`);
      try {
        await action(owner.signal);
      } catch (error) {
        if (!owner.signal.aborted) {
          // Keep the original technical cause and operation visible; transient busy-state changes must not
          // erase a failure or masquerade as a successful return to the previous preview.
          const details =
            error instanceof Error
              ? `${error.name}: ${error.message}${error.cause ? `\nCause: ${String(error.cause)}` : ''}`
              : String(error);
          setStatus('');
          setFailure({ operation, details });
        }
      } finally {
        if (controller.current === owner) {
          controller.current = null;
          setBusy(false);
        }
      }
    },
    [],
  );
  const load = useCallback(
    (file: ImportFile) => {
      invalidate();
      setPattern(null);
      void run(async (signal) => {
        if (file.size > dxfLimits.bytes) throw new Error(`DXF exceeds ${dxfLimits.bytes} bytes.`);
        const text = await file.text();
        if (signal.aborted) return;
        const next = await replacementInWorker({ kind: 'read', text }, signal);
        if (signal.aborted) return;
        setPattern(next);
        setPage(0);
        setName(file.name.replace(/\.dxf$/i, ''));
        setUnits(next.units ?? 'mm');
        setUnitsConfirmed(next.units !== null);
        setLayers(next.layers);
        const types = [...new Set(next.entities.map((e) => e.type))];
        setSettings({ mode: 'nested', types });
        setIndices(next.entities.map((_, i) => i));
        setMergeOuter(true);
        setClosedAsLinework(false);
        setUnique(false);
        setOutside(false);
        // Known header units can show a provisional linework preview without guessing material polarity.
        // Missing units still require an explicit choice; every later setting change invalidates this result.
        if (next.units) {
          const result = await replacementInWorker(
            {
              kind: 'simplifyDxf',
              pattern: next,
              units: next.units,
              layers: next.layers,
              types,
              unique: false,
              review: true,
              materialMode: 'nested',
              mergeTouchingOuter: true,
            },
            signal,
          );
          if (signal.aborted) return;
          setResult(result);
          setStatus('Preview uses header units. Confirm units before importing or downloading.');
        } else setStatus('Choose drawing units, then preview.');
      }, 'Read and preview DXF');
    },
    [invalidate, run],
  );
  useEffect(() => {
    if (initialFile) load(initialFile);
  }, [initialFile, load]);
  const supportsGerber = !!onGerberImport;
  // Object identity ties a completed review to the exact inputs synchronously, before effects
  // run. A changed unit/selection can never enable importing an earlier reviewed source.
  const gerberJob = useMemo(
    () =>
      pattern && unitsConfirmed
        ? {
            kind: 'dxfGerber' as const,
            pattern,
            units,
            layers,
            settings: { ...settings, indices },
            separateFrames,
            closedAsLinework,
            lineWidthMm,
          }
        : null,
    [
      pattern,
      unitsConfirmed,
      units,
      layers,
      settings,
      indices,
      separateFrames,
      closedAsLinework,
      lineWidthMm,
    ],
  );
  const unresolved = result?.review.filter(({ role }) => role === 'unsupported').length ?? 0;
  const material = result?.review.filter(({ role }) => role === 'material') ?? [];
  const gerberReview =
    result && !unresolved && recognised?.job === gerberJob ? recognised.result : null;
  useEffect(() => {
    if (!supportsGerber || !gerberJob) {
      setGerberFailure('Choose drawing units, then preview.');
      return;
    }
    // Recognition has its own cancellable Worker. Failed material admission leaves ordinary
    // DXF linework export available, and a cancelled/replaced job cannot publish a late result.
    const owner = new AbortController();
    setGerberFailure('');
    void replacementInWorker(gerberJob, owner.signal).then(
      (result) => {
        if (!owner.signal.aborted) setRecognised({ job: gerberJob, result });
      },
      (error: unknown) => {
        if (!owner.signal.aborted)
          setGerberFailure(error instanceof Error ? error.message : String(error));
      },
    );
    return () => owner.abort();
  }, [supportsGerber, gerberJob]);
  const preview = () => {
    setUnitsConfirmed(true);
    if (pattern)
      void run(async (signal) => {
        const next = await replacementInWorker(
          {
            kind: 'simplifyDxf',
            pattern,
            units,
            layers,
            types: settings.types,
            indices,
            unique,
            outside,
            review: true,
            materialMode: settings.mode,
            mergeTouchingOuter: mergeOuter,
            closedAsLinework,
          },
          signal,
        );
        if (!signal.aborted) {
          setResult(next);
          setStatus('Preview complete.');
        }
      }, 'Preview simplified DXF');
  };
  const importMaterial = (selection: DxfImportSettings = settings) => {
    if (pattern && result && !unresolved)
      void run(async (signal) => {
        let geometry: GeometryDocument;
        try {
          geometry =
            selection === settings && result.material
              ? result.material
              : await replacementInWorker(
                  {
                    kind: 'import',
                    pattern,
                    units,
                    layers,
                    dxfSettings: {
                      ...selection,
                      indices: material.map(({ index }) => index),
                    },
                    mergeTouchingOuter: mergeOuter && selection.mode === 'nested',
                  },
                  signal,
                );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (message.includes('DXF boundaries cross or touch'))
            throw new Error(
              `${message} Choose openings to union filled shapes, or Add circles as openings to omit enclosing outlines. Linework can still be downloaded.`,
            );
          throw error;
        }
        if (!signal.aborted) {
          if (onImport(geometry, name)) onClose();
          else
            throw new Error(
              'The workspace refused the imported layer: it is busy or at its layer limit.',
            );
        }
      }, 'Add DXF material as new layer');
  };
  // Generated sources enter the ordinary Gerber importer atomically, retaining selectable D-codes.
  // Only the current reviewed sources enter interpretation; its owner signal prevents late publication.
  const importGerber = () => {
    if (!gerberReview || !onGerberImport) return;
    void run(async (signal) => {
      await onGerberImport(
        gerberReview.files.map((file) => ({ name: `${name}-${file.suffix}.gbr`, text: file.text })),
        signal,
      );
      if (!signal.aborted) onClose();
    }, 'Import DXF as Gerber');
  };
  const save = () => {
    const text = result?.text;
    if (!text) return;
    void run(async () => {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/dxf' }));
      try {
        const a = document.createElement('a');
        a.href = url;
        a.download = `${name}-simplified.dxf`;
        a.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setStatus('Download requested.');
    }, 'Download simplified DXF');
  };
  const saveGerber = () => {
    if (!gerberReview) return;
    void run(async () => {
      // Store without compression to bound main-thread work. Fixed suffixes and a sanitised base
      // prevent a crafted input filename from introducing paths into the downloadable archive.
      const base = name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'drawing';
      const files = Object.fromEntries(
        gerberReview.files.map((file) => [`${base}-${file.suffix}.gbr`, strToU8(file.text)]),
      );
      const bytes = zipSync(files, { level: 0 });
      const url = URL.createObjectURL(
        new Blob([Uint8Array.from(bytes).buffer], { type: 'application/zip' }),
      );
      try {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${base}-gerber.zip`;
        anchor.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setStatus('Gerber ZIP download requested.');
    }, 'Download recognised Gerber');
  };
  const bounds = result?.bounds,
    w = bounds ? bounds.max.x - bounds.min.x : 1,
    h = bounds ? bounds.max.y - bounds.min.y : 1;
  const previewBounds = result?.previewBounds;
  const previewWidth = previewBounds ? previewBounds.max.x - previewBounds.min.x : 1;
  const previewHeight = previewBounds ? previewBounds.max.y - previewBounds.min.y : 1;
  const span = Math.max(previewWidth, previewHeight, 0.01);
  const pad = span * 0.05;
  const marker = span * 0.012;
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={title}
      data-dragging={dragging}
      onDragOver={(event) => {
        if (Array.from(event.dataTransfer.types).includes('Files')) {
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = 'copy';
          setDragging(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setDragging(false);
        const files = Array.from(event.dataTransfer.files);
        if (files.length !== 1 || !files[0]?.name.toLowerCase().endsWith('.dxf')) {
          setFailure({ operation: 'Open dropped DXF', details: 'Drop one DXF file at a time.' });
          return;
        }
        load(files[0]);
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <h2 id={title}>Import / simplify DXF</h2>
      {failure ? (
        <div className={styles.failure} role="alert" aria-live="assertive">
          <strong>{failure.operation} failed</strong>
          <pre>{failure.details}</pre>
        </div>
      ) : (
        <p role="status">{status}</p>
      )}
      <div className={styles.layout}>
        <div className={styles.controls}>
          <label>
            Open or drop one DXF
            <input
              aria-label="Open DXF"
              type="file"
              accept=".dxf"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) load(file);
                e.target.value = '';
              }}
            />
          </label>
          {pattern && (
            <>
              <label>
                Drawing units
                <select
                  value={units}
                  aria-label="DXF drawing units"
                  onChange={(e) => {
                    invalidate();
                    setUnits(e.target.value as DxfInputUnits);
                  }}
                >
                  <option value="mm">Millimetres</option>
                  <option value="in">Inches</option>
                  {pattern.headerUnit && <option value="header">{pattern.headerUnit[0]}</option>}
                </select>
              </label>
              <p>
                {pattern.units
                  ? `Header: ${pattern.headerUnit?.[0] ?? pattern.units}`
                  : 'Header units missing or unsupported; choose units explicitly.'}
              </p>
              {pattern.diagnostics?.map(({ code, message }) => (
                <p key={code}>{message}</p>
              ))}
              <fieldset>
                <legend>Layers</legend>
                {pattern.layers.map((layer) => (
                  <label key={layer}>
                    <input
                      type="checkbox"
                      checked={layers.includes(layer)}
                      onChange={() => {
                        invalidate();
                        setLayers(
                          layers.includes(layer)
                            ? layers.filter((l) => l !== layer)
                            : [...layers, layer],
                        );
                      }}
                    />
                    {layer}
                  </label>
                ))}
              </fieldset>
              <DxfImportFields
                pattern={pattern}
                value={settings}
                onChange={(value) => {
                  invalidate();
                  setSettings(value);
                }}
              />
              <label>
                <input
                  type="checkbox"
                  checked={closedAsLinework}
                  onChange={(event) => {
                    invalidate();
                    setClosedAsLinework(event.target.checked);
                  }}
                />
                Keep closed boundaries as linework
              </label>
              {settings.mode === 'nested' && (
                <label>
                  <input
                    type="checkbox"
                    checked={mergeOuter}
                    onChange={(event) => {
                      invalidate();
                      setMergeOuter(event.target.checked);
                    }}
                  />
                  Merge touching outer boundaries for material
                </label>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={outside}
                  onChange={(e) => {
                    invalidate();
                    setOutside(e.target.checked);
                  }}
                />
                Outside perimeter of selected polylines
              </label>
              {outside && (
                <p>
                  Closed straight polylines only. Removes internal boundaries and holes; other
                  entity types remain separate. Boolean coordinate grid: {GEOMETRY_GRID_MM} mm.
                </p>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={unique}
                  onChange={(e) => {
                    invalidate();
                    setUnique(e.target.checked);
                  }}
                />
                Unique cutting edges
              </label>
              <p>
                Unique edges split closed polylines into lines/arcs. Nearby edges are not snapped.
              </p>
              <button
                type="button"
                onClick={preview}
                disabled={busy || !layers.length || !settings.types.length || !indices.length}
              >
                Preview simplified DXF
              </button>
            </>
          )}
        </div>
        <div className={styles.review}>
          <svg
            className={styles.preview}
            role="img"
            aria-label="DXF preview"
            viewBox={
              previewBounds
                ? `${previewBounds.min.x - pad} ${-previewBounds.max.y - pad} ${previewWidth + 2 * pad} ${previewHeight + 2 * pad}`
                : '0 0 1 1'
            }
          >
            <g transform="scale(1,-1)">
              {result?.material && (
                <path
                  className={styles.hatch}
                  fillRule="evenodd"
                  d={result.material.contours.map(contourPath).join(' ')}
                />
              )}
              {result?.hatches.map(({ id, geometry }) => (
                <path
                  key={id}
                  className={result.material ? undefined : styles.hatch}
                  fillRule={result.material ? undefined : 'evenodd'}
                  d={geometry.contours.map(contourPath).join(' ')}
                />
              ))}
              {result?.drawing.entities.map(({ id, primitive: p, material }) =>
                material ? (
                  <path
                    key={id}
                    className={result.material ? undefined : styles.hatch}
                    fillRule="evenodd"
                    d={material.contours.map(contourPath).join(' ')}
                  />
                ) : p.type === 'CIRCLE' ? (
                  <circle key={id} cx={p.centre[0]} cy={p.centre[1]} r={p.radius} />
                ) : (
                  <path key={id} d={dxfPath(p)} />
                ),
              )}
              {result?.references.map(({ index, anchor, end, label, contours }) => (
                <g key={index} className={styles.reference}>
                  {contours && <path d={contours.map(contourPath).join(' ')} />}
                  {anchor && (
                    <>
                      {end ? (
                        <path d={`M${anchor.x},${anchor.y} L${end.x},${end.y}`} />
                      ) : (
                        <path
                          d={`M${anchor.x - marker},${anchor.y} h${2 * marker} M${anchor.x},${anchor.y - marker} v${2 * marker}`}
                        />
                      )}
                      {label && (
                        <text
                          x={anchor.x + marker}
                          y={-anchor.y - marker}
                          fontSize={2 * marker}
                          transform="scale(1,-1)"
                        >
                          {label}
                        </text>
                      )}
                    </>
                  )}
                </g>
              ))}
            </g>
          </svg>
          {result && (
            <output>
              {result.drawing.entities.length + result.hatches.length} entities · {w.toFixed(3)} ×{' '}
              {h.toFixed(3)} mm · {result.duplicates} duplicate edges removed
            </output>
          )}
          {!!result?.hatches.length && (
            <p>Simplified DXF downloads require a linework-only selection.</p>
          )}
          {!!unresolved && (
            <p role="status">
              Exclude or resolve the {unresolved} unsupported selected entities before importing or
              downloading.
            </p>
          )}
          {result?.materialIssue && <p role="status">Material preview: {result.materialIssue}</p>}
          {result?.material?.approximated && (
            <p>
              Material approximation tolerance: {result.material.toleranceMm.toPrecision(3)} mm.
            </p>
          )}
          {pattern && (
            <>
              <p>{pattern.entities.length} expanded entities. Choose individual source entities:</p>
              <button
                type="button"
                onClick={() => {
                  invalidate();
                  setIndices(pattern.entities.map((_, i) => i));
                }}
              >
                Select all entities
              </button>
              <button
                type="button"
                onClick={() => {
                  invalidate();
                  setIndices([]);
                }}
              >
                Clear entity selection
              </button>
              <div>
                <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  Previous entities
                </button>{' '}
                <span>
                  {page + 1}/{Math.ceil(pattern.entities.length / 100)}
                </span>{' '}
                <button
                  type="button"
                  disabled={(page + 1) * 100 >= pattern.entities.length}
                  onClick={() => setPage(page + 1)}
                >
                  Next entities
                </button>
              </div>
              <div className={styles.entities}>
                {pattern.entities
                  .map((e, i) => ({ entity: e, index: i }))
                  .slice(page * 100, (page + 1) * 100)
                  .map(({ entity: e, index: i }) => {
                    const current = result?.review.find(({ index }) => index === i);
                    const { role, reason } = current ?? dxfReviewRole(e, closedAsLinework);
                    const included =
                      indices.includes(i) &&
                      layers.includes(e.layer) &&
                      settings.types.includes(e.type);
                    const identity = e.source?.handle ? ` #${e.source.handle}` : '';
                    const label = e.source?.type ?? e.type;
                    const frame = e.sourceId && gerberReview?.frameIds.includes(e.sourceId);
                    return (
                      <label key={e.sourceId}>
                        <input
                          type="checkbox"
                          checked={indices.includes(i)}
                          onChange={() => {
                            invalidate();
                            setIndices(
                              indices.includes(i)
                                ? indices.filter((n) => n !== i)
                                : [...indices, i],
                            );
                          }}
                        />
                        {i + 1} · {e.layer} · {label}
                        {identity} · {included ? role : 'excluded'}
                        {included && frame ? ' · Gerber outline' : ''}
                        {reason ? ` · ${reason}` : ''}
                      </label>
                    );
                  })}
              </div>
            </>
          )}
          <p>
            Static geometry only. Layer visibility, colours, line styles and editing metadata are
            normalised; selected layers are included and stored block geometry is expanded.
          </p>
          <p>
            Material import uses the boundary interpretation above. Linework export preserves
            independent entities.
          </p>
        </div>
      </div>
      {onGerberImport && (
        <div className={styles.gerber}>
          <label>
            <input
              type="checkbox"
              checked={separateFrames}
              onChange={(event) => {
                invalidate();
                setSeparateFrames(event.target.checked);
              }}
            />{' '}
            Separate enclosing rectangular frame as outline
          </label>{' '}
          <label>
            Outline line width (mm){' '}
            <input
              aria-label="Outline line width (mm)"
              type="number"
              min="0.001"
              max="10"
              step="0.01"
              value={lineWidthMm}
              onChange={(event) => {
                invalidate();
                setLineWidthMm(Number(event.target.value));
              }}
            />
          </label>
          <p>
            Gerber import recognises shared circle and translated boundary apertures. Closed
            boundaries use the chosen material interpretation; open linework becomes a separate
            outline layer.
          </p>
          <output aria-label="Gerber recognition">
            {gerberReview?.summary ??
              (gerberFailure
                ? `Gerber recognition: ${gerberFailure}`
                : 'Recognising Gerber apertures…')}
          </output>
        </div>
      )}
      <footer>
        {onGerberImport && (
          <button type="button" disabled={busy || !gerberReview} onClick={importGerber}>
            Import as Gerber
          </button>
        )}
        {onGerberImport && (
          <button type="button" disabled={busy || !gerberReview} onClick={saveGerber}>
            Download Gerber ZIP
          </button>
        )}
        {busy && (
          <button
            type="button"
            onClick={() => {
              invalidate();
              setStatus('Cancelled.');
            }}
          >
            Cancel processing
          </button>
        )}
        <button
          type="button"
          disabled={busy || !unitsConfirmed || !!unresolved || !material.length}
          onClick={() => importMaterial()}
        >
          Add material as new layer
        </button>
        <button
          type="button"
          disabled={
            busy ||
            !unitsConfirmed ||
            !result ||
            !!unresolved ||
            !pattern?.entities.some(
              (e, i) => e.type === 'CIRCLE' && layers.includes(e.layer) && indices.includes(i),
            )
          }
          onClick={() => importMaterial({ mode: 'openings', types: ['CIRCLE'] })}
        >
          Add circles as openings
        </button>
        <button type="button" disabled={busy || !result?.text} onClick={save}>
          Download simplified DXF
        </button>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </footer>
    </dialog>
  );
}
