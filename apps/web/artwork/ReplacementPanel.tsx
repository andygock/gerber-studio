import {
  type GeometryDocument,
  type PatternMatch,
  selectionItems,
  transformPoint,
} from '@gerber-studio/geometry';
import type { InterpretationOptions } from '@gerber-studio/gerber-interpreter';
import type { ArtworkReplacement, BoardLayer, BoundsMm, PointMm } from '@gerber-studio/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { gerberOptions } from '../import/config';
import { DcodeReplacementPanel } from '../library/DcodeReplacementPanel';
import type { DcodeSettings } from '../library/dcodes';
import { relativeLibraryMatches } from '../library/matching';
import type { LibraryRevision, LibraryRule } from '../library/model';
import { libraryInWorker } from '../library/worker';
import { PanelSection } from '../viewer/PanelGroup';
import type { PatternSelection } from '../viewer/usePatternSelection';
import { DxfImportFields } from './DxfImportFields';
import type { DxfImportSettings, DxfPattern } from './dxf';
import { artworkSubset } from './geometry';
import { PatternPreview } from './PatternPreview';
import styles from './ReplacementPanel.module.css';
import {
  type Alignment,
  defaultAlignment,
  geometryCentre,
  type ReplacementPreview,
  type ReplacementRequest,
  referenceInstance,
} from './replacement';
import { replacementInWorker } from './replacement-worker';
import { svgTree } from './svg';
import type { ArtworkEditing } from './types';

// Overlay ownership is the exact layer geometry snapshot, not just a reusable layer ID.
export type ReplacementOverlay = {
  readonly layerId: string;
  readonly owner: GeometryDocument;
} & (
  | { readonly view: 'changes'; readonly preview: ReplacementPreview }
  // Result display needs only canonical geometry; difference masks can arrive afterwards.
  | {
      readonly view: 'result';
      readonly preview: Pick<ReplacementPreview, 'geometry'> | ReplacementPreview;
    }
);
type PointKey = 'sourceA' | 'sourceB' | 'targetA' | 'targetB';
// Local edit settings are preserved by the project codec, which validates recipes before opening them.
interface Recipe {
  // Canonical snapshot keeps adjustment independent of browser library availability or later revisions.
  readonly libraryPattern?: GeometryDocument;
  readonly libraryDcode?: DcodeSettings;
  // Absent in historical projects means DXF; source text remains editable after save/open.
  readonly format?: 'dxf' | 'svg' | 'gbr';
  // Keep Gerber compatibility/negative-image settings with the source for later adjustment.
  readonly interpretationOptions?: InterpretationOptions;
  readonly text: string;
  readonly filename: string;
  readonly units: 'mm' | 'in';
  readonly layers: readonly string[];
  readonly dxfSettings?: DxfImportSettings;
  readonly referenceIds: readonly string[];
  readonly instances: readonly (PatternMatch & { orientationDegrees?: number })[];
  readonly alignment: Alignment;
  readonly boundary: BoundsMm | null;
  readonly minimumWebMm: number;
}
// The current layer owns the preview; an adjusted operation still resolves its IDs against its original input.
interface Draft {
  readonly owner: GeometryDocument;
  readonly input: GeometryDocument;
  readonly referenceIds: readonly string[];
  readonly matches: readonly PatternMatch[];
  readonly included: readonly number[];
  readonly orientations: Readonly<Record<number, string>>;
  readonly adjustId?: string;
}

