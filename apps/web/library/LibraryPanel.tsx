import { type GeometryDocument, resolveShapes } from '@gerber-studio/geometry';
import type { BoardLayer, PointMm } from '@gerber-studio/shared';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DxfImportFields } from '../artwork/DxfImportFields';
import type { DxfImportSettings, DxfPattern } from '../artwork/dxf';
import { artworkSubset } from '../artwork/geometry';
import { geometryCentre } from '../artwork/replacement';
import { replacementInWorker } from '../artwork/replacement-worker';
import { svgTree } from '../artwork/svg';
import { gerberOptions } from '../import/config';
import styles from './LibraryPanel.module.css';
import { LibraryPreview } from './LibraryPreview';
import {
  type ApertureLibrary,
  currentRevision,
  type ImportPolicy,
  type LibraryRevision,
  type LibraryRule,
  libraryGeometry,
  libraryLimits,
  mergeLibrary,
  searchLibrary,
} from './model';
import { RuleFields } from './RuleFields';
import { libraryPersistence, loadLibrary, saveLibrary, subscribeLibrary } from './repository';
import { libraryInWorker } from './worker';

interface Editor {
  readonly entryId?: string;
  readonly geometry: GeometryDocument;
  readonly source?: LibraryRevision['source'];
  readonly anchor: PointMm;
  readonly name: string;
  readonly notes: string;
  readonly tags: string;
}
function downloadBackup(bytes: Uint8Array, filename: string): void {
  const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: 'application/zip' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}
