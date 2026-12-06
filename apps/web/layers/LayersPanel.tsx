'use client';

import { type DragEvent, Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import { layerKinds } from '../import/classification';
import { importLimits, isDiagnosticVisible } from '../import/config';
import { ProjectDialog } from '../project/ProjectDialog';
import { type SelectionModifiers, selectOrdered } from '../selection/ordered';
import { handleDeleteKey } from '../ui/delete-shortcut';
import { Tooltip } from '../ui/Tooltip';
import { ContextMenu } from '../viewer/ContextMenu';
import type { MenuAction } from '../viewer/MenuBar';
import { SplitPanels } from '../viewer/SplitPanels';
import { StencilOperationStack } from '../viewer/StencilOperationStack';
import { DiagnosticsDialog } from './DiagnosticsDialog';
import styles from './LayersPanel.module.css';
import type { Layer, LayerDrop } from './order';

// Use a private drag payload so layer reordering cannot consume external file drops.
const dragType = 'application/x-gerber-studio-layer';

export function LayersPanel({
  layers,
  selected,
  selectedIds,
  onSelect,
  hasObjectSelection,
  onSelectObjects,
  onUpdate,
  onRemove,
  onReorder,
  onExport,
  canExport = true,
  onFiles,
  onCopyLayers,
  canCopyLayers = false,
  onCreate,
  canCreate = false,
  onPaste,
  canPaste = false,
  details,
  ratio,
  onRatio,
  onStencilEdit,
  onStencilToggle,
  stencilDisabled = false,
}: {
  onStencilEdit?: (layerId: string, operationId: string) => void;
  onStencilToggle?: (layerId: string, operationId: string) => void;
  stencilDisabled?: boolean;
  layers: readonly Layer[];
  selected: string | null;
  selectedIds: readonly string[];
  onSelect: (id: string | null, ids?: readonly string[]) => void;
  hasObjectSelection: boolean;
  onSelectObjects: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Layer>) => void;
  onRemove: (ids: readonly string[]) => void;
  onReorder: (id: string, target: LayerDrop) => void;
  onExport: (id: string, format: 'svg' | 'dxf' | 'pdf' | 'gbr') => void;
  canExport?: boolean;
  onFiles: (files: FileList) => void;
  details: ReactNode;
  ratio?: number | undefined;
  onRatio?: ((ratio: number) => void) | undefined;
  onCopyLayers?: (merge: boolean, ids: readonly string[]) => void;
  canCopyLayers?: boolean;
  onCreate?: () => void;
  canCreate?: boolean;
  onPaste?: (id: string) => void;
  canPaste?: boolean;
}) {
  // The board stores back-to-front paint order; all displayed ranges and drop edges use its reverse.
  const display = [...layers].reverse();
  const anchor = useRef<string | null>(null);
  useEffect(() => {
    if (selectedIds.length <= 1) anchor.current = selected;
  }, [selected, selectedIds]);
  const select = (id: string, modifiers: SelectionModifiers = {}) => {
    const result = selectOrdered(
      display.map((layer) => layer.id),
      selectedIds,
      anchor.current ?? selected,
      id,
      modifiers,
    );
    anchor.current = result.anchor;
    const ids = result.ids;
    onSelect(ids.includes(id) ? id : (ids.at(-1) ?? null), ids);
  };
  const [deleteAll, setDeleteAll] = useState<readonly string[] | null>(null);
  // Wait for React to remove the rows before moving keyboard focus to a surviving layer/list.
  const remove = (ids: readonly string[]) => {
    const next = display.find((layer) => !ids.includes(layer.id));
    onRemove(ids);
    requestAnimationFrame(() => (next ? focusLayer(next.id) : list.current?.focus()));
  };
  const requestDeleteAll = (skipConfirmation: boolean) => {
    // Capture the IDs at activation so confirmation cannot include layers imported later.
    const ids = layers.map((layer) => layer.id);
    if (skipConfirmation) remove(ids);
    else setDeleteAll(ids);
  };
  const updateSelected = (patch: Partial<Layer>) =>
    selectedIds.forEach((id) => {
      onUpdate(id, patch);
    });
  // Mixed groups synchronise to the clicked row's NEW state, never invert each member independently.
  const updateGroup = (layer: Layer, patch: Partial<Layer>) => {
    const targets = selectedIds.includes(layer.id) ? selectedIds : [layer.id];
    for (const id of targets) onUpdate(id, patch);
  };
  const active = layers.find((layer) => layer.id === selected);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [rename, setRename] = useState<{ id: string; value: string } | null>(null);
  const [drop, setDrop] = useState<LayerDrop | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [diagnosticId, setDiagnosticId] = useState<string | null>(null);
  const diagnosticLayer = layers.find((layer) => layer.id === diagnosticId);
  const dragId = useRef<string | null>(null);
  const list = useRef<HTMLElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const nameInput = useRef<HTMLInputElement>(null);
  const properties = useRef<HTMLDivElement>(null);
  const menuLayer = layers.find((layer) => layer.id === menu?.id);
  const renameId = rename?.id;
  useEffect(() => {
    if (renameId) {
      nameInput.current?.focus();
      nameInput.current?.select();
    }
  }, [renameId]);
  useEffect(() => {
    if (menu && !layers.some((layer) => layer.id === menu.id)) setMenu(null);
    if (rename && !layers.some((layer) => layer.id === rename.id)) setRename(null);
  }, [layers, menu, rename]);
  const focusLayer = (id: string) => buttons.current.get(id)?.focus();
  const startRename = (layer: Layer) => {
    onSelect(layer.id);
    setRename({ id: layer.id, value: layer.displayName });
  };
  const finishRename = (commit: boolean) => {
    if (!rename) return;
    if (commit && rename.value.trim()) onUpdate(rename.id, { displayName: rename.value.trim() });
    setRename(null);
    requestAnimationFrame(() => focusLayer(rename.id));
  };
  // Context layer actions preserve a selected group and otherwise target the clicked layer alone.
  const inspectMenuLayer = (layer: Layer) => {
    if (!selectedIds.includes(layer.id)) select(layer.id);
    else onSelect(layer.id, selectedIds);
  };
  const openMenu = (layer: Layer, x: number, y: number) => {
    // Changing the inspection layer resets artwork selection, so defer it for existing picks.
    if (!hasObjectSelection) inspectMenuLayer(layer);
    setMenu({ id: layer.id, x, y });
  };
  // Keyboard reordering uses the same displayed before/after contract as pointer drops.
  const move = (layer: Layer, direction: -1 | 1) => {
    const neighbour = display[display.findIndex((item) => item.id === layer.id) + direction];
    if (!neighbour) return;
    onSelect(layer.id);
    onReorder(layer.id, { id: neighbour.id, edge: direction === -1 ? 'before' : 'after' });
    focusLayer(layer.id);
  };
  const showDetails = () => {
    properties.current?.focus();
  };
  const menuIds = menuLayer && !selectedIds.includes(menuLayer.id) ? [menuLayer.id] : selectedIds;
  // Every selected row must have resolved geometry; error rows never silently disappear in a merge.
  const copyReady =
    canCopyLayers &&
    menuIds.length > 0 &&
    layers
      .filter((layer) => menuIds.includes(layer.id))
      .every((layer) => layer.state === 'ready' && layer.geometry);
  const layerActions: MenuAction[] = menuLayer
    ? [
        ...(onCopyLayers
          ? [
              {
                label: 'Duplicate selected layers',
                disabled: !copyReady || layers.length + menuIds.length > importLimits.files,
                run: () => onCopyLayers(false, menuIds),
              },
              {
                label: 'Merge copies into new layer',
                disabled: !copyReady || menuIds.length < 2 || layers.length >= importLimits.files,
                run: () => onCopyLayers(true, menuIds),
              },
            ]
          : []),
        ...(onCreate ? [{ label: 'New layer', disabled: !canCreate, run: onCreate }] : []),
        ...(onPaste
          ? [
              {
                label: 'Paste artwork',
                disabled: !canPaste || menuLayer.state !== 'ready' || !menuLayer.geometry,
                run: () => onPaste(menuLayer.id),
              },
            ]
          : []),
        {
          label:
            menuIds.length > 1
              ? menuLayer.visible
                ? 'Hide selected layers'
                : 'Show selected layers'
              : menuLayer.visible
                ? 'Hide layer'
                : 'Show layer',
          run: () => updateGroup(menuLayer, { visible: !menuLayer.visible }),
        },
        {
          label: 'Isolate layer',
          run: () => {
            for (const layer of layers) onUpdate(layer.id, { visible: layer.id === menuLayer.id });
          },
        },
        { label: 'Rename…', shortcut: 'F2', run: () => startRename(menuLayer) },
        {
          label: 'Move up',
          disabled: display[0]?.id === menuLayer.id,
          run: () => move(menuLayer, -1),
        },
        {
          label: 'Move down',
          disabled: display.at(-1)?.id === menuLayer.id,
          run: () => move(menuLayer, 1),
        },
        {
          label: 'Bring to front',
          disabled: display[0]?.id === menuLayer.id,
          run: () => {
            const first = display[0];
            if (first) onReorder(menuLayer.id, { id: first.id, edge: 'before' });
          },
        },
        {
          label: 'Send to back',
          disabled: display.at(-1)?.id === menuLayer.id,
          run: () => {
            const last = display.at(-1);
            if (last) onReorder(menuLayer.id, { id: last.id, edge: 'after' });
          },
        },
        {
          label: 'Fill selected layers',
          run: () => updateGroup(menuLayer, { viewMode: 'filled' }),
        },
        {
          label: 'Outline selected layers',
          run: () => updateGroup(menuLayer, { viewMode: 'outlines' }),
        },
        { label: 'Layer details', run: showDetails },
        { label: 'Layer diagnostics…', run: () => setDiagnosticId(menuLayer.id) },
        {
          label: 'Export layer SVG',
          disabled: !canExport || !menuLayer.geometry?.boundsMm,
          run: () => onExport(menuLayer.id, 'svg'),
        },
        {
          label: 'Export layer DXF',
          disabled: !canExport || !menuLayer.geometry?.boundsMm,
          run: () => onExport(menuLayer.id, 'dxf'),
        },
        {
          label: 'Export layer Gerber',
          disabled:
            !canExport ||
            !(
              menuLayer.geometry?.boundsMm ||
              (menuLayer.source && menuLayer.geometry?.sourceOperations)
            ),
          run: () => onExport(menuLayer.id, 'gbr'),
        },
        {
          label: 'Export layer PDF',
          disabled: !canExport || !menuLayer.geometry?.boundsMm,
          run: () => onExport(menuLayer.id, 'pdf'),
        },
      ]
    : [];
  const actions: MenuAction[] = menuLayer
    ? [
        {
          label: hasObjectSelection ? 'Add all objects to selection' : 'Select all objects',
          disabled:
            !menuLayer.visible ||
            menuLayer.opacity <= 0 ||
            menuLayer.state !== 'ready' ||
            !menuLayer.geometry?.boundsMm,
          run: () => onSelectObjects(menuLayer.id),
        },
        ...layerActions.map((action) => ({
          ...action,
          run: () => {
            if (hasObjectSelection) inspectMenuLayer(menuLayer);
            action.run();
          },
        })),
        {
          label: menuIds.length > 1 ? 'Delete selected layers' : 'Remove layer',
          shortcut: 'Delete',
          run: () => remove(menuIds),
        },
      ]
    : [];
  const endDrag = () => {
    dragId.current = null;
    setDragging(null);
    setDrop(null);
  };
  // Require both local drag ownership and the custom MIME type before interpreting an internal reorder.
  const internalDrag = (event: DragEvent) =>
    dragId.current !== null && Array.from(event.dataTransfer.types).includes(dragType);
  return (
    <section
      className={styles.panel}
      aria-label="Layers"
      onDragOver={(event) => {
        if (Array.from(event.dataTransfer.types).includes('Files')) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        onFiles(event.dataTransfer.files);
      }}
    >
      <SplitPanels
        primaryLabel="Layers list"
        secondaryLabel="Layer properties"
        resetKey={selected}
        ratio={ratio}
        onRatio={onRatio}
        primary={
          <div className={styles.stack}>
            <header className={styles.header}>
              <h2>Layers ({layers.length})</h2>
              <button
                type="button"
                disabled={!layers.length}
                onClick={() =>
                  onSelect(
                    selected ?? display[0]?.id ?? null,
                    display.map((layer) => layer.id),
                  )
                }
              >
                Select all
              </button>
              <Tooltip
                asChild
                description="Delete all layers. Shift+Delete or Shift+click skips confirmation."
              >
                <button
                  type="button"
                  disabled={!layers.length}
                  aria-keyshortcuts="Delete Shift+Delete"
                  onKeyDown={(event) => handleDeleteKey(event, requestDeleteAll)}
                  onClick={(event) => requestDeleteAll(event.shiftKey)}
                >
                  Delete all
                </button>
              </Tooltip>
              <Tooltip asChild description="Layer actions">
                <button
                  type="button"
                  aria-label="Layer actions"
                  disabled={!active}
                  aria-haspopup="menu"
                  aria-expanded={menu !== null}
                  onClick={(event) => {
                    if (!active) return;
                    const rect = event.currentTarget.getBoundingClientRect();
                    openMenu(active, rect.left, rect.bottom);
                  }}
                >
                  ⋯
                </button>
              </Tooltip>
            </header>
            <fieldset className={styles.controls} aria-label="Selected layer appearance">
              <Tooltip asChild description="Selected layer colour">
                <input
                  type="color"
                  aria-label="Selected layer colour"
                  value={active?.colour ?? '#8ee1bf'}
                  disabled={!active}
                  onChange={(event) => {
                    updateSelected({ colour: event.target.value });
                  }}
                />
              </Tooltip>
              <label htmlFor="layer-opacity">Opacity</label>
              <input
                id="layer-opacity"
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={active?.opacity ?? 1}
                disabled={!active}
                onChange={(event) => {
                  updateSelected({ opacity: Number(event.target.value) });
                }}
              />
              <output>{active ? `${Math.round(active.opacity * 100)}%` : '—'}</output>
            </fieldset>
            <section
              tabIndex={-1}
              onKeyDown={(event) => {
                if (
                  !(event.target instanceof HTMLButtonElement) &&
                  event.target !== event.currentTarget
                )
                  return;
                if (event.key === 'Delete') {
                  event.preventDefault();
                  remove(selectedIds);
                } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
                  event.preventDefault();
                  onSelect(
                    selected ?? display[0]?.id ?? null,
                    display.map((layer) => layer.id),
                  );
                }
              }}
              className={styles.list}
              ref={list}
              aria-label="Layer stack: topmost first"
              onDragOver={(event) => {
                if (event.target !== event.currentTarget || !internalDrag(event)) return;
                const last = display.at(-1);
                if (!last) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                setDrop({ id: last.id, edge: 'after' });
              }}
              onDrop={(event) => {
                if (event.target !== event.currentTarget || !internalDrag(event)) return;
                event.preventDefault();
                event.stopPropagation();
                const last = display.at(-1);
                if (last && dragId.current)
                  onReorder(dragId.current, { id: last.id, edge: 'after' });
                endDrag();
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                  setDrop(null);
              }}
            >
              {!layers.length && (
                <p className={styles.empty}>
                  Choose or drop artwork or pick and place files, or open a project.
                </p>
              )}
              {display.map((layer) => {
                const index = layers.indexOf(layer);
                const diagnostics = layer.diagnostics.filter((diagnostic) =>
                  isDiagnosticVisible(diagnostic),
                );
                const errors = diagnostics.filter((item) => item.severity === 'error').length;
                const hasErrors = errors > 0 || layer.state === 'error';
                return (
                  <Fragment key={layer.id}>
                    <section
                      key={layer.id}
                      className={styles.layer}
                      aria-label={`Layer ${index + 1}`}
                      data-layer-id={layer.id}
                      data-selected={selectedIds.includes(layer.id)}
                      data-hidden={!layer.visible}
                      data-dragging={dragging === layer.id}
                      data-drop={drop?.id === layer.id ? drop.edge : undefined}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        openMenu(layer, event.clientX, event.clientY);
                      }}
                      onDragOver={(event) => {
                        if (!internalDrag(event)) return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = 'move';
                        const rect = event.currentTarget.getBoundingClientRect();
                        setDrop({
                          id: layer.id,
                          edge: event.clientY < rect.top + rect.height / 2 ? 'before' : 'after',
                        });
                        const bounds = list.current?.getBoundingClientRect();
                        if (bounds && list.current) {
                          if (event.clientY < bounds.top + 28) list.current.scrollTop -= 12;
                          else if (event.clientY > bounds.bottom - 28) list.current.scrollTop += 12;
                        }
                      }}
                      onDrop={(event) => {
                        if (!internalDrag(event)) return;
                        event.preventDefault();
                        event.stopPropagation();
                        const id = dragId.current;
                        const rect = event.currentTarget.getBoundingClientRect();
                        if (id)
                          onReorder(id, {
                            id: layer.id,
                            edge: event.clientY < rect.top + rect.height / 2 ? 'before' : 'after',
                          });
                        endDrag();
                      }}
                    >
                      <label className={styles.visibility}>
                        <input
                          type="checkbox"
                          aria-label={`Visible ${layer.displayName}`}
                          checked={layer.visible}
                          onChange={(event) =>
                            updateGroup(layer, { visible: event.target.checked })
                          }
                        />
                        <svg viewBox="0 0 20 16" aria-hidden="true">
                          <path d="M1 8 Q10 -3 19 8 Q10 19 1 8Z" />
                          <circle cx="10" cy="8" r="2.5" />
                        </svg>
                      </label>
                      <button
                        type="button"
                        className={styles.drawing}
                        style={{ color: layer.colour }}
                        aria-label={`Toggle drawing style ${layer.displayName}`}
                        aria-pressed={layer.viewMode === 'outlines'}
                        data-mode={layer.viewMode ?? 'filled'}
                        onClick={() =>
                          updateGroup(layer, {
                            viewMode: layer.viewMode === 'outlines' ? 'filled' : 'outlines',
                          })
                        }
                      >
                        <svg viewBox="0 0 18 18" aria-hidden="true">
                          <rect x="3" y="3" width="12" height="12" />
                        </svg>
                      </button>
                      {rename?.id === layer.id ? (
                        <input
                          ref={nameInput}
                          className={styles.rename}
                          aria-label={`Name of layer ${index + 1}`}
                          value={rename.value}
                          onChange={(event) => setRename({ ...rename, value: event.target.value })}
                          onBlur={() => finishRename(true)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === 'Escape') {
                              event.preventDefault();
                              finishRename(event.key === 'Enter');
                            }
                          }}
                        />
                      ) : (
                        <Tooltip
                          asChild
                          description={`${layer.sourceName} · ${layer.sourceUnits ?? 'Unknown units'} · ${layer.classification ?? 'Unknown'}`}
                        >
                          <button
                            type="button"
                            className={styles.select}
                            aria-label={`Select layer ${index + 1}: ${layer.displayName}`}
                            aria-pressed={selectedIds.includes(layer.id)}
                            ref={(button) => {
                              if (button) buttons.current.set(layer.id, button);
                              else buttons.current.delete(layer.id);
                            }}
                            draggable
                            onDragStart={(event) => {
                              dragId.current = layer.id;
                              setDragging(layer.id);
                              setMenu(null);
                              onSelect(layer.id);
                              event.dataTransfer.effectAllowed = 'move';
                              event.dataTransfer.setData(dragType, layer.id);
                            }}
                            onDragEnd={endDrag}
                            onClick={(event) => select(layer.id, event)}
                            onDoubleClick={() => startRename(layer)}
                            onKeyDown={(event) => {
                              if (
                                event.key === 'ContextMenu' ||
                                (event.shiftKey && event.key === 'F10')
                              ) {
                                event.preventDefault();
                                const rect = event.currentTarget.getBoundingClientRect();
                                openMenu(layer, rect.left, rect.bottom);
                              } else if (event.key === 'F2') {
                                event.preventDefault();
                                startRename(layer);
                              } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                                event.preventDefault();
                                const direction = event.key === 'ArrowUp' ? -1 : 1;
                                if (event.altKey) move(layer, direction);
                                else {
                                  const next = display[display.indexOf(layer) + direction];
                                  if (next) {
                                    select(next.id, event);
                                    focusLayer(next.id);
                                  }
                                }
                              } else if (event.key === 'Home' || event.key === 'End') {
                                event.preventDefault();
                                const next = event.key === 'Home' ? display[0] : display.at(-1);
                                if (next) {
                                  select(next.id, event);
                                  focusLayer(next.id);
                                }
                              }
                            }}
                          >
                            <span className={styles.name}>{layer.displayName}</span>
                          </button>
                        </Tooltip>
                      )}
                      {(diagnostics.length > 0 || layer.state !== 'ready') && (
                        <Tooltip asChild description="Show layer diagnostics">
                          <button
                            type="button"
                            className={styles.issue}
                            aria-label={`Layer ${index + 1}: ${errors ? `${errors} errors` : diagnostics.length ? `${diagnostics.length} warnings` : layer.state}`}
                            data-error={hasErrors}
                            onClick={() => {
                              onSelect(layer.id);
                              setDiagnosticId(layer.id);
                            }}
                          >
                            <svg viewBox="0 0 16 16" aria-hidden="true">
                              {hasErrors ? (
                                <>
                                  <circle cx="8" cy="8" r="6" />
                                  <path d="M5.5 5.5 10.5 10.5 M10.5 5.5 5.5 10.5" />
                                </>
                              ) : (
                                <>
                                  <path d="M8 1.5 15 14.5 H1 Z" />
                                  <path d="M8 5.5 V9 M8 11 V12" />
                                </>
                              )}
                            </svg>
                          </button>
                        </Tooltip>
                      )}
                    </section>
                    {onStencilEdit && (
                      <StencilOperationStack
                        layer={layer}
                        disabled={stencilDisabled}
                        onEdit={(id) => onStencilEdit(layer.id, id)}
                        onToggle={(id) => onStencilToggle?.(layer.id, id)}
                      />
                    )}
                  </Fragment>
                );
              })}
            </section>
          </div>
        }
        secondary={
          <div className={styles.details} ref={properties} tabIndex={-1}>
            <h2 className={styles.propertyHeader}>
              Layer properties{active ? ` · ${active.displayName}` : ''}
            </h2>
            {active ? (
              <>
                <label className={styles.kind}>
                  Type{' '}
                  <select
                    aria-label="Selected layer type"
                    value={active.classification ?? 'Unknown'}
                    onChange={(event) =>
                      onUpdate(active.id, {
                        classification: event.target.value,
                        classificationSource: 'manual',
                      })
                    }
                  >
                    {layerKinds.map((kind) => (
                      <option key={kind}>{kind}</option>
                    ))}
                  </select>
                </label>
                <p className={styles.source}>
                  {active.artworkEdited ? 'Edited artwork · ' : ''}
                  {active.sourceName !== active.displayName
                    ? `Source: ${active.sourceName} · `
                    : ''}
                  {active.sourceUnits ?? '—'} · {active.state}
                </p>
                {details}
                {active.diagnostics
                  .filter((diagnostic) => isDiagnosticVisible(diagnostic))
                  .map((diagnostic, index) => (
                    <p
                      className={styles.diagnostic}
                      // biome-ignore lint/suspicious/noArrayIndexKey: This immutable import result can contain identical diagnostics for separate macro instantiations.
                      key={`${diagnostic.code}-${diagnostic.span?.startOffset}-${index}`}
                    >
                      {diagnostic.span
                        ? `${diagnostic.span.startLine}:${diagnostic.span.startColumn} `
                        : ''}
                      {diagnostic.code}: {diagnostic.message}
                    </p>
                  ))}
              </>
            ) : (
              <p className={styles.empty}>Select a layer.</p>
            )}
          </div>
        }
      />
      {menu && menuLayer && (
        <ContextMenu
          label="Layer actions"
          position={menu}
          actions={actions}
          onClose={(restore) => {
            setMenu(null);
            if (restore) focusLayer(menu.id);
          }}
        />
      )}
      {deleteAll && (
        <ProjectDialog
          question={{
            kind: 'remove',
            message: `Delete all ${deleteAll.length} layers? You can undo this action.`,
          }}
          onAnswer={(answer) => {
            setDeleteAll(null);
            if (answer) remove(deleteAll);
          }}
        />
      )}
      {diagnosticLayer && (
        <DiagnosticsDialog
          key={diagnosticLayer.id}
          layers={layers}
          layer={diagnosticLayer}
          onClose={() => setDiagnosticId(null)}
        />
      )}
    </section>
  );
}
