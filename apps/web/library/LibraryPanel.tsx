import { type GeometryDocument, resolveShapes } from '@gerber-studio/geometry';
import type { BoardLayer, PointMm } from '@gerber-studio/shared';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DxfImportFields } from '../artwork/DxfImportFields';
import type { DxfImportSettings, DxfPattern } from '../artwork/dxf';
import type { DxfInputUnits } from '../artwork/dxf/units';
import { artworkSubset } from '../artwork/geometry';
import { geometryCentre } from '../artwork/replacement';
import { replacementInWorker } from '../artwork/replacement-worker';
import { svgTree } from '../artwork/svg';
import { gerberOptions, isDiagnosticVisible } from '../import/config';
import { defaultPreferences } from '../preferences/settings';
import { handleDeleteKey } from '../ui/delete-shortcut';
import {
  LibraryDeleteButton,
  LibraryDeleteConfirmation,
  type LibraryDeletion,
} from './LibraryDeleteConfirmation';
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
import { isRuleTolerance, RuleFields } from './RuleFields';
import { RulePatternPreview } from './RulePatternPreview';
import { libraryPersistence, loadLibrary, saveLibrary, subscribeLibrary } from './repository';
import { StencilLibraryPreview } from './StencilLibraryPreview';
import { StencilRecipeParameters } from './StencilRecipeParameters';
import { useLibraryDxfPreview } from './useLibraryDxfPreview';
import { libraryInWorker } from './worker';