// Keep preview work local to a stable draft; only the board callback may publish an artwork/history transaction.
export function ReplacementPanel({
  layer,
  selection,
  editing,
  onOverlay,
  onPick,
  onFit,
  librarySource,
  libraryRule,
}: {
  layer: BoardLayer<GeometryDocument>;
  selection: PatternSelection;
  editing: ArtworkEditing;
  onOverlay: (overlay: ReplacementOverlay | null) => void;
  onPick: (handler: ((point: PointMm) => void) | null) => void;
  onFit?: (geometry: GeometryDocument) => void;
  librarySource?: LibraryRevision | null;
  libraryRule?: LibraryRule | null;
}) {
  const [draft, setDraft] = useState<Draft | null>(null),
    [name, setName] = useState('Pattern replacement');
  const [text, setText] = useState(''),
    [filename, setFilename] = useState(''),
    [cad, setCad] = useState<DxfPattern | null>(null);
  const [format, setFormat] = useState<'dxf' | 'svg' | 'gbr'>('dxf');
  const [dxfSettings, setDxfSettings] = useState<DxfImportSettings>({ mode: 'nested', types: [] });
  const [sourceOptions, setSourceOptions] = useState<InterpretationOptions>(gerberOptions);
  const [units, setUnits] = useState<'mm' | 'in'>('mm'),
    [layers, setLayers] = useState<readonly string[]>([]),
    [confirmed, setConfirmed] = useState(false);
  const [pattern, setPattern] = useState<GeometryDocument | null>(null),
    [alignment, setAlignment] = useState<Alignment>(defaultAlignment);
  const [boundary, setBoundary] = useState<BoundsMm | null>(null),
    [minimumWeb, setMinimumWeb] = useState('0.2');
  const [preview, setPreview] = useState<ReplacementPreview | null>(null),
    [view, setView] = useState<'changes' | 'result'>('changes');
  const [acknowledged, setAcknowledged] = useState(false),
    [status, setStatus] = useState(''),
    [working, setWorking] = useState(false);
  const [pointPick, setPointPick] = useState<PointKey | null>(null);
  const [setPage, setSetPage] = useState(0);
  const [libraryPattern, setLibraryPattern] = useState<GeometryDocument | null>(null);
  const [placement, setPlacement] = useState<'whole' | 'each'>('whole');
  const [dcodeOperation, setDcodeOperation] = useState<ArtworkReplacement<GeometryDocument> | null>(
    null,
  );
  const controller = useRef<AbortController | null>(null),
    generation = useRef(0);
  const valid = draft && layer.geometry === draft.owner;
  const cancel = useCallback(() => {
    generation.current++;
    controller.current?.abort();
    controller.current = null;
    setWorking(false);
  }, []);
  // Warning acceptance belongs to one exact preview and must not survive a placement or unit change.
  const invalidate = useCallback(() => {
    cancel();
    setPreview(null);
    setAcknowledged(false);
    onOverlay(null);
  }, [cancel, onOverlay]);
  const close = () => {
    invalidate();
    setDraft(null);
    setPointPick(null);
    onPick(null);
  };
  // Picking a library row preloads its immutable snapshot; only placement and reviewed Apply affect artwork.
  useEffect(() => {
    if (!librarySource) return;
    invalidate();
    setCad(null);
    setLibraryPattern(librarySource.geometry);
    setPattern(librarySource.geometry);
    setFormat('dxf');
    setText('');
    setFilename(librarySource.name);
    setUnits('mm');
    setLayers([]);
    setConfirmed(true);
  }, [librarySource, invalidate]);
  useEffect(
    () => () => {
      generation.current++;
      controller.current?.abort();
    },
    [],
  );
  // Layer replacement invalidates both the overlay and any asynchronous job based on the old owner.
  useEffect(() => {
    if (draft && layer.geometry !== draft.owner) {
      controller.current?.abort();
      setDraft(null);
      setPreview(null);
      setWorking(false);
      onOverlay(null);
      setPointPick(null);
    }
  }, [draft, layer.geometry, onOverlay]);
  useEffect(() => {
    if (pointPick === 'targetA' || pointPick === 'targetB')
      onPick((point) => {
        invalidate();
        setAlignment((current) => ({ ...current, [pointPick]: point }));
        setPointPick(null);
      });
    else onPick(null);
    return () => onPick(null);
  }, [pointPick, onPick, invalidate]);
  useEffect(() => {
    onOverlay(valid && preview ? { layerId: layer.id, owner: draft.owner, preview, view } : null);
    return () => onOverlay(null);
  }, [valid, preview, view, layer.id, draft, onOverlay]);
  // Generation checks also cover file reads and captured late callbacks that cannot be cancelled cooperatively.
  const run = async <T,>(job: (signal: AbortSignal) => Promise<T>, done: (result: T) => void) => {
    cancel();
    const abort = new AbortController(),
      token = ++generation.current;
    controller.current = abort;
    setWorking(true);
    setStatus('Working…');
    try {
      const result = await job(abort.signal);
      if (token === generation.current && !abort.signal.aborted) {
        setStatus('');
        done(result);
      }
    } catch (error) {
      if (token === generation.current)
        setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      if (token === generation.current) {
        controller.current = null;
        setWorking(false);
      }
    }
  };
  // Freeze the original reference selection separately from the result-table selection used to choose occurrences.
  const start = () => {
    if (!layer.geometry) return;
    invalidate();
    setPointPick(null);
    setAlignment(defaultAlignment);
    setBoundary(null);
    setName('Pattern replacement');
    setStatus('');
    setSetPage(0);
    const selectedIds = selection.result ? selection.sourceIds : selection.ids;
    const individual = !selection.result && placement === 'each';
    const referenceIds = individual ? selectedIds.slice(0, 1) : selectedIds;
    if (librarySource && referenceIds.length) {
      setName(`Replace with ${librarySource.name}`);
      setAlignment({
        ...defaultAlignment,
        mode: 'anchor',
        sourceA: librarySource.anchor,
        targetA: geometryCentre(artworkSubset(layer.geometry, referenceIds)),
      });
    }
    const items = selectionItems(layer.geometry),
      first = items.find((item) => item.id === referenceIds[0]);
    const matches =
      individual && first
        ? selectedIds.map((id) => {
            const item = items.find((item) => item.id === id);
            if (!item) throw new Error('Selected item is unavailable.');
            return {
              ...referenceInstance([id]),
              transform: {
                angle: 0,
                translation: {
                  x: item.centre.x - first.centre.x,
                  y: item.centre.y - first.centre.y,
                },
              },
            };
          })
        : selection.result?.matches.length
          ? selection.result.matches
          : [referenceInstance(referenceIds)];
    const included = selection.matchIndices.length
      ? selection.matchIndices
      : matches.map((_, i) => i);
    setDraft({
      owner: layer.geometry,
      input: layer.geometry,
      referenceIds,
      matches,
      included,
      orientations: {},
    });
  };
  const read = async (file: File) => {
    setLibraryPattern(null);
    invalidate();
    setPattern(null);
    setCad(null);
    setConfirmed(false);
    setFilename(file.name);
    setText('');
    await run(
      async (signal) => {
        if (file.size > 1_000_000) throw new Error('Replacement source exceeds 1 MB.');
        const source = await file.text();
        if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
        const sourceFormat: 'dxf' | 'svg' | 'gbr' = file.name.toLowerCase().endsWith('.svg')
          ? 'svg'
          : file.name.toLowerCase().endsWith('.dxf')
            ? 'dxf'
            : 'gbr';
        const input = await replacementInWorker(
          {
            kind: 'read',
            text: source,
            format: sourceFormat,
            ...(sourceFormat === 'gbr' ? { options: gerberOptions } : {}),
            ...(sourceFormat === 'svg' ? { svg: svgTree(source) } : {}),
          },
          signal,
        );
        return { source, input, sourceFormat };
      },
      ({ source, input, sourceFormat }) => {
        setFormat(sourceFormat);
        setSourceOptions(gerberOptions);
        setText(source);
        setCad(input);
        setUnits(input.units ?? 'mm');
        setLayers(input.layers);
        setDxfSettings({ mode: 'nested', types: [...new Set(input.entities.map((e) => e.type))] });
        if (input.geometry) {
          setPattern(input.geometry);
          setConfirmed(true);
        }
      },
    );
  };
  const importPattern = () => {
    if (!cad) return;
    invalidate();
    void run(
      (signal) =>
        replacementInWorker({ kind: 'import', pattern: cad, units, layers, dxfSettings }, signal),
      (geometry) => {
        setPattern(geometry);
        setConfirmed(true);
      },
    );
  };
  const request = (): ReplacementRequest => {
    if (!draft || !pattern)
      throw new Error('Import artwork and confirm any DXF units/layers first.');
    const instances = draft.included.map((index) => {
      const raw = draft.matches[index];
      if (!raw) throw new Error('Match is unavailable.');
      // Clearing an override must restore the search transform, not silently keep a saved recipe's old override.
      const { orientationDegrees: _previousOrientation, ...match } = raw as PatternMatch & {
        orientationDegrees?: number;
      };
      const orientation = draft.orientations[index];
      if (orientation === undefined || orientation.trim() === '') return match;
      const angle = Number(orientation);
      if (!Number.isFinite(angle)) throw new Error('Match orientation must be finite.');
      return { ...match, orientationDegrees: angle };
    });
    return {
      base: draft.input,
      pattern,
      referenceIds: draft.referenceIds,
      instances,
      alignment,
      boundary,
      minimumWebMm: minimumWeb.trim() === '' ? NaN : Number(minimumWeb),
    };
  };
  const showPreview = () => {
    invalidate();
    void run((signal) => {
      if (!draft || !layer.geometry) throw new Error('Replacement layer is unavailable.');
      return replacementInWorker(
        {
          kind: 'preview',
          request: request(),
          operationContext: {
            current: layer.geometry,
            baseline: layer.artworkReplacementBase ?? layer.geometry,
            operations: layer.artworkReplacements ?? [],
            adjustId: draft.adjustId ?? null,
          },
        },
        signal,
      );
    }, setPreview);
  };
  const apply = async () => {
    if (
      !valid ||
      !preview ||
      !editing.onReplacement ||
      !name.trim() ||
      (preview.warnings.length && !acknowledged)
    )
      return;
    const parameters = request();
    const recipe: Recipe = {
      ...(libraryPattern ? { libraryPattern } : {}),
      format,
      ...(format === 'dxf' && !libraryPattern ? { dxfSettings } : {}),
      ...(format === 'gbr' ? { interpretationOptions: sourceOptions } : {}),
      text,
      filename,
      units,
      layers,
      referenceIds: parameters.referenceIds,
      instances: parameters.instances,
      alignment,
      boundary,
      minimumWebMm: parameters.minimumWebMm,
    };
    const operation: ArtworkReplacement<GeometryDocument> = {
      id: crypto.randomUUID(),
      name: name.trim(),
      enabled: true,
      inputGeometry: draft.input,
      recipe: JSON.stringify(recipe),
      removalMask: preview.removalMask,
      inserted: preview.inserted,
    };
    if (await editing.onReplacement(layer.id, draft.owner, operation, draft.adjustId)) close();
    else setStatus('Operation was not applied; review the application status.');
  };
  // Restore the original input snapshot for ID lookup; the next preview still replays the current operation list.
  const adjust = (operation: ArtworkReplacement<GeometryDocument>) => {
    if (!layer.geometry) return;
    try {
      const recipe = JSON.parse(operation.recipe) as Recipe;
      if (recipe.libraryDcode) {
        close();
        setDcodeOperation(operation);
        return;
      }
      invalidate();
      setSetPage(0);
      setPointPick(null);
      setDraft({
        owner: layer.geometry,
        input: operation.inputGeometry,
        referenceIds: recipe.referenceIds,
        matches: recipe.instances,
        included: recipe.instances.map((_, i) => i),
        orientations: Object.fromEntries(
          recipe.instances.flatMap((match, i) =>
            match.orientationDegrees === undefined ? [] : [[i, String(match.orientationDegrees)]],
          ),
        ),
        adjustId: operation.id,
      });
      setText(recipe.text);
      setFormat(recipe.format ?? 'dxf');
      setSourceOptions(recipe.interpretationOptions ?? gerberOptions);
      setFilename(recipe.filename);
      setUnits(recipe.units);
      setLayers(recipe.layers);
      setAlignment(recipe.alignment);
      setBoundary(recipe.boundary);
      setMinimumWeb(String(recipe.minimumWebMm));
      setName(operation.name);
      setLibraryPattern(recipe.libraryPattern ?? null);
      if (recipe.libraryPattern) {
        setCad(null);
        setPattern(recipe.libraryPattern);
        setConfirmed(true);
        return;
      }
      setConfirmed(false);
      setPattern(null);
      void run(
        (signal) =>
          replacementInWorker(
            {
              kind: 'read',
              text: recipe.text,
              format: recipe.format ?? 'dxf',
              ...(recipe.format === 'gbr'
                ? { options: recipe.interpretationOptions ?? gerberOptions }
                : {}),
              ...(recipe.format === 'svg' ? { svg: svgTree(recipe.text) } : {}),
            },
            signal,
          ),
        (input) => {
          setCad(input);
          setDxfSettings(
            recipe.dxfSettings ?? {
              mode: 'nested',
              types: [...new Set(input.entities.map((e) => e.type))],
            },
          );
          if (input.geometry) {
            setPattern(input.geometry);
            setConfirmed(true);
          }
        },
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Cannot restore operation settings.');
    }
  };
  // Blank numeric anchors remain invalid (NaN) until completed; they must never silently become zero placement.
  const pointFields = (key: PointKey, label: string) => (
    <fieldset key={key}>
      <legend>{label} (mm)</legend>
      <div className={styles.row}>
        {(['x', 'y'] as const).map((axis) => (
          <label key={axis}>
            {axis.toUpperCase()}
            <input
              aria-label={`${label} ${axis.toUpperCase()} (mm)`}
              type="number"
              step="0.001"
              value={Number.isFinite(alignment[key][axis]) ? alignment[key][axis] : ''}
              onChange={(event) => {
                invalidate();
                setAlignment({
                  ...alignment,
                  [key]: {
                    ...alignment[key],
                    [axis]: event.target.value === '' ? NaN : Number(event.target.value),
                  },
                });
              }}
            />
          </label>
        ))}
        <button type="button" onClick={() => setPointPick(key)}>
          Pick {label.toLowerCase()}
        </button>
      </div>
    </fieldset>
  );
  const disabled = editing.disabled || working;
  const referenceIds = selection.result ? selection.sourceIds : selection.ids;
  return (
    <section className={styles.panel} aria-label="Pattern replacement">
      <div className={styles.body}>
        <h3>Pattern replacement</h3>
        {(librarySource || dcodeOperation) && (
          <DcodeReplacementPanel
            key={`${dcodeOperation?.id ?? librarySource?.id}:${layer.geometry === dcodeOperation?.inputGeometry}`}
            layer={layer}
            revision={librarySource ?? null}
            operation={dcodeOperation}
            rule={libraryRule ?? null}
            editing={editing}
            onOverlay={onOverlay}
            onClose={() => {
              setDcodeOperation(null);
              close();
            }}
          />
        )}
        {libraryRule && !libraryRule.dcode && librarySource && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              if (!layer.geometry) return;
              invalidate();
              const owner = layer.geometry;
              // A placeholder draft captures ownership while the external-template Worker searches.
              setDraft({
                owner,
                input: owner,
                referenceIds: [],
                matches: [],
                included: [],
                orientations: {},
              });
              void run(
                (signal) =>
                  libraryInWorker(
                    {
                      kind: 'match',
                      source: libraryRule.source,
                      target: owner,
                      toleranceMm: libraryRule.toleranceMm,
                    },
                    signal,
                  ),
                (result) => {
                  const first = result.matches[0];
                  if (!first) {
                    setDraft(null);
                    setStatus(
                      result.status === 'incomplete'
                        ? `Incomplete search: ${result.reason}`
                        : 'No source matches.',
                    );
                    return;
                  }
                  const relative = relativeLibraryMatches(result);
                  setDraft({
                    owner,
                    input: owner,
                    referenceIds: first.correspondence,
                    matches: relative.matches,
                    included: relative.matches.map((_, i) => i),
                    orientations: {},
                  });
                  setPattern(librarySource.geometry);
                  setLibraryPattern(librarySource.geometry);
                  setConfirmed(true);
                  setName(libraryRule.name);
                  setBoundary(null);
                  setSetPage(0);
                  setAlignment({
                    ...defaultAlignment,
                    mode: 'anchor',
                    sourceA: librarySource.anchor,
                    targetA: transformPoint(geometryCentre(libraryRule.source), first.transform),
                    angleDegrees: (first.transform.angle * 180) / Math.PI,
                  });
                  setStatus(
                    `${result.matches.length} matches${result.status === 'incomplete' ? `; INCOMPLETE: ${result.reason}` : ''}${result.uncertain ? `; ${result.uncertain} unverified` : ''}. Review occurrences and ambiguous orientations.`,
                  );
                },
              );
            }}
          >
            Find saved source: {libraryRule.name}
          </button>
        )}
        {!valid ? (
          <>
            {!selection.result && (
              <label>
                Replace selection as
                <select
                  value={placement}
                  onChange={(e) => setPlacement(e.target.value as 'whole' | 'each')}
                >
                  <option value="whole">One pattern</option>
                  <option value="each">Each item (same orientation)</option>
                </select>
              </label>
            )}
            <button
              type="button"
              disabled={editing.disabled || !referenceIds.length}
              onClick={start}
            >
              Replace selected matches…
            </button>
          </>
        ) : (
          <>
            <fieldset disabled={disabled} className={styles.fields}>
              {librarySource && (
                <button
                  type="button"
                  onClick={() => {
                    invalidate();
                    setPointPick(null);
                    setCad(null);
                    setLibraryPattern(librarySource.geometry);
                    setPattern(librarySource.geometry);
                    setFormat('dxf');
                    setText('');
                    setFilename(librarySource.name);
                    setName(`Replace with ${librarySource.name}`);
                    setUnits('mm');
                    setLayers([]);
                    setConfirmed(true);
                    // Use the saved physical anchor, with explicit centre placement as the target default.
                    setAlignment({
                      ...defaultAlignment,
                      mode: 'anchor',
                      sourceA: librarySource.anchor,
                      targetA: geometryCentre(artworkSubset(draft.input, draft.referenceIds)),
                    });
                  }}
                >
                  Use library shape: {librarySource.name}
                </button>
              )}
              <label>
                Name
                <input
                  type="text"
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label>
                Replacement artwork
                <input
                  aria-label="Upload replacement artwork"
                  type="file"
                  accept=".dxf,.svg,.gbr,.ger,.gerber,.gbx,.gtl,.gbl,.gts,.gbs,.gto,.gbo,.gko,.gml,.gm1,.pho,.art"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void read(file);
                  }}
                />
              </label>
              {filename && <p>{filename}</p>}
              {[
                ...new Set(
                  cad?.diagnostics?.map(
                    (diagnostic) => `${diagnostic.severity}: ${diagnostic.message}`,
                  ) ?? [],
                ),
              ].map((message) => (
                <p key={message}>{message}</p>
              ))}
              {cad && !cad.geometry && (
                <>
                  <label>
                    Drawing units
                    <select
                      aria-label="DXF drawing units"
                      value={units}
                      onChange={(e) => {
                        invalidate();
                        setUnits(e.target.value as 'mm' | 'in');
                        setConfirmed(false);
                        setPattern(null);
                      }}
                    >
                      <option value="mm">Millimetres</option>
                      <option value="in">Inches</option>
                    </select>
                  </label>
                  <p>
                    {cad.units
                      ? `Header: ${cad.units}`
                      : 'Header units missing or unsupported; choose units explicitly.'}
                  </p>
                  <PanelSection
                    title={
                      <>
                        DXF layers ({layers.length}/{cad.layers.length})
                      </>
                    }
                  >
                    <div className={styles.list}>
                      {cad.layers.map((name) => (
                        <label key={name}>
                          <input
                            type="checkbox"
                            checked={layers.includes(name)}
                            onChange={() => {
                              invalidate();
                              setLayers(
                                layers.includes(name)
                                  ? layers.filter((v) => v !== name)
                                  : [...layers, name],
                              );
                              setConfirmed(false);
                              setPattern(null);
                            }}
                          />
                          {name}
                        </label>
                      ))}
                    </div>
                  </PanelSection>
                  <DxfImportFields
                    pattern={cad}
                    value={dxfSettings}
                    onChange={(value) => {
                      invalidate();
                      setDxfSettings(value);
                      setConfirmed(false);
                      setPattern(null);
                    }}
                  />
                  <button
                    type="button"
                    disabled={!layers.length || !dxfSettings.types.length}
                    onClick={importPattern}
                  >
                    Confirm units and layers
                  </button>
                </>
              )}
            </fieldset>
            {confirmed && pattern && (
              <>
                <output>
                  {((pattern.boundsMm?.max.x ?? 0) - (pattern.boundsMm?.min.x ?? 0)).toFixed(3)} ×{' '}
                  {((pattern.boundsMm?.max.y ?? 0) - (pattern.boundsMm?.min.y ?? 0)).toFixed(3)} mm
                  · {pattern.areaMm2.toFixed(3)} mm²
                </output>
                <PatternPreview
                  geometry={pattern}
                  anchors={
                    alignment.mode === 'anchor' || alignment.mode === 'twoPoint'
                      ? [
                          alignment.sourceA,
                          ...(alignment.mode === 'twoPoint' ? [alignment.sourceB] : []),
                        ]
                      : []
                  }
                  onPoint={(p) => {
                    if (pointPick === 'sourceA' || pointPick === 'sourceB') {
                      invalidate();
                      setAlignment({ ...alignment, [pointPick]: p });
                      setPointPick(null);
                    }
                  }}
                />
                <fieldset disabled={disabled} className={styles.fields}>
                  <label>
                    Alignment
                    <select
                      aria-label="Replacement alignment"
                      value={alignment.mode}
                      onChange={(e) => {
                        invalidate();
                        const mode = e.target.value as Alignment['mode'];
                        setAlignment({
                          ...alignment,
                          mode,
                          targetA: geometryCentre(artworkSubset(draft.input, draft.referenceIds)),
                        });
                        setPointPick(null);
                      }}
                    >
                      <option value="centre">Centre to centre</option>
                      <option value="origin">Artwork origin to target</option>
                      <option value="anchor">One anchor + angle</option>
                      <option value="twoPoint">Two corresponding points</option>
                    </select>
                  </label>
                  <label>
                    Rotation (°)
                    <input
                      aria-label="Replacement rotation (degrees)"
                      type="number"
                      step="0.1"
                      value={Number.isFinite(alignment.angleDegrees) ? alignment.angleDegrees : ''}
                      onChange={(e) => {
                        invalidate();
                        setAlignment({
                          ...alignment,
                          angleDegrees: e.target.value === '' ? NaN : Number(e.target.value),
                        });
                      }}
                    />
                  </label>
                  {(['x', 'y'] as const).map((axis) => (
                    <label key={axis}>
                      Offset {axis.toUpperCase()} (mm)
                      <input
                        aria-label={`Replacement offset ${axis.toUpperCase()} (mm)`}
                        type="number"
                        step="0.001"
                        value={
                          Number.isFinite(alignment.offset[axis]) ? alignment.offset[axis] : ''
                        }
                        onChange={(e) => {
                          invalidate();
                          setAlignment({
                            ...alignment,
                            offset: {
                              ...alignment.offset,
                              [axis]: e.target.value === '' ? NaN : Number(e.target.value),
                            },
                          });
                        }}
                      />
                    </label>
                  ))}
                  <label>
                    <input
                      type="checkbox"
                      checked={alignment.mirrorX}
                      onChange={(e) => {
                        invalidate();
                        setAlignment({ ...alignment, mirrorX: e.target.checked });
                      }}
                    />
                    Mirror X (before rotation)
                  </label>
                  {alignment.mode !== 'centre' && (
                    <>
                      {alignment.mode !== 'origin' && pointFields('sourceA', 'Artwork A')}
                      {pointFields('targetA', 'Target A')}
                      {alignment.mode === 'twoPoint' && (
                        <>
                          {pointFields('sourceB', 'Artwork B')}
                          {pointFields('targetB', 'Target B')}
                        </>
                      )}
                    </>
                  )}
                  <label>
                    Remove
                    <select
                      aria-label="Replacement removal mode"
                      value={boundary ? 'boundary' : 'selected'}
                      onChange={(e) => {
                        invalidate();
                        const ids = new Set(draft.referenceIds);
                        const b = selectionItems(draft.input)
                          .filter((item) => ids.has(item.id))
                          .map((item) => item.bounds);
                        setBoundary(
                          e.target.value === 'boundary'
                            ? {
                                min: {
                                  x: Math.min(...b.map((v) => v.min.x)),
                                  y: Math.min(...b.map((v) => v.min.y)),
                                },
                                max: {
                                  x: Math.max(...b.map((v) => v.max.x)),
                                  y: Math.max(...b.map((v) => v.max.y)),
                                },
                              }
                            : null,
                        );
                      }}
                    >
                      <option value="selected">Selected openings only</option>
                      <option value="boundary">Explicit clear rectangle</option>
                    </select>
                  </label>
                  {boundary && (
                    <>
                      <p>Clear rectangle in reference-board coordinates; follows each match.</p>
                      {(['min', 'max'] as const).flatMap((end) =>
                        (['x', 'y'] as const).map((axis) => (
                          <label key={`${end}${axis}`}>
                            {end} {axis.toUpperCase()} (mm)
                            <input
                              aria-label={`Clear boundary ${end} ${axis.toUpperCase()} (mm)`}
                              type="number"
                              step="0.001"
                              value={
                                Number.isFinite(boundary[end][axis]) ? boundary[end][axis] : ''
                              }
                              onChange={(e) => {
                                invalidate();
                                setBoundary({
                                  ...boundary,
                                  [end]: {
                                    ...boundary[end],
                                    [axis]: e.target.value === '' ? NaN : Number(e.target.value),
                                  },
                                });
                              }}
                            />
                          </label>
                        )),
                      )}
                    </>
                  )}
                  <label>
                    Minimum web (mm)
                    <input
                      aria-label="Minimum web (mm)"
                      type="number"
                      min="0"
                      step="0.01"
                      value={minimumWeb}
                      onChange={(e) => {
                        invalidate();
                        setMinimumWeb(e.target.value);
                      }}
                    />
                  </label>
                </fieldset>
              </>
            )}
            <PanelSection
              defaultOpen
              title={
                <>
                  Replacement sets ({draft.included.length}/{draft.matches.length})
                </>
              }
            >
              <div className={styles.row}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    invalidate();
                    setDraft({ ...draft, included: draft.matches.map((_, i) => i) });
                  }}
                >
                  Include all
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    invalidate();
                    setDraft({ ...draft, included: [] });
                  }}
                >
                  Exclude all
                </button>
              </div>
              <div className={styles.list}>
                {draft.matches
                  .slice(setPage * 100, (setPage + 1) * 100)
                  .map((match, localIndex) => {
                    const index = setPage * 100 + localIndex;
                    return (
                      <label key={match.itemIds.join(',')}>
                        <input
                          aria-label={`Replace set ${index + 1}`}
                          type="checkbox"
                          disabled={disabled}
                          checked={draft.included.includes(index)}
                          onChange={() => {
                            invalidate();
                            setDraft({
                              ...draft,
                              included: draft.included.includes(index)
                                ? draft.included.filter((i) => i !== index)
                                : [...draft.included, index],
                            });
                          }}
                        />
                        Set {index + 1} {match.ambiguous ? '· ambiguous' : ''}
                        <input
                          aria-label={`Set ${index + 1} orientation (degrees)`}
                          type="number"
                          placeholder={
                            match.ambiguous
                              ? 'Required'
                              : `${((match.transform.angle * 180) / Math.PI).toFixed(1)}°`
                          }
                          disabled={disabled}
                          value={draft.orientations[index] ?? ''}
                          onChange={(e) => {
                            invalidate();
                            setDraft({
                              ...draft,
                              orientations: { ...draft.orientations, [index]: e.target.value },
                            });
                          }}
                        />
                      </label>
                    );
                  })}
              </div>
              <div className={styles.row}>
                <button
                  type="button"
                  disabled={setPage === 0}
                  onClick={() => setSetPage(setPage - 1)}
                >
                  Previous sets
                </button>
                <span>{setPage + 1}</span>
                <button
                  type="button"
                  disabled={(setPage + 1) * 100 >= draft.matches.length}
                  onClick={() => setSetPage(setPage + 1)}
                >
                  Next sets
                </button>
              </div>
            </PanelSection>
            {selection.result?.status === 'incomplete' && (
              <p>Search incomplete; only the listed verified matches are available.</p>
            )}
            {pointPick && (
              <p role="status">
                Pick {pointPick.startsWith('source') ? 'in the artwork preview' : 'on the board'}.
                Centres and boundaries snap. Numeric coordinates are also available.
              </p>
            )}
            {preview && (
              <>
                <p>
                  Web check measures boundary separation; narrow necks within a single boundary need
                  separate review.
                </p>
                <output aria-label="Replacement summary">
                  {preview.sets} sets · area {(layer.geometry?.areaMm2 ?? 0).toFixed(3)} →{' '}
                  {preview.geometry.areaMm2.toFixed(3)} mm²
                </output>
                <p>
                  <span className={styles.removed}>Red: removed</span> ·{' '}
                  <span className={styles.added}>Green: inserted</span> · grey: retained
                </p>
                {preview.warnings.length > 0 && (
                  <>
                    <ul className={styles.warnings}>
                      {preview.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                    <label>
                      <input
                        type="checkbox"
                        checked={acknowledged}
                        onChange={(e) => setAcknowledged(e.target.checked)}
                      />
                      Accept reported geometry warnings
                    </label>
                  </>
                )}
              </>
            )}
          </>
        )}
        {!!layer.artworkReplacements?.length && (
          <PanelSection defaultOpen title={<>Replacement operations</>}>
            {layer.artworkReplacements
              .filter((operation) => !JSON.parse(operation.recipe).stencil)
              .map((operation) => (
                <div key={operation.id} className={styles.row}>
                  <label>
                    <input
                      type="checkbox"
                      aria-label={`Enable ${operation.name}`}
                      disabled={editing.disabled || working}
                      checked={operation.enabled}
                      onChange={() => {
                        close();
                        editing.onReplacementToggle?.(layer.id, operation.id);
                      }}
                    />
                    {operation.name}
                  </label>
                  <button
                    type="button"
                    disabled={editing.disabled || working}
                    onClick={() => adjust(operation)}
                  >
                    Adjust
                  </button>
                </div>
              ))}
          </PanelSection>
        )}
      </div>
      <footer className={styles.footer}>
        {valid &&
          draft &&
          !working &&
          (editing.disabled ? (
            <p>Wait for the current edit to finish.</p>
          ) : !confirmed || !pattern ? (
            <p>Load and confirm replacement artwork to preview.</p>
          ) : !draft.included.length ? (
            <p>Include at least one target set to preview.</p>
          ) : preview && !name.trim() ? (
            <p>Enter an operation name to apply.</p>
          ) : preview && preview.warnings.length > 0 && !acknowledged ? (
            <p>Review and accept the reported geometry warnings to apply.</p>
          ) : null)}

        {valid && draft && (
          <>
            <div className={styles.row}>
              <button
                type="button"
                disabled={disabled || !confirmed || !pattern || !draft.included.length}
                onClick={showPreview}
                aria-label="Preview replacement"
              >
                Preview
              </button>
              {preview && (
                <button
                  type="button"
                  disabled={
                    disabled || !name.trim() || (preview.warnings.length > 0 && !acknowledged)
                  }
                  aria-label={draft.adjustId ? 'Apply adjustment' : 'Apply replacement'}
                  onClick={() => void apply()}
                >
                  Apply
                </button>
              )}
              <button
                type="button"
                aria-label="Close replacement"
                onClick={close}
                disabled={editing.disabled}
              >
                Discard
              </button>
            </div>
            {preview && (
              <div className={styles.row}>
                <label>
                  <input
                    type="checkbox"
                    checked={view === 'result'}
                    onChange={(e) => setView(e.target.checked ? 'result' : 'changes')}
                  />
                  Show final geometry
                </label>
                {onFit && (
                  <button type="button" onClick={() => onFit(preview.geometry)}>
                    Fit preview
                  </button>
                )}
              </div>
            )}
          </>
        )}
        {working && (
          <button
            type="button"
            onClick={() => {
              cancel();
              setStatus('Cancelled.');
            }}
          >
            Cancel pattern preview
          </button>
        )}
        {status && <p role="status">{status}</p>}
      </footer>
    </section>
  );
}