// Library management owns no board history. Geometry snapshots cross into replacement only on explicit use.
export function LibraryPanel({
  layer,
  ids,
  onUse,
  onRule,
  active = true,
  onReturn,
  onOpen,
}: {
  // Closing retains browsing state because the dock keeps the manager mounted.
  active?: boolean;
  onReturn?: () => void;
  onOpen?: () => void;
  layer: BoardLayer<GeometryDocument> | null;
  ids: readonly string[];
  onUse?: (revision: LibraryRevision) => void;
  onRule?: (rule: LibraryRule, replacement: LibraryRevision) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [mounted, setMounted] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!active) setDismissed(false);
    const element = dialog.current;
    if (!mounted || !active || dismissed || !element) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element.showModal();
    return () => {
      element.close();
      opener?.focus();
    };
  }, [active, mounted, dismissed]);
  const returnToArtwork = () => {
    setDismissed(true);
    onReturn?.();
  };
  const [library, setLibrary] = useState<ApertureLibrary | null>(null),
    [status, setStatus] = useState('Loading library…');
  const savedGeneration = useRef(-1);
  const draftActive = useRef(false);
  const [persistence, setPersistence] = useState(''),
    [changed, setChanged] = useState(false),
    [busy, setBusy] = useState(false);
  const [query, setQuery] = useState(''),
    [selected, setSelected] = useState(''),
    [page, setPage] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [ruleTolerance, setRuleTolerance] = useState('0.005');
  const [ruleEditor, setRuleEditor] = useState<LibraryRule | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{
    kind: 'shape' | 'rule';
    id: string;
    name: string;
  } | null>(null);
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  draftActive.current = !!editor || !!ruleEditor || !!pendingDelete || busy;
  const [cad, setCad] = useState<{ pattern: DxfPattern; filename: string } | null>(null),
    [units, setUnits] = useState<'mm' | 'in'>('mm'),
    [layers, setLayers] = useState<readonly string[]>([]);
  const [dxfSettings, setDxfSettings] = useState<DxfImportSettings>({ mode: 'nested', types: [] });
  const [incoming, setIncoming] = useState<ApertureLibrary | null>(null),
    [policy, setPolicy] = useState<ImportPolicy>('skip');
  const [kind, setKind] = useState('circle'),
    [width, setWidth] = useState('1'),
    [height, setHeight] = useState('1'),
    [sides, setSides] = useState('6');
  const shapeInput = useRef<HTMLInputElement>(null),
    backupInput = useRef<HTMLInputElement>(null),
    controller = useRef<AbortController | null>(null),
    generation = useRef(0);
  const refresh = async () => {
    try {
      const result = await loadLibrary();
      setLibrary(result);
      savedGeneration.current = result.generation;
      setChanged(false);
      setStatus('');
      setPersistence(await libraryPersistence());
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };
  useEffect(() => {
    let alive = true;
    void loadLibrary()
      .then((result) => {
        if (alive) {
          setLibrary(result);
          savedGeneration.current = result.generation;
          setStatus('');
        }
      })
      .catch((error) => {
        if (alive) setStatus(String(error));
      });
    void libraryPersistence().then((result) => {
      if (alive) setPersistence(result);
    });
    const unsubscribe = subscribeLibrary((version) => {
      if (version <= savedGeneration.current) return;
      if (draftActive.current) {
        setChanged(true);
        return;
      }
      // Idle views refresh automatically, including rules saved by the D-code panel in this same tab.
      void loadLibrary()
        .then((result) => {
          if (alive && result.generation >= savedGeneration.current) {
            savedGeneration.current = result.generation;
            setLibrary(result);
            setChanged(false);
          }
        })
        .catch((error) => {
          if (alive) setStatus(String(error));
        });
    });
    return () => {
      alive = false;
      unsubscribe();
      generation.current++;
      controller.current?.abort();
    };
  }, []);
  const run = async (job: (signal: AbortSignal) => Promise<void>) => {
    controller.current?.abort();
    const abort = new AbortController(),
      token = ++generation.current;
    controller.current = abort;
    setBusy(true);
    setStatus('');
    try {
      await job(abort.signal);
    } catch (error) {
      if (token === generation.current)
        setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      if (token === generation.current) {
        setBusy(false);
        controller.current = null;
      }
    }
  };
  const persist = async (next: ApertureLibrary) => {
    if (!library) throw new Error('Reload the library first.');
    const saved = await saveLibrary(library, next, controller.current?.signal);
    setLibrary(saved);
    savedGeneration.current = saved.generation;
    setChanged(false);
    return saved;
  };
  const editGeometry = (
    geometry: GeometryDocument,
    name: string,
    source?: LibraryRevision['source'],
  ) => {
    const material = libraryGeometry(geometry);
    setEditor({
      geometry: material,
      name,
      notes: '',
      tags: '',
      anchor: geometryCentre(material),
      ...(source ? { source } : {}),
    });
    setCad(null);
  };
  const importShape = (file: File) =>
    run(async (signal) => {
      if (file.size > 1_000_000) throw new Error('Shape source exceeds 1 MB.');
      const text = await file.text();
      // Content takes precedence over an extension; Gerber extensions vary between CAM systems.
      const format = /<svg[\s>]/i.test(text)
        ? 'svg'
        : /^\s*0\s*\r?\n\s*SECTION\b/i.test(text) || file.name.toLowerCase().endsWith('.dxf')
          ? 'dxf'
          : 'gbr';
      const input = await replacementInWorker(
        {
          kind: 'read',
          text,
          format,
          ...(format === 'svg' ? { svg: svgTree(text) } : {}),
          ...(format === 'gbr' ? { options: gerberOptions } : {}),
        },
        signal,
      );
      if (signal.aborted) return;
      setStatus(input.diagnostics?.map((d) => `${d.severity}: ${d.message}`).join('\n') ?? '');
      if (input.geometry)
        editGeometry(input.geometry, file.name.replace(/\.[^.]+$/, ''), {
          format,
          filename: file.name,
        });
      else {
        setCad({ pattern: input, filename: file.name });
        setUnits(input.units ?? 'mm');
        setLayers(input.layers);
        setDxfSettings({ mode: 'nested', types: [...new Set(input.entities.map((e) => e.type))] });
      }
    });
  const rows = useMemo(
    () => searchLibrary(library?.entries ?? [], query),
    [library?.entries, query],
  );
  const visiblePage = Math.min(page, Math.max(0, Math.ceil(rows.length / 50) - 1));
  const entry = library?.entries.find((e) => e.id === selected),
    revision = entry ? currentRevision(entry) : null;
  const shownGeometry = editor?.geometry ?? revision?.geometry;
  const shownAnchor = editor?.anchor ?? revision?.anchor;
  return (
    <>
      <section className={styles.launcher} aria-label="Aperture library">
        <button
          type="button"
          onClick={() => {
            setDismissed(false);
            onOpen?.();
          }}
        >
          Open library manager
        </button>
      </section>
      {mounted &&
        createPortal(
          <dialog
            ref={dialog}
            className={styles.workspace}
            aria-labelledby={title}
            onCancel={(event) => {
              event.preventDefault();
              returnToArtwork();
            }}
          >
            <div className={styles.panel}>
              <header className={styles.toolbar}>
                <h2 id={title}>Aperture library</h2>
                <div className={styles.actions}>
                  <button
                    type="button"
                    disabled={!library || busy}
                    onClick={() => shapeInput.current?.click()}
                  >
                    Import shape…
                  </button>
                  <button
                    type="button"
                    disabled={!layer?.geometry || !ids.length || busy}
                    onClick={() => {
                      try {
                        if (layer?.geometry)
                          editGeometry(artworkSubset(layer.geometry, ids), 'Selected shape');
                      } catch (error) {
                        setStatus(String(error));
                      }
                    }}
                  >
                    Save selection…
                  </button>
                  <button type="button" disabled={busy} onClick={() => void refresh()}>
                    Reload library
                  </button>
                </div>
                <input
                  ref={shapeInput}
                  type="file"
                  hidden
                  aria-label="Import library shape"
                  accept=".dxf,.svg,.gbr,.ger,.gerber,.gbx,.gtl,.gbl,.gts,.gbs,.gto,.gbo,.gko,.gml,.gm1,.pho,.art"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void importShape(file);
                  }}
                />
                <button type="button" onClick={returnToArtwork}>
                  Return to artwork
                </button>
              </header>
              <div className={styles.body}>
                <nav className={styles.browser} aria-label="Library shapes">
                  <label className={styles.search}>
                    Search
                    <input
                      type="search"
                      placeholder="Name, notes or tags"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setPage(0);
                      }}
                    />
                  </label>
                  <output>
                    {rows.length} / {library?.entries.length ?? 0} shapes
                  </output>
                  <div className={styles.list}>
                    {rows.slice(visiblePage * 50, visiblePage * 50 + 50).map((row) => {
                      const r = currentRevision(row),
                        b = r.geometry.boundsMm;
                      return (
                        <button
                          type="button"
                          key={row.id}
                          aria-pressed={selected === row.id}
                          onClick={() => setSelected(row.id)}
                        >
                          <strong>{r.name}</strong>
                          <span>
                            {b
                              ? `${(b.max.x - b.min.x).toFixed(3)} × ${(b.max.y - b.min.y).toFixed(3)} mm`
                              : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {rows.length > 50 && (
                    <div className={styles.actions}>
                      <button
                        type="button"
                        disabled={!visiblePage}
                        onClick={() => setPage(visiblePage - 1)}
                      >
                        Previous shapes
                      </button>
                      <span>
                        {visiblePage + 1} / {Math.ceil(rows.length / 50)}
                      </span>
                      <button
                        type="button"
                        disabled={(visiblePage + 1) * 50 >= rows.length}
                        onClick={() => setPage(visiblePage + 1)}
                      >
                        Next shapes
                      </button>
                    </div>
                  )}
                </nav>
                <section className={styles.previewPane} aria-label="Selected shape preview">
                  {shownGeometry && shownAnchor ? (
                    <LibraryPreview
                      geometry={shownGeometry}
                      anchor={shownAnchor}
                      onPoint={
                        editor && !busy ? (anchor) => setEditor({ ...editor, anchor }) : undefined
                      }
                    />
                  ) : (
                    <p>Select a shape to preview, or import a new shape.</p>
                  )}
                </section>
                <aside className={styles.inspector} aria-label="Shape details">
                  <h3>{editor ? 'Edit shape' : (revision?.name ?? 'Shape details')}</h3>
                  {revision && !editor && (
                    <>
                      <p className={styles.notes}>{revision.notes}</p>
                      <p>{revision.tags.join(', ')}</p>
                      <details>
                        <summary>Save source matching rule</summary>
                        <div className={styles.fields}>
                          <p>
                            Current artwork selection becomes the source; this shape is its
                            replacement.
                          </p>
                          <label>
                            Rule tolerance (mm)
                            <input
                              type="number"
                              min="0.000003"
                              max="1"
                              step="0.001"
                              value={ruleTolerance}
                              onChange={(e) => setRuleTolerance(e.target.value)}
                            />
                          </label>
                          <button
                            type="button"
                            disabled={busy || !ids.length || ids.length > 64 || !layer?.geometry}
                            onClick={() => {
                              if (!library || !layer?.geometry) return;
                              try {
                                const rule: LibraryRule = {
                                  id: crypto.randomUUID(),
                                  name: `Replace with ${revision.name}`,
                                  notes: '',
                                  entryId: selected,
                                  revisionId: revision.id,
                                  source: libraryGeometry(
                                    artworkSubset(layer.geometry as GeometryDocument, ids),
                                  ),
                                  toleranceMm: Number(ruleTolerance),
                                };
                                setRuleEditor(rule);
                              } catch (error) {
                                setStatus(String(error));
                              }
                            }}
                          >
                            Save matching rule
                          </button>
                        </div>
                      </details>
                      <div className={styles.actions}>
                        {onUse && (
                          <button type="button" disabled={busy} onClick={() => onUse(revision)}>
                            Use for replacement
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setEditor({
                              entryId: selected,
                              geometry: revision.geometry,
                              anchor: revision.anchor,
                              name: revision.name,
                              notes: revision.notes,
                              tags: revision.tags.join(', '),
                              ...(revision.source ? { source: revision.source } : {}),
                            })
                          }
                        >
                          Edit details
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setEditor({
                              geometry: revision.geometry,
                              anchor: revision.anchor,
                              name: `${revision.name} copy`,
                              notes: revision.notes,
                              tags: revision.tags.join(', '),
                              ...(revision.source ? { source: revision.source } : {}),
                            })
                          }
                        >
                          Duplicate
                        </button>
                        <button
                          type="button"
                          disabled={busy || !!library?.rules.some((r) => r.entryId === selected)}
                          onClick={() => {
                            setPendingDelete({ kind: 'shape', id: selected, name: revision.name });
                          }}
                        >
                          Delete shape
                        </button>
                      </div>
                    </>
                  )}
                  {editor && (
                    <form
                      className={styles.fields}
                      onSubmit={(e) => {
                        e.preventDefault();
                        void run(async () => {
                          if (!library) return;
                          const rev: LibraryRevision = {
                            id: crypto.randomUUID(),
                            name: editor.name.trim(),
                            notes: editor.notes,
                            tags: editor.tags
                              .split(',')
                              .map((t) => t.trim())
                              .filter(Boolean),
                            created: new Date().toISOString(),
                            geometry: editor.geometry,
                            anchor: editor.anchor,
                            ...(editor.source ? { source: editor.source } : {}),
                          };
                          const old = library.entries.find((e) => e.id === editor.entryId),
                            next = {
                              id: old?.id ?? crypto.randomUUID(),
                              current: rev.id,
                              revisions: [...(old?.revisions ?? []), rev],
                            };
                          await persist({
                            ...library,
                            entries: old
                              ? library.entries.map((e) => (e.id === old.id ? next : e))
                              : [...library.entries, next],
                          });
                          setSelected(next.id);
                          setEditor(null);
                          setStatus('Shape saved locally.');
                          setPersistence(await libraryPersistence(true));
                        });
                      }}
                    >
                      <fieldset disabled={busy || !library}>
                        <legend>
                          {editor.entryId ? 'Edit shape details' : 'Save library shape'}
                        </legend>
                        <label>
                          Name
                          <input
                            required
                            maxLength={160}
                            value={editor.name}
                            onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                          />
                        </label>
                        <label>
                          Notes
                          <textarea
                            rows={3}
                            maxLength={10000}
                            value={editor.notes}
                            onChange={(e) => setEditor({ ...editor, notes: e.target.value })}
                          />
                        </label>
                        <label>
                          Tags
                          <input
                            maxLength={2400}
                            value={editor.tags}
                            placeholder="Comma separated"
                            onChange={(e) => setEditor({ ...editor, tags: e.target.value })}
                          />
                        </label>
                        <p>Pick the placement anchor in the preview, or enter millimetres.</p>
                        <div className={styles.actions}>
                          <button
                            type="button"
                            onClick={() =>
                              setEditor({ ...editor, anchor: geometryCentre(editor.geometry) })
                            }
                          >
                            Bounds centre
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditor({ ...editor, anchor: { x: 0, y: 0 } })}
                          >
                            Source origin
                          </button>
                        </div>
                        {(['x', 'y'] as const).map((axis) => (
                          <label key={axis}>
                            Anchor {axis.toUpperCase()} (mm)
                            <input
                              required
                              type="number"
                              step="any"
                              value={
                                Number.isFinite(editor.anchor[axis]) ? editor.anchor[axis] : ''
                              }
                              onChange={(e) =>
                                setEditor({
                                  ...editor,
                                  anchor: {
                                    ...editor.anchor,
                                    [axis]: e.target.value === '' ? NaN : Number(e.target.value),
                                  },
                                })
                              }
                            />
                          </label>
                        ))}
                        <div className={styles.actions}>
                          <button type="submit">Save shape</button>
                          <button type="button" onClick={() => setEditor(null)}>
                            Cancel details
                          </button>
                        </div>
                      </fieldset>
                    </form>
                  )}
                  <details>
                    <summary>New numerical shape</summary>
                    <div className={styles.fields}>
                      <label>
                        Shape
                        <select value={kind} onChange={(e) => setKind(e.target.value)}>
                          <option value="circle">Circle</option>
                          <option value="rectangle">Rectangle</option>
                          <option value="obround">Obround</option>
                          <option value="polygon">Regular polygon</option>
                        </select>
                      </label>
                      <label>
                        {kind === 'circle' || kind === 'polygon' ? 'Diameter (mm)' : 'Width (mm)'}
                        <input
                          type="number"
                          min="0.000001"
                          step="0.01"
                          value={width}
                          onChange={(e) => setWidth(e.target.value)}
                        />
                      </label>
                      {(kind === 'rectangle' || kind === 'obround') && (
                        <label>
                          Height (mm)
                          <input
                            type="number"
                            min="0.000001"
                            step="0.01"
                            value={height}
                            onChange={(e) => setHeight(e.target.value)}
                          />
                        </label>
                      )}
                      {kind === 'polygon' && (
                        <label>
                          Sides
                          <input
                            type="number"
                            min="3"
                            max="128"
                            value={sides}
                            onChange={(e) => setSides(e.target.value)}
                          />
                        </label>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          try {
                            const w = Number(width),
                              h = Number(height),
                              n = Number(sides);
                            if (
                              !Number.isFinite(w) ||
                              w <= 0 ||
                              w > 1000000 ||
                              !Number.isFinite(h) ||
                              h <= 0 ||
                              h > 1000000 ||
                              !Number.isInteger(n) ||
                              n < 3 ||
                              n > 128
                            )
                              throw new Error(
                                'Enter positive dimensions (at most 1000000 mm) and 3–128 sides.',
                              );
                            const geometry = resolveShapes(
                              kind === 'circle'
                                ? [{ kind: 'circle', centre: { x: 0, y: 0 }, radius: w / 2 }]
                                : kind === 'rectangle'
                                  ? [
                                      {
                                        kind: 'rectangle',
                                        centre: { x: 0, y: 0 },
                                        width: w,
                                        height: h,
                                      },
                                    ]
                                  : kind === 'obround'
                                    ? [
                                        {
                                          kind: 'capsule',
                                          start: {
                                            x: -Math.max(0, w - h) / 2,
                                            y: -Math.max(0, h - w) / 2,
                                          },
                                          end: {
                                            x: Math.max(0, w - h) / 2,
                                            y: Math.max(0, h - w) / 2,
                                          },
                                          radius: Math.min(w, h) / 2,
                                        },
                                      ]
                                    : [
                                        {
                                          kind: 'region',
                                          contours: [
                                            Array.from(
                                              { length: n },
                                              (_, i) =>
                                                [
                                                  (w / 2) * Math.cos((i * 2 * Math.PI) / n),
                                                  (w / 2) * Math.sin((i * 2 * Math.PI) / n),
                                                  0,
                                                ] as const,
                                            ),
                                          ],
                                        },
                                      ],
                            );
                            editGeometry(
                              geometry,
                              kind === 'polygon'
                                ? `${n}-sided polygon`
                                : kind[0]?.toUpperCase() + kind.slice(1),
                            );
                          } catch (error) {
                            setStatus(String(error));
                          }
                        }}
                      >
                        Create shape
                      </button>
                    </div>
                  </details>
                  {cad && (
                    <fieldset disabled={busy} className={styles.fields}>
                      <legend>Confirm DXF units and layers</legend>
                      <label>
                        Drawing units
                        <select
                          value={units}
                          onChange={(e) => setUnits(e.target.value as 'mm' | 'in')}
                        >
                          <option value="mm">Millimetres</option>
                          <option value="in">Inches</option>
                        </select>
                      </label>
                      <div className={styles.layerList}>
                        {cad.pattern.layers.map((name) => (
                          <label key={name}>
                            <input
                              type="checkbox"
                              checked={layers.includes(name)}
                              onChange={() =>
                                setLayers(
                                  layers.includes(name)
                                    ? layers.filter((v) => v !== name)
                                    : [...layers, name],
                                )
                              }
                            />
                            {name}
                          </label>
                        ))}
                      </div>
                      <DxfImportFields
                        pattern={cad.pattern}
                        value={dxfSettings}
                        onChange={setDxfSettings}
                      />
                      <button
                        type="button"
                        disabled={!layers.length || !dxfSettings.types.length}
                        onClick={() =>
                          void run(async (signal) => {
                            const geometry = await replacementInWorker(
                              { kind: 'import', pattern: cad.pattern, units, layers, dxfSettings },
                              signal,
                            );
                            if (!signal.aborted)
                              editGeometry(geometry, cad.filename.replace(/\.[^.]+$/, ''), {
                                format: 'dxf',
                                filename: cad.filename,
                              });
                          })
                        }
                      >
                        Confirm shape import
                      </button>
                    </fieldset>
                  )}
                  <details>
                    <summary>Backup and restore</summary>
                    <p>
                      {persistence}. Browser profile and site only; exported files are your backup.
                    </p>
                    <p>
                      {library && library.exportedGeneration >= library.generation
                        ? 'No changes since last export.'
                        : 'Changes have not been exported.'}
                    </p>
                    <div className={styles.actions}>
                      <button
                        type="button"
                        disabled={!library || busy}
                        onClick={() =>
                          void run(async (signal) => {
                            if (!library) return;
                            const exported = { ...library, exportedGeneration: library.generation },
                              bytes = await libraryInWorker(
                                { kind: 'encode', library: exported },
                                signal,
                              );
                            if (signal.aborted) return;
                            downloadBackup(bytes, 'aperture-library.gsaplib');
                            // Export bookkeeping is itself a database transaction but does not count as an unexported content edit.
                            await persist({
                              ...exported,
                              exportedGeneration: library.generation + 1,
                            });
                            setStatus('Backup download started. Keep the downloaded file.');
                          })
                        }
                      >
                        Export library
                      </button>
                      <button
                        type="button"
                        disabled={!entry || !library || busy}
                        onClick={() =>
                          void run(async (signal) => {
                            if (!entry || !library) return;
                            // Selected exports retain this entry's historical revisions and pinned rule dependencies.
                            const subset = {
                              ...library,
                              entries: [entry],
                              rules: library.rules.filter((r) => r.entryId === entry.id),
                            };
                            const bytes = await libraryInWorker(
                              { kind: 'encode', library: subset },
                              signal,
                            );
                            if (!signal.aborted) {
                              downloadBackup(bytes, 'aperture-shape.gsaplib');
                              setStatus('Selected shape backup download started.');
                            }
                          })
                        }
                      >
                        Export selected shape
                      </button>
                      <button
                        type="button"
                        disabled={busy || !library}
                        onClick={() => backupInput.current?.click()}
                      >
                        Import library…
                      </button>
                    </div>
                    <input
                      ref={backupInput}
                      type="file"
                      hidden
                      accept=".gsaplib"
                      aria-label="Restore aperture library"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file)
                          void run(async (signal) => {
                            if (file.size > libraryLimits.compressed)
                              throw new Error('Backup exceeds 32 MB.');
                            const imported = await libraryInWorker(
                              { kind: 'decode', bytes: new Uint8Array(await file.arrayBuffer()) },
                              signal,
                            );
                            if (!signal.aborted) setIncoming(imported);
                          });
                      }}
                    />
                    {incoming && (
                      <div className={styles.fields}>
                        <p>
                          {incoming.entries.length} shapes; {incoming.rules.length} rules;{' '}
                          {
                            incoming.entries.filter((e) =>
                              library?.entries.some((local) => local.id === e.id),
                            ).length
                          }{' '}
                          existing identities.
                        </p>
                        <label>
                          Conflicting entries
                          <select
                            value={policy}
                            onChange={(e) => {
                              setPolicy(e.target.value as ImportPolicy);
                              setReplaceConfirmed(false);
                            }}
                          >
                            <option value="skip">Keep existing</option>
                            <option value="copy">Import as copies</option>
                            <option value="replace">Replace existing</option>
                          </select>
                        </label>
                        {policy === 'replace' && (
                          <label>
                            <input
                              type="checkbox"
                              checked={replaceConfirmed}
                              onChange={(e) => setReplaceConfirmed(e.target.checked)}
                            />
                            Replace existing conflicting entries; keep pinned dependencies valid
                          </label>
                        )}
                        <div className={styles.actions}>
                          <button
                            type="button"
                            disabled={busy || (policy === 'replace' && !replaceConfirmed)}
                            onClick={() => {
                              if (library)
                                void run(async () => {
                                  await persist(mergeLibrary(library, incoming, policy));
                                  setIncoming(null);
                                  setStatus('Library imported.');
                                });
                            }}
                          >
                            Confirm library import
                          </button>
                          <button type="button" onClick={() => setIncoming(null)}>
                            Cancel import
                          </button>
                        </div>
                      </div>
                    )}
                  </details>
                  {!!library?.rules.length && (
                    <details open>
                      <summary>Saved matching rules ({library.rules.length})</summary>
                      <div className={styles.fields}>
                        {library.rules
                          .filter((rule) =>
                            query
                              .toLocaleLowerCase()
                              .trim()
                              .split(/\s+/)
                              .every((word) =>
                                `${rule.name} ${rule.notes}`.toLocaleLowerCase().includes(word),
                              ),
                          )
                          .map((rule) => (
                            <div key={rule.id}>
                              <strong>{rule.name}</strong>
                              <span> · {rule.toleranceMm} mm</span>
                              <div className={styles.actions}>
                                <button
                                  type="button"
                                  disabled={busy || !layer?.geometry || !onRule}
                                  onClick={() => {
                                    const replacement = library.entries
                                      .find((e) => e.id === rule.entryId)
                                      ?.revisions.find((r) => r.id === rule.revisionId);
                                    if (replacement) onRule?.(rule, replacement);
                                  }}
                                >
                                  {rule.dcode ? 'Use D-code rule' : 'Find source matches'}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setRuleEditor(rule);
                                  }}
                                >
                                  Edit rule
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setPendingDelete({
                                      kind: 'rule',
                                      id: rule.id,
                                      name: rule.name,
                                    });
                                  }}
                                >
                                  Delete rule
                                </button>
                              </div>
                            </div>
                          ))}
                      </div>
                    </details>
                  )}
                  {ruleEditor && (
                    <RuleFields
                      name={ruleEditor.name}
                      notes={ruleEditor.notes}
                      busy={busy}
                      onChange={(value) => setRuleEditor({ ...ruleEditor, ...value })}
                      onCancel={() => setRuleEditor(null)}
                      onSave={() =>
                        void run(async () => {
                          if (!library) return;
                          const saved = { ...ruleEditor, name: ruleEditor.name.trim() };
                          await persist({
                            ...library,
                            rules: library.rules.some((r) => r.id === saved.id)
                              ? library.rules.map((r) => (r.id === saved.id ? saved : r))
                              : [...library.rules, saved],
                          });
                          setRuleEditor(null);
                          setStatus('Rule saved locally.');
                        })
                      }
                    />
                  )}
                  {pendingDelete && (
                    <fieldset className={styles.fields}>
                      <legend>Delete {pendingDelete.kind}</legend>
                      <p>
                        Delete “{pendingDelete.name}” from this browser library? Export a backup
                        first if needed.
                      </p>
                      <div className={styles.actions}>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              if (!library) return;
                              await persist({
                                ...library,
                                entries:
                                  pendingDelete.kind === 'shape'
                                    ? library.entries.filter((e) => e.id !== pendingDelete.id)
                                    : library.entries,
                                rules:
                                  pendingDelete.kind === 'rule'
                                    ? library.rules.filter((r) => r.id !== pendingDelete.id)
                                    : library.rules,
                              });
                              setPendingDelete(null);
                            })
                          }
                        >
                          Confirm delete {pendingDelete.kind}
                        </button>
                        <button type="button" onClick={() => setPendingDelete(null)}>
                          Cancel deletion
                        </button>
                      </div>
                    </fieldset>
                  )}
                </aside>
              </div>
              <footer className={styles.footer}>
                {changed && (
                  <p role="status">
                    Library changed elsewhere. Reload before saving; your draft is retained.
                  </p>
                )}
                {busy && (
                  <button type="button" onClick={() => controller.current?.abort()}>
                    Cancel library operation
                  </button>
                )}
                {status && (
                  <p role="status" className={styles.notes}>
                    {status}
                  </p>
                )}
              </footer>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