interface Editor {
  readonly entryId?: string;
  readonly geometry: GeometryDocument;
  readonly stencil?: LibraryRevision['stencil'];
  readonly stencilBefore?: LibraryRevision['stencilBefore'];
  readonly source?: LibraryRevision['source'];
  readonly anchor: PointMm;
  readonly name: string;
  readonly notes: string;
  readonly tags: string;
}
// Retain the input text until save so a cleared or partial tolerance remains editable.
type RuleEditor = Omit<LibraryRule, 'toleranceMm'> & { toleranceMm: string };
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
  matchingTolerance = String(defaultPreferences.matchingTolerance),
  onUse,
  onRule,
  onStencil,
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
  matchingTolerance?: string;
  onUse?: (revision: LibraryRevision) => void;
  onStencil?: (revision: LibraryRevision, entryId: string) => void;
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
    if (busy) {
      setStatus('Finish or cancel the library operation before returning to artwork.');
      return;
    }
    // Returning preserves drafts; only actions that would replace them ask for discard confirmation.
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
  const [view, setView] = useState<'shapes' | 'rules' | 'backup'>('shapes');
  const [creating, setCreating] = useState(false);
  const [ruleType, setRuleType] = useState('all');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState('name');
  const [ruleToleranceOverride, setRuleTolerance] = useState<string | null>(null);
  const ruleTolerance = ruleToleranceOverride ?? matchingTolerance;
  const toleranceMm = Number(ruleTolerance);
  const [ruleEditor, setRuleEditor] = useState<RuleEditor | null>(null);
  const [pendingDelete, setPendingDelete] = useState<LibraryDeletion | null>(null);
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  draftActive.current = !!editor || !!ruleEditor || !!pendingDelete || busy;
  const [cad, setCad] = useState<{ pattern: DxfPattern; filename: string } | null>(null),
    [units, setUnits] = useState<DxfInputUnits | ''>(''),
    [layers, setLayers] = useState<readonly string[]>([]);
  const [dxfSettings, setDxfSettings] = useState<DxfImportSettings>({ mode: 'nested', types: [] });
  const cadPreview = useLibraryDxfPreview(cad?.pattern ?? null, units, layers, dxfSettings);
  const [incoming, setIncoming] = useState<ApertureLibrary | null>(null),
    [policy, setPolicy] = useState<ImportPolicy>('skip');
  draftActive.current = draftActive.current || !!cad || !!incoming;
  const [kind, setKind] = useState('circle'),
    [width, setWidth] = useState('1'),
    [height, setHeight] = useState('1'),
    [sides, setSides] = useState('6');
  // Existing immutable revisions are the baseline; newly captured/imported shapes are always unsaved.
  const keepEditing = useRef<HTMLButtonElement>(null);
  const draftOpener = useRef<HTMLElement | null>(null);
  const pendingAction = useRef<(() => void) | null>(null);
  const [discardRequested, setDiscardRequested] = useState(false);
  useEffect(() => {
    if (discardRequested) keepEditing.current?.focus();
  }, [discardRequested]);
  const catalogueList = useRef<HTMLDivElement>(null);
  const [reveal, setReveal] = useState<string | null>(null);
  const originalEntry = library?.entries.find((entry) => entry.id === editor?.entryId);
  const original = originalEntry ? currentRevision(originalEntry) : null;
  const originalRule = library?.rules.find((rule) => rule.id === ruleEditor?.id);
  const dirty =
    (!!editor &&
      (!original ||
        editor.name !== original.name ||
        editor.notes !== original.notes ||
        editor.tags !== original.tags.join(', ') ||
        editor.anchor.x !== original.anchor.x ||
        editor.anchor.y !== original.anchor.y)) ||
    (!!ruleEditor &&
      (!originalRule ||
        ruleEditor.name !== originalRule.name ||
        ruleEditor.notes !== originalRule.notes ||
        Number(ruleEditor.toleranceMm) !== originalRule.toleranceMm));
  useEffect(() => {
    if (!dirty && !cad && !incoming) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, cad, incoming]);
  const changeContext = (action: () => void) => {
    if (busy) return;
    const proceed = () => {
      setEditor(null);
      setRuleEditor(null);
      setCad(null);
      setIncoming(null);
      setPendingDelete(null);
      setCreating(false);
      action();
    };
    // Confirmation stays inside the modal: embedded hosts may suppress native confirm/prompt dialogues.
    if (dirty || cad || incoming) {
      pendingAction.current = proceed;
      draftOpener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setDiscardRequested(true);
    } else proceed();
  };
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
  const deleteItem = (target: LibraryDeletion) => {
    if (!library || controller.current) return;
    setPendingDelete(null);
    void run(async () => {
      // Persist checks the library generation before removing an entry or its revisions.
      await persist({
        ...library,
        entries:
          target.kind === 'shape'
            ? library.entries.filter((entry) => entry.id !== target.id)
            : library.entries,
        rules:
          target.kind === 'rule'
            ? library.rules.filter((rule) => rule.id !== target.id)
            : library.rules,
      });
      if (target.kind === 'shape') {
        setSelected((id) => (id === target.id ? '' : id));
      }
      setStatus(target.kind === 'shape' ? 'Shape deleted.' : 'Rule deleted.');
    });
  };
  const requestDelete = (target: LibraryDeletion, skip: boolean) => {
    // Both shortcuts and buttons protect pinned replacements and honour the draft-discard prompt.
    if (target.kind === 'shape' && library?.rules.some((rule) => rule.entryId === target.id))
      return;
    changeContext(() => {
      if (skip) deleteItem(target);
      else setPendingDelete(target);
    });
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
    setCreating(false);
    setView('shapes');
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
      setStatus(
        input.diagnostics
          ?.filter((diagnostic) => isDiagnosticVisible(diagnostic))
          .map((d) => `${d.severity}: ${d.message}`)
          .join('\n') ?? '',
      );
      if (input.geometry)
        editGeometry(input.geometry, file.name.replace(/\.[^.]+$/, ''), {
          format,
          filename: file.name,
        });
      else {
        setCad({ pattern: input, filename: file.name });
        setUnits(input.units ?? '');
        setView('shapes');
        setCreating(false);
        setLayers(input.layers);
        setDxfSettings({ mode: 'nested', types: [...new Set(input.entities.map((e) => e.type))] });
      }
    });
  const tags = useMemo(
    () =>
      [...new Set((library?.entries ?? []).flatMap((entry) => currentRevision(entry).tags))].sort(
        (a, b) => a.localeCompare(b),
      ),
    [library?.entries],
  );
  const rows = useMemo(() => {
    const found = searchLibrary(library?.entries ?? [], query).filter(
      (entry) => !tag || currentRevision(entry).tags.includes(tag),
    );
    // Sorting uses physical mm, not formatted display strings; stable IDs break equal-value ties.
    return [...found].sort((a, b) => {
      const left = currentRevision(a),
        right = currentRevision(b);
      const size = (r: LibraryRevision, axis: 'x' | 'y') =>
        r.geometry.boundsMm ? r.geometry.boundsMm.max[axis] - r.geometry.boundsMm.min[axis] : 0;
      const result =
        sort === 'width'
          ? size(left, 'x') - size(right, 'x')
          : sort === 'height'
            ? size(left, 'y') - size(right, 'y')
            : sort === 'newest'
              ? right.created.localeCompare(left.created)
              : left.name.localeCompare(right.name);
      return result || a.id.localeCompare(b.id);
    });
  }, [library?.entries, query, tag, sort]);
  const visiblePage = Math.min(page, Math.max(0, Math.ceil(rows.length / 50) - 1));
  useEffect(() => {
    if (!reveal) return;
    const index = rows.findIndex((entry) => entry.id === reveal);
    const targetPage = Math.max(0, Math.floor(index / 50));
    if (targetPage !== visiblePage) {
      setPage(targetPage);
      return;
    }
    // Wait until the selected page has rendered before scrolling its saved entry into view.
    catalogueList.current
      ?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView?.({ block: 'nearest' });
    setReveal(null);
  }, [reveal, rows, visiblePage]);
  const entry = library?.entries.find((e) => e.id === selected),
    revision = entry ? currentRevision(entry) : null;
  const shownGeometry = editor?.geometry ?? revision?.geometry;
  const shownAnchor = editor?.anchor ?? revision?.anchor;
  const visibleRules =
    library?.rules
      .filter((rule) => ruleType === 'all' || (ruleType === 'dcode' ? !!rule.dcode : !rule.dcode))
      .filter((rule) =>
        query
          .toLocaleLowerCase()
          .trim()
          .split(/\s+/)
          .every((word) => `${rule.name} ${rule.notes}`.toLocaleLowerCase().includes(word)),
      ) ?? [];
  const ruleForm = ruleEditor && (
    <RuleFields
      name={ruleEditor.name}
      notes={ruleEditor.notes}
      tolerance={
        ruleEditor.dcode
          ? undefined
          : {
              value: ruleEditor.toleranceMm,
              onChange: (value) => setRuleEditor({ ...ruleEditor, toleranceMm: value }),
            }
      }
      busy={busy}
      onChange={(value) => setRuleEditor({ ...ruleEditor, ...value })}
      onCancel={() => changeContext(() => {})}
      onSave={() =>
        void run(async () => {
          if (!library) return;
          const saved: LibraryRule = {
            ...ruleEditor,
            name: ruleEditor.name.trim(),
            toleranceMm: Number(ruleEditor.toleranceMm),
          };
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
  );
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
            <div className={styles.workspaceLayout}>
              <header className={styles.toolbar}>
                <h2 id={title}>Aperture library</h2>
                <div className={styles.actions}>
                  <button
                    type="button"
                    disabled={!library || busy}
                    onClick={() => changeContext(() => shapeInput.current?.click())}
                  >
                    Import shape…
                  </button>
                  <button
                    type="button"
                    disabled={!layer?.geometry || !ids.length || busy}
                    onClick={() => {
                      try {
                        if (layer?.geometry)
                          changeContext(() =>
                            editGeometry(
                              artworkSubset(layer.geometry as GeometryDocument, ids),
                              'Selected shape',
                            ),
                          );
                      } catch (error) {
                        setStatus(String(error));
                      }
                    }}
                  >
                    Save selection…
                  </button>
                  <button
                    type="button"
                    disabled={!library || busy}
                    onClick={() => {
                      changeContext(() => {
                        setView('shapes');
                        setCreating(true);
                      });
                    }}
                  >
                    New shape
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => changeContext(() => void refresh())}
                  >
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
                <button type="button" disabled={busy} onClick={returnToArtwork}>
                  Return to artwork
                </button>
              </header>
              <div className={styles.navigation}>
                <div role="tablist" aria-label="Library views" className={styles.actions}>
                  {(['shapes', 'rules', 'backup'] as const).map((tab, index, tabs) => (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      id={`${title}-tab-${tab}`}
                      aria-controls={`${title}-${tab}`}
                      aria-selected={view === tab}
                      tabIndex={view === tab ? 0 : -1}
                      onClick={() => setView(tab)}
                      onKeyDown={(event) => {
                        const next =
                          event.key === 'ArrowRight'
                            ? (index + 1) % tabs.length
                            : event.key === 'ArrowLeft'
                              ? (index + tabs.length - 1) % tabs.length
                              : event.key === 'Home'
                                ? 0
                                : event.key === 'End'
                                  ? tabs.length - 1
                                  : null;
                        if (next === null) return;
                        event.preventDefault();
                        const target = tabs[next];
                        if (target) {
                          setView(target);
                          document.getElementById(`${title}-tab-${target}`)?.focus();
                        }
                      }}
                    >
                      {tab === 'shapes' ? 'Shapes' : tab === 'rules' ? 'Rules' : 'Backup'}
                    </button>
                  ))}
                </div>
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
                <span className={styles.backupStatus}>
                  {library && library.exportedGeneration >= library.generation
                    ? 'No changes since last export.'
                    : 'Changes have not been exported.'}
                </span>
              </div>
              <div
                className={styles.body}
                hidden={view !== 'shapes'}
                role="tabpanel"
                id={`${title}-shapes`}
                aria-labelledby={`${title}-tab-shapes`}
              >
                <nav className={styles.browser} aria-label="Library shapes">
                  <div className={styles.filters}>
                    <label>
                      Tag
                      <select
                        value={tag}
                        onChange={(event) => {
                          setTag(event.target.value);
                          setPage(0);
                        }}
                      >
                        <option value="">All tags</option>
                        {tags.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Sort by
                      <select
                        value={sort}
                        onChange={(event) => {
                          setSort(event.target.value);
                          setPage(0);
                        }}
                      >
                        <option value="name">Name</option>
                        <option value="width">Width (mm)</option>
                        <option value="height">Height (mm)</option>
                        <option value="newest">Newest revision</option>
                      </select>
                    </label>
                  </div>
                  <output>
                    {rows.length} / {library?.entries.length ?? 0} shapes
                  </output>
                  <div ref={catalogueList} className={styles.list}>
                    {rows.slice(visiblePage * 50, visiblePage * 50 + 50).map((row) => {
                      const r = currentRevision(row),
                        b = r.geometry.boundsMm;
                      const target: LibraryDeletion = { kind: 'shape', id: row.id, name: r.name };
                      const blocked =
                        library?.rules.some((rule) => rule.entryId === row.id) ?? false;
                      const request = (skip: boolean) => requestDelete(target, skip);
                      return (
                        <div key={row.id} className={styles.shapeRow}>
                          <button
                            type="button"
                            aria-pressed={selected === row.id}
                            aria-keyshortcuts={blocked ? undefined : 'Delete Shift+Delete'}
                            disabled={busy}
                            onKeyDown={(event) => handleDeleteKey(event, request)}
                            onClick={() => {
                              if (selected !== row.id || editor)
                                changeContext(() => setSelected(row.id));
                            }}
                          >
                            <strong>{r.name}</strong>
                            <span>
                              {b
                                ? `${r.stencil ? 'Sample · ' : ''}${(b.max.x - b.min.x).toFixed(3)} × ${(b.max.y - b.min.y).toFixed(3)} mm`
                                : ''}
                            </span>
                            <span className={styles.rowTags}>{r.tags.join(', ')}</span>
                          </button>
                          <LibraryDeleteButton
                            target={target}
                            disabled={busy}
                            blocked={blocked}
                            onRequest={request}
                          />
                        </div>
                      );
                    })}
                  </div>
                  {!rows.length && (
                    <p>
                      {library?.entries.length
                        ? 'No shapes match these filters.'
                        : 'No saved shapes. Import or create a shape to start.'}
                    </p>
                  )}
                  {(query || tag) && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('');
                        setTag('');
                        setPage(0);
                      }}
                    >
                      Clear filters
                    </button>
                  )}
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
                  {cad ? (
                    <>
                      <p className={styles.dimensions}>{cad.filename} · DXF import review</p>
                      {cadPreview.geometry ? (
                        <LibraryPreview
                          geometry={cadPreview.geometry}
                          anchor={geometryCentre(cadPreview.geometry)}
                        />
                      ) : (
                        <p role={cadPreview.error ? 'alert' : 'status'} className={styles.notes}>
                          {cadPreview.error ??
                            (cadPreview.busy
                              ? 'Preparing selected DXF material…'
                              : !units
                                ? 'Choose drawing units to preview this DXF.'
                                : 'Select layers and entity types to preview this DXF.')}
                        </p>
                      )}
                    </>
                  ) : revision?.stencil && !editor ? (
                    <StencilLibraryPreview
                      key={revision.id}
                      revision={revision}
                      template={revision.stencil}
                    />
                  ) : shownGeometry && shownAnchor ? (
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
                  <h3>
                    {cad
                      ? 'Review DXF import'
                      : editor
                        ? 'Edit shape'
                        : (revision?.name ?? 'Shape details')}
                  </h3>
                  {revision && !editor && !cad && (
                    <>
                      {revision.stencil && <StencilRecipeParameters template={revision.stencil} />}
                      <dl className={styles.facts}>
                        <dt>{revision.stencil ? 'Saved sample area' : 'Area'}</dt>
                        <dd>{revision.geometry.areaMm2.toFixed(6)} mm²</dd>
                        <dt>Material items</dt>
                        <dd>{revision.geometry.components}</dd>
                        <dt>Holes</dt>
                        <dd>{revision.geometry.holes}</dd>
                        <dt>Source</dt>
                        <dd>{revision.source?.filename ?? 'Captured or numerical shape'}</dd>
                      </dl>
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
                            disabled={
                              busy ||
                              !ids.length ||
                              ids.length > 64 ||
                              !layer?.geometry ||
                              !isRuleTolerance(toleranceMm)
                            }
                            onClick={() => {
                              if (!library || !layer?.geometry) return;
                              try {
                                const rule: RuleEditor = {
                                  id: crypto.randomUUID(),
                                  name: `Replace with ${revision.name}`,
                                  notes: '',
                                  entryId: selected,
                                  revisionId: revision.id,
                                  source: libraryGeometry(
                                    artworkSubset(layer.geometry as GeometryDocument, ids),
                                  ),
                                  toleranceMm: ruleTolerance,
                                };
                                changeContext(() => {
                                  setRuleTolerance(null);
                                  setRuleEditor(rule);
                                  setView('rules');
                                });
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
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            changeContext(() =>
                              setEditor({
                                entryId: selected,
                                geometry: revision.geometry,
                                anchor: revision.anchor,
                                name: revision.name,
                                notes: revision.notes,
                                tags: revision.tags.join(', '),
                                ...(revision.source ? { source: revision.source } : {}),
                                ...(revision.stencil ? { stencil: revision.stencil } : {}),
                                ...(revision.stencilBefore
                                  ? { stencilBefore: revision.stencilBefore }
                                  : {}),
                              }),
                            )
                          }
                        >
                          Edit details
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            changeContext(() =>
                              setEditor({
                                geometry: revision.geometry,
                                anchor: revision.anchor,
                                name: `${revision.name} copy`,
                                notes: revision.notes,
                                tags: revision.tags.join(', '),
                                ...(revision.source ? { source: revision.source } : {}),
                                ...(revision.stencil ? { stencil: revision.stencil } : {}),
                                ...(revision.stencilBefore
                                  ? { stencilBefore: revision.stencilBefore }
                                  : {}),
                              }),
                            )
                          }
                        >
                          Duplicate
                        </button>
                        {!!library?.rules.some((rule) => rule.entryId === selected) && (
                          <p className={styles.notes}>
                            Used by rules:{' '}
                            {library.rules
                              .filter((rule) => rule.entryId === selected)
                              .map((rule) => rule.name)
                              .join(', ')}
                            . Remove these rules before deleting this shape.
                          </p>
                        )}
                      </div>
                    </>
                  )}
                  {editor && (
                    <form
                      id={`${title}-shape-form`}
                      className={styles.fields}
                      onSubmit={(e) => {
                        e.preventDefault();
                        void run(async () => {
                          if (!library || !editor.name.trim()) return;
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
                            ...(editor.stencil ? { stencil: editor.stencil } : {}),
                            ...(editor.stencilBefore
                              ? { stencilBefore: editor.stencilBefore }
                              : {}),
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
                          setQuery('');
                          setTag('');
                          setReveal(next.id);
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
                      </fieldset>
                    </form>
                  )}
                  <details
                    hidden={!!editor || !!cad}
                    open={creating}
                    onToggle={(event) => setCreating(event.currentTarget.open)}
                  >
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
                            changeContext(() =>
                              editGeometry(
                                geometry,
                                kind === 'polygon'
                                  ? `${n}-sided polygon`
                                  : kind[0]?.toUpperCase() + kind.slice(1),
                              ),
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
                      <p>
                        {cad.pattern.units
                          ? `Source header: ${cad.pattern.headerUnit?.[0] ?? cad.pattern.units}. Confirm the intended units and material interpretation.`
                          : 'No recognised source units. Choose the drawing units explicitly.'}
                      </p>
                      <label>
                        Drawing units
                        <select
                          value={units}
                          onChange={(e) => setUnits(e.target.value as DxfInputUnits | '')}
                        >
                          <option value="" disabled>
                            Choose units…
                          </option>
                          <option value="mm">Millimetres</option>
                          <option value="in">Inches</option>
                          {cad.pattern.headerUnit && (
                            <option value="header">{cad.pattern.headerUnit[0]}</option>
                          )}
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
                    </fieldset>
                  )}
                </aside>
              </div>
              <section
                className={styles.management}
                hidden={view !== 'rules'}
                role="tabpanel"
                id={`${title}-rules`}
                aria-labelledby={`${title}-tab-rules`}
              >
                <div className={styles.ruleWorkspace}>
                  <label className={styles.ruleFilter}>
                    Rule type
                    <select value={ruleType} onChange={(event) => setRuleType(event.target.value)}>
                      <option value="all">All rules</option>
                      <option value="geometry">Geometry matching</option>
                      <option value="dcode">D-code definitions</option>
                    </select>
                  </label>
                  {ruleEditor &&
                    !visibleRules.some((rule) => rule.id === ruleEditor.id) &&
                    ruleForm}
                  {!!library?.rules.length && (
                    <>
                      <h3>Saved matching rules ({library.rules.length})</h3>
                      <div className={styles.fields}>
                        {visibleRules.map((rule) => {
                          const target: LibraryDeletion = {
                            kind: 'rule',
                            id: rule.id,
                            name: rule.name,
                          };
                          const request = (skip: boolean) => requestDelete(target, skip);
                          const replacement = library.entries
                            .find((entry) => entry.id === rule.entryId)
                            ?.revisions.find((revision) => revision.id === rule.revisionId);
                          return (
                            <div key={rule.id} className={styles.ruleRow}>
                              <div>
                                <strong>{rule.name}</strong>
                                <span>
                                  {' '}
                                  ·{' '}
                                  {rule.dcode
                                    ? 'D-code definition'
                                    : `Geometry matching · ${rule.toleranceMm} mm`}
                                </span>
                                <p>Replacement: {replacement?.name}</p>
                                <p className={styles.notes}>{rule.notes}</p>
                                <div className={styles.actions}>
                                  <button
                                    type="button"
                                    disabled={busy || !layer?.geometry || !onRule}
                                    aria-keyshortcuts="Delete Shift+Delete"
                                    onKeyDown={(event) => handleDeleteKey(event, request)}
                                    onClick={() => {
                                      if (replacement)
                                        changeContext(() => onRule?.(rule, replacement));
                                    }}
                                  >
                                    {rule.dcode ? 'Use D-code rule' : 'Find source matches'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    aria-keyshortcuts="Delete Shift+Delete"
                                    onKeyDown={(event) => handleDeleteKey(event, request)}
                                    onClick={() => {
                                      changeContext(() =>
                                        setRuleEditor({
                                          ...rule,
                                          toleranceMm: String(rule.toleranceMm),
                                        }),
                                      );
                                    }}
                                  >
                                    Edit rule
                                  </button>
                                  <LibraryDeleteButton
                                    target={target}
                                    disabled={busy}
                                    onRequest={request}
                                  />
                                </div>
                                {rule.id === ruleEditor?.id && ruleForm}
                              </div>
                              {replacement && (
                                <RulePatternPreview rule={rule} replacement={replacement} />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                  {!library?.rules.length && !ruleEditor && (
                    <p>
                      No saved rules. Select artwork and a library shape to save a source matching
                      rule.
                    </p>
                  )}
                </div>
              </section>
              <section
                className={styles.management}
                hidden={view !== 'backup'}
                role="tabpanel"
                id={`${title}-backup`}
                aria-labelledby={`${title}-tab-backup`}
              >
                <h3>Backup and restore</h3>
                <p>{persistence}. Browser profile and site only; exported files are your backup.</p>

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
                    onClick={() => changeContext(() => backupInput.current?.click())}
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
                        if (!signal.aborted) {
                          setIncoming(imported);
                          setPolicy('skip');
                          setReplaceConfirmed(false);
                          setView('backup');
                        }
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
                    <section className={styles.restoreList} aria-label="Incoming library shapes">
                      {incoming.entries.slice(0, 100).map((entry) => (
                        <p key={entry.id}>
                          {currentRevision(entry).name} · {entry.revisions.length} revision(s)
                          {library?.entries.some((local) => local.id === entry.id)
                            ? ' · Existing identity'
                            : ' · New'}
                        </p>
                      ))}
                      {incoming.entries.length > 100 && (
                        <p>{incoming.entries.length - 100} more shapes in this archive.</p>
                      )}
                    </section>
                    <label>
                      Conflicting entries
                      <select
                        disabled={busy}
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
                          disabled={busy}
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
                      <button type="button" disabled={busy} onClick={() => setIncoming(null)}>
                        Cancel import
                      </button>
                    </div>
                  </div>
                )}
              </section>
              <footer className={styles.footer}>
                {discardRequested ? (
                  <div className={styles.discard} role="alert">
                    <span>Discard the unsaved draft and continue?</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const action = pendingAction.current;
                        pendingAction.current = null;
                        setDiscardRequested(false);
                        action?.();
                      }}
                    >
                      Discard draft and continue
                    </button>
                    <button
                      type="button"
                      ref={keepEditing}
                      onClick={() => {
                        pendingAction.current = null;
                        setDiscardRequested(false);
                        draftOpener.current?.focus();
                      }}
                    >
                      Keep editing
                    </button>
                  </div>
                ) : (
                  <>
                    {cad && view === 'shapes' && (
                      <div className={styles.actions}>
                        <button
                          type="button"
                          disabled={busy || !cadPreview.geometry || cadPreview.busy}
                          onClick={() => {
                            if (cadPreview.geometry)
                              editGeometry(
                                cadPreview.geometry,
                                cad.filename.replace(/\.[^.]+$/, ''),
                                { format: 'dxf', filename: cad.filename },
                              );
                          }}
                        >
                          Confirm shape import
                        </button>
                        <button type="button" disabled={busy} onClick={() => setCad(null)}>
                          Cancel shape import
                        </button>
                      </div>
                    )}
                    {editor &&
                      (view === 'shapes' ? (
                        <div className={styles.actions}>
                          <button
                            type="submit"
                            form={`${title}-shape-form`}
                            disabled={
                              busy ||
                              changed ||
                              !editor.name.trim() ||
                              !Number.isFinite(editor.anchor.x) ||
                              !Number.isFinite(editor.anchor.y)
                            }
                          >
                            Save shape
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => changeContext(() => {})}
                          >
                            Cancel details
                          </button>
                        </div>
                      ) : (
                        <button type="button" onClick={() => setView('shapes')}>
                          Return to shape draft
                        </button>
                      ))}
                    {revision && !editor && !cad && view === 'shapes' && onUse && (
                      <button
                        type="button"
                        disabled={busy || !layer?.geometry}
                        onClick={() =>
                          changeContext(() =>
                            revision.stencil ? onStencil?.(revision, selected) : onUse(revision),
                          )
                        }
                      >
                        {revision.stencil ? 'Use stencil recipe' : 'Use for replacement'}
                      </button>
                    )}
                    {!editor && !cad && !layer?.geometry && view === 'shapes' && (
                      <span>Open artwork to use a library replacement.</span>
                    )}
                  </>
                )}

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
            {pendingDelete && (
              <LibraryDeleteConfirmation
                target={pendingDelete}
                onConfirm={() => deleteItem(pendingDelete)}
                onCancel={() => setPendingDelete(null)}
              />
            )}
          </dialog>,
          document.body,
        )}
    </>
  );
}
