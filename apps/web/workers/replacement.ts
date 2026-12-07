import { contourBounds, type GeometryDocument, unionBounds } from '@gerber-studio/geometry';
import { type InterpretationOptions, interpretGerber } from '@gerber-studio/gerber-interpreter';
import type {
  ArtworkReplacement,
  DrawingArray,
  DrawingDefinition,
  PointMm,
} from '@gerber-studio/shared';
import { arrayGeometry } from '../artwork/arrays';
import { replayDrawings } from '../artwork/drawing';
import {
  type DxfImportSettings,
  type DxfPattern,
  readDxf,
  resolveDxf,
  resolveDxfHatches,
  resolveMergedDxf,
} from '../artwork/dxf';
import { type DxfGerber, dxfToGerber } from '../artwork/dxf/gerber';
import {
  type DxfLinework,
  dxfLinework,
  outsideDxfPolylines,
  uniqueDxfEdges,
  writeDxfLinework,
} from '../artwork/dxf/linework';
import {
  type DxfReference,
  type DxfReviewItem,
  dxfReference,
  dxfReviewRole,
} from '../artwork/dxf/review';
import { type DxfInputUnits, dxfUnitFactor } from '../artwork/dxf/units';
import { artworkSubset, pasteArtwork } from '../artwork/geometry';
import { type MirrorAxis, mirrorArtwork } from '../artwork/mirror';
import { copyArtwork, mergeArtworkSubsets, moveArtwork } from '../artwork/move';
import { replayReplacements } from '../artwork/operations';
import {
  combineArtwork,
  prepareReplacement,
  type ReplacementPreview,
  type ReplacementRequest,
  transformGeometry,
} from '../artwork/replacement';
import { previewStencil, type StencilEdit } from '../artwork/stencil';
import { analyseModification, type StencilBaselineChecks } from '../artwork/stencil-analysis';
import { checkStencil, type StencilProfile, type StencilReport } from '../artwork/stencil-checks';
import { gridMeasures } from '../artwork/stencil-grid';
import {
  makeStencilOperation,
  type StencilModification,
  type StencilModificationPreview,
  type StencilVisualPreview,
  stencilChanges,
  stencilCoverage,
  stencilOperands,
  stencilRecipe,
  validateStencilModification,
} from '../artwork/stencil-modifications';
import {
  analyseStencilRelease,
  type StencilReleaseReport,
  type StencilReleaseSettings,
} from '../artwork/stencil-release';
import { portableStencilReport, type StencilReportContext } from '../artwork/stencil-report';
import {
  type AssignmentRow,
  assignStencil,
  batchRecipes,
  makeStencilBatch,
  type StencilBatch,
  type StencilSetup,
} from '../artwork/stencil-rules';
import type { ImportedSvg } from '../artwork/svg-wasm';
import type { ArtworkSelection } from '../artwork/types';
import { gerberOptions, isDiagnosticVisible } from '../import/config';
import { type DcodeSettings, previewDcode } from '../library/dcodes';

// Separate syntax reading from explicitly confirmed unit/layer admission; previews/replay return canonical geometry.
export interface DxfSimplification {
  readonly drawing: DxfLinework;
  readonly hatches: ReturnType<typeof resolveDxfHatches>;
  readonly bounds: DxfLinework['bounds'];
  readonly previewBounds: DxfLinework['bounds'];
  readonly review: readonly DxfReviewItem[];
  readonly references: readonly DxfReference[];
  readonly material: GeometryDocument | null;
  readonly materialIssue: string | null;
  readonly text: string | null;
  readonly duplicates: number;
}
export interface StencilAssignmentPreview {
  readonly assignmentRows: readonly AssignmentRow[];
  readonly report: import('../artwork/stencil-report').PortableStencilReport;
}
export type ReplacementJob =
  | {
      readonly kind: 'dxfGerber';
      readonly pattern: DxfPattern;
      readonly units: DxfInputUnits;
      readonly layers: readonly string[];
      readonly settings: DxfImportSettings;
      readonly separateFrames: boolean;
      readonly closedAsLinework?: boolean;
      readonly lineWidthMm: number;
    }
  | {
      readonly kind: 'stencilAssignments';
      readonly current: GeometryDocument;
      readonly input: GeometryDocument;
      readonly setup: StencilSetup;
      readonly reportContext: StencilReportContext;
    }
  | {
      readonly kind: 'stencilBatch';
      readonly reportContext?: StencilReportContext;
      readonly current: GeometryDocument;
      readonly input: GeometryDocument;
      readonly baseline: GeometryDocument;
      readonly operations: readonly ArtworkReplacement<GeometryDocument>[];
      readonly batch: StencilBatch;
      readonly adjustId: string | null;
    }
  | {
      readonly kind: 'stencilFeedback';
      readonly baselineChecks?: StencilBaselineChecks;
      readonly current: GeometryDocument;
      readonly preview: StencilModificationPreview;
      readonly recipe: StencilModification;
      readonly reportContext: StencilReportContext;
    }
  | {
      readonly kind: 'stencilOperand';
      readonly input: GeometryDocument;
      readonly recipe: StencilModification;
    }
  | {
      readonly kind: 'stencilModification';
      readonly progressive?: boolean;
      readonly includeDrawingSample?: boolean;
      readonly baselineChecks?: StencilBaselineChecks;
      readonly reportContext?: StencilReportContext;
      readonly current: GeometryDocument;
      readonly input: GeometryDocument;
      readonly baseline: GeometryDocument;
      readonly operations: readonly ArtworkReplacement<GeometryDocument>[];
      readonly recipe: StencilModification;
      readonly adjustId: string | null;
    }
  | {
      readonly kind: 'simplifyDxf';
      readonly outside?: boolean;
      readonly pattern: DxfPattern;
      readonly units: DxfInputUnits;
      readonly layers: readonly string[];
      readonly types: readonly string[];
      readonly indices?: readonly number[];
      readonly review?: boolean;
      readonly materialMode?: DxfImportSettings['mode'];
      readonly closedAsLinework?: boolean;
      readonly mergeTouchingOuter?: boolean;
      readonly unique: boolean;
    }
  | {
      readonly kind: 'dcode';
      readonly base: GeometryDocument;
      readonly pattern: GeometryDocument;
      readonly settings: DcodeSettings;
      readonly operationContext?: {
        readonly current: GeometryDocument;
        readonly baseline: GeometryDocument;
        readonly operations: readonly ArtworkReplacement<GeometryDocument>[];
        readonly adjustId: string | null;
      };
    }
  | {
      readonly kind: 'stencilRelease';
      readonly geometry: GeometryDocument;
      readonly settings: StencilReleaseSettings;
    }
  | {
      readonly kind: 'stencilCheck';
      readonly geometry: GeometryDocument;
      readonly profile: StencilProfile;
    }
  | {
      readonly kind: 'stencil';
      readonly geometry: GeometryDocument;
      readonly ids: readonly string[];
      readonly edit: StencilEdit;
    }
  | {
      readonly kind: 'array';
      readonly geometry: GeometryDocument;
      readonly ids: readonly string[];
      readonly array: DrawingArray;
    }
  | {
      readonly kind: 'drawing';
      readonly base: GeometryDocument;
      readonly drawings: readonly DrawingDefinition[];
    }
  | {
      readonly kind: 'transfer';
      readonly targets: readonly ArtworkSelection[];
      readonly offset: PointMm;
    }
  | {
      readonly kind: 'move' | 'copy';
      readonly geometry: GeometryDocument;
      readonly ids: readonly string[];
      readonly offset: { readonly x: number; readonly y: number };
    }
  | {
      readonly kind: 'mirror';
      readonly geometry: GeometryDocument;
      readonly ids: readonly string[];
      readonly axis: MirrorAxis;
      readonly keepOriginals: boolean;
    }
  | {
      readonly kind: 'paste';
      readonly target: GeometryDocument;
      readonly copied: GeometryDocument;
      readonly offset: { readonly x: number; readonly y: number };
    }
  | { readonly kind: 'difference'; readonly a: GeometryDocument; readonly b: GeometryDocument }
  | {
      readonly kind: 'read';
      readonly text: string;
      readonly format?: 'dxf' | 'svg' | 'gbr';
      readonly separateSvgLayers?: boolean;
      readonly options?: InterpretationOptions;
    }
  | {
      readonly kind: 'import';
      // The workspace can explicitly merge touching DXF outlines before admitting them as material.
      readonly mergeTouchingOuter?: boolean;
      readonly dxfSettings?: DxfImportSettings;
      readonly pattern: DxfPattern;
      readonly units: DxfInputUnits;
      readonly layers: readonly string[];
    }
  | {
      readonly kind: 'preview';
      readonly request: ReplacementRequest;
      readonly operationContext?: {
        readonly current: GeometryDocument;
        readonly baseline: GeometryDocument;
        readonly operations: readonly ArtworkReplacement<GeometryDocument>[];
        readonly adjustId: string | null;
      };
    }
  | {
      readonly kind: 'replay';
      readonly base: GeometryDocument;
      readonly operations: readonly ArtworkReplacement<GeometryDocument>[];
    };
export type StencilOperand = ReturnType<typeof stencilOperands>[number];
export type ReplacementResult<T extends ReplacementJob> = T extends { kind: 'dxfGerber' }
  ? DxfGerber
  : T extends { kind: 'stencilAssignments' }
    ? StencilAssignmentPreview
    : T extends { kind: 'read' }
      ? ImportedSvg
      : T extends { kind: 'stencilModification' | 'stencilBatch' | 'stencilFeedback' }
        ? StencilModificationPreview
        : T extends { kind: 'simplifyDxf' }
          ? DxfSimplification
          : T extends { kind: 'stencilRelease' }
            ? StencilReleaseReport
            : T extends { kind: 'stencilCheck' }
              ? StencilReport
              : T extends { kind: 'preview' | 'stencil' | 'dcode' | 'stencilModification' }
                ? ReplacementPreview
                : T extends { kind: 'stencilOperand' }
                  ? StencilOperand
                  : GeometryDocument;
export type ReplacementResponse =
  | { readonly requestId: number; readonly kind: 'error'; readonly message: string }
  | {
      readonly requestId: number;
      readonly kind: 'preview';
      readonly result: StencilVisualPreview;
    }
  | {
      readonly requestId: number;
      readonly kind: 'result';
      readonly result:
        | DxfGerber
        | ImportedSvg
        | DxfSimplification
        | GeometryDocument
        | ReplacementPreview
        | StencilReport
        | StencilReleaseReport
        | StencilOperand
        | StencilAssignmentPreview;
    };
// Pure job dispatcher shared by the actual Worker and transport-independent regression tests.
export function executeReplacementJob<T extends ReplacementJob>(
  job: T,
  onPreview?: (preview: StencilVisualPreview) => void,
): ReplacementResult<T>;
export function executeReplacementJob(
  job: ReplacementJob,
  onPreview?: (preview: StencilVisualPreview) => void,
):
  | DxfGerber
  | DxfPattern
  | DxfSimplification
  | GeometryDocument
  | ReplacementPreview
  | StencilReport
  | StencilReleaseReport
  | StencilOperand
  | StencilAssignmentPreview {
  if (job.kind === 'dxfGerber')
    return dxfToGerber(
      job.pattern,
      job.units,
      job.layers,
      job.settings,
      job.separateFrames,
      job.lineWidthMm,
      job.closedAsLinework,
    );
  if (job.kind === 'stencilAssignments') {
    const assignmentRows = assignStencil(job.input, job.setup);
    return {
      assignmentRows,
      report: portableStencilReport(
        job.current,
        job.current,
        {
          inputGeometry: job.input,
          recipe: JSON.stringify({ stencilBatch: { version: 1, setup: job.setup, accepted: [] } }),
        },
        job.reportContext,
      ),
    };
  }
  if (job.kind === 'stencilBatch') {
    if (job.adjustId && !job.operations.some((op) => op.id === job.adjustId))
      throw new Error('Saved batch is no longer available.');
    const operation = makeStencilBatch(job.input, job.batch, job.adjustId ?? 'batch-preview');
    const operations = job.adjustId
      ? job.operations.map((op) => (op.id === job.adjustId ? operation : op))
      : [...job.operations, operation];
    const geometry = replayReplacements(job.baseline, operations),
      targetRows = batchRecipes(job.input, job.batch).flatMap((r) => stencilOperands(job.input, r));
    return {
      ...stencilChanges(job.current, geometry, operation),
      operation,
      targetRows,
      report: portableStencilReport(
        job.current,
        geometry,
        operation,
        job.reportContext ?? {
          source: 'Unspecified source',
          layerId: 'unavailable',
          layerName: 'Unspecified layer',
        },
      ),
    } as StencilModificationPreview;
  }
  if (job.kind === 'stencilFeedback') {
    validateStencilModification(job.recipe, job.preview.operation.inputGeometry);
    const previous = stencilRecipe(job.preview.operation);
    // Cached geometry is admissible only when every physical recipe field is identical.
    const physical = (r: StencilModification) => {
      const { profile: _profile, manufacturing: _notes, preset: _preset, ...geometry } = r;
      return JSON.stringify(geometry);
    };
    if (!previous || physical(previous) !== physical(job.recipe) || !job.preview.targetRows)
      throw new Error('Preview geometry does not match the requested analysis.');
    const operation = {
      ...job.preview.operation,
      recipe: JSON.stringify({ ...JSON.parse(job.preview.operation.recipe), stencil: job.recipe }),
    };
    const analysis = analyseModification(
      job.current,
      job.preview.geometry,
      job.recipe,
      job.preview.targetRows,
      2000000,
      job.baselineChecks,
    );
    return {
      ...job.preview,
      operation,
      analysis,
      report: portableStencilReport(
        job.current,
        job.preview.geometry,
        operation,
        job.reportContext,
        analysis,
        job.preview.targetRows,
      ),
    } as StencilModificationPreview;
  }
  if (job.kind === 'stencilOperand') {
    // Draw one operand without layer replay. A directional sample can supply the complete pair
    // so the first operand uses the same facing and sizing rules as the editor.
    if (job.recipe.targets.length !== (job.recipe.pairing ? 2 : 1))
      throw new Error('Choose one stencil drawing target or one complete pair.');
    const [operand] = stencilOperands(job.input, job.recipe);
    if (!operand) throw new Error('Stencil drawing target is unavailable.');
    return operand;
  }
  if (job.kind === 'stencilModification') {
    if (job.adjustId && !job.operations.some((op) => op.id === job.adjustId))
      throw new Error('Saved stencil operation is no longer available.');
    const operation = makeStencilOperation(
      job.input,
      job.recipe,
      'Stencil modification',
      job.adjustId ?? 'stencil-preview',
    );
    const operations = job.adjustId
      ? job.operations.map((op) => (op.id === job.adjustId ? operation : op))
      : [...job.operations, operation];
    const geometry = replayReplacements(job.baseline, operations),
      targetRows = stencilOperands(job.input, job.recipe);
    const kind = job.recipe.edit.kind;
    const panes = kind === 'grid' || kind === 'panes';
    const coverage =
      panes || kind === 'shape' ? { coverage: stencilCoverage(job.recipe, targetRows) } : {};
    // Publish canonical result geometry and a small coverage summary before difference masks and analysis.
    // Smaller progress messages avoid cloning the full operand set and history twice; Apply still waits for completion.
    const sample = job.includeDrawingSample ? targetRows[0] : undefined;
    if (job.progressive)
      onPreview?.({
        geometry,
        ...coverage,
        ...(sample ? { drawingSample: sample.output } : {}),
        ...(sample?.paneDimensions ? { drawingPaneDimensions: sample.paneDimensions } : {}),
        ...(sample?.gridDimensions ? { drawingGridDimensions: sample.gridDimensions } : {}),
      });
    const visual = {
      ...stencilChanges(job.current, geometry, operation),
      ...coverage,
      operation,
      targetRows,
    };
    const analysis = analyseModification(
      job.current,
      geometry,
      job.recipe,
      targetRows,
      2000000,
      job.baselineChecks,
    );
    return {
      ...visual,
      analysis,
      report: portableStencilReport(
        job.current,
        geometry,
        operation,
        job.reportContext ?? {
          source: 'Unspecified source',
          layerId: 'unavailable',
          layerName: 'Unspecified layer',
        },
        analysis,
        targetRows,
      ),
      ...(panes ? { segmentation: gridMeasures(operation.inserted) } : {}),
    } as StencilModificationPreview;
  }
  if (job.kind === 'simplifyDxf') {
    const pattern = job.pattern;
    const indices = job.indices && new Set(job.indices);
    const selected = pattern.entities.flatMap((entity, index) =>
      job.layers.includes(entity.layer) &&
      job.types.includes(entity.type) &&
      (!indices || indices.has(index))
        ? [{ entity, index }]
        : [],
    );
    const factor = dxfUnitFactor(pattern, job.units);
    const review: DxfReviewItem[] = [];
    const references: DxfReference[] = [];
    const admitted = selected.flatMap(({ entity, index }) => {
      if (!job.review) return [entity];
      const item: DxfReviewItem = { index, ...dxfReviewRole(entity, job.closedAsLinework) };
      if (item.role === 'reference') {
        try {
          references.push(dxfReference(entity, index, factor));
        } catch (error) {
          review.push({ ...item, reason: error instanceof Error ? error.message : String(error) });
          return [];
        }
      }
      review.push(item);
      return item.role === 'material' || item.role === 'linework' ? [entity] : [];
    });
    const hatches = resolveDxfHatches(admitted, factor);
    const primitives = admitted.filter(({ type }) => type !== 'HATCH');
    const raw =
      primitives.length || (!hatches.length && !job.review)
        ? dxfLinework({ ...pattern, entities: primitives }, job.units, job.layers, job.types)
        : { entities: [], bounds: null };
    const drawing = job.outside ? outsideDxfPolylines(raw) : raw;
    const result = job.unique ? uniqueDxfEdges(drawing) : { drawing, removed: 0 };
    const bounds = unionBounds([
      result.drawing.bounds,
      ...hatches.map(({ geometry }) => geometry.boundsMm),
    ]);
    const materialEntities = review.flatMap(({ index, role }) => {
      const entity = pattern.entities[index];
      return role === 'material' && entity ? [entity] : [];
    });
    let material: GeometryDocument | null = null;
    let materialIssue: string | null = null;
    if (job.materialMode && materialEntities.length) {
      const source = { ...pattern, entities: materialEntities };
      try {
        material = materialEntities.every(({ type }) => type === 'HATCH')
          ? combineArtwork(hatches.map(({ geometry }) => ({ geometry, polarity: 'dark' })))
          : job.materialMode === 'nested' && job.mergeTouchingOuter
            ? resolveMergedDxf(source, job.units, job.layers)
            : resolveDxf(source, job.units, job.layers, {
                mode: job.materialMode,
                types: [...new Set(materialEntities.map(({ type }) => type))],
              });
      } catch (error) {
        materialIssue = error instanceof Error ? error.message : String(error);
      }
    }
    return {
      drawing: result.drawing,
      hatches,
      bounds,
      previewBounds: unionBounds([
        bounds,
        material?.boundsMm ?? null,
        ...references.flatMap(({ anchor, end, contours }) => [
          ...(anchor ? [{ min: anchor, max: anchor }] : []),
          ...(end ? [{ min: end, max: end }] : []),
          ...(contours?.map(contourBounds) ?? []),
        ]),
      ]),
      review,
      references,
      material,
      materialIssue,
      text:
        hatches.length ||
        !result.drawing.entities.length ||
        review.some(({ role }) => role === 'unsupported')
          ? null
          : writeDxfLinework(result.drawing, job.units === 'in' ? 'in' : 'mm'),
      duplicates: result.removed,
    };
  }
  if (job.kind === 'dcode') {
    const preview = previewDcode(job.base, job.pattern, job.settings);
    if (!job.operationContext) return preview;
    const context = job.operationContext;
    const candidate = {
      id: context.adjustId ?? 'preview-dcode',
      name: 'D-code preview',
      enabled: true,
      inputGeometry: job.base,
      removalMask: job.base,
      inserted: preview.geometry,
      recipe: JSON.stringify({ libraryDcode: job.settings, libraryPattern: job.pattern }),
    };
    const operations = context.adjustId
      ? context.operations.map((op) => (op.id === context.adjustId ? candidate : op))
      : [...context.operations, candidate];
    const geometry = replayReplacements(context.baseline, operations);
    const difference = (a: GeometryDocument, b: GeometryDocument) =>
      combineArtwork([
        { geometry: a, polarity: 'dark' },
        { geometry: b, polarity: 'clear' },
      ]);
    const removed = difference(context.current, geometry),
      inserted = difference(geometry, context.current);
    return {
      ...preview,
      geometry,
      removed,
      inserted,
      unchanged: difference(context.current, removed),
    };
  }
  if (job.kind === 'stencilRelease') return analyseStencilRelease(job.geometry, job.settings);
  if (job.kind === 'stencilCheck') return checkStencil(job.geometry, job.profile);
  if (job.kind === 'stencil') return previewStencil(job.geometry, job.ids, job.edit);
  if (job.kind === 'array') {
    const copies = arrayGeometry(artworkSubset(job.geometry, job.ids), job.array, false);
    return copies.contours.length ? pasteArtwork(job.geometry, copies) : job.geometry;
  }
  if (job.kind === 'drawing') return replayDrawings(job.base, job.drawings);
  if (job.kind === 'move' || job.kind === 'copy')
    return (job.kind === 'move' ? moveArtwork : copyArtwork)(job.geometry, job.ids, job.offset);
  if (job.kind === 'mirror')
    return mirrorArtwork(job.geometry, job.ids, job.axis, job.keepOriginals);
  if (job.kind === 'transfer')
    return transformGeometry(mergeArtworkSubsets(job.targets), {
      angle: 0,
      translation: job.offset,
    });
  if (job.kind === 'paste')
    return pasteArtwork(
      job.target,
      transformGeometry(job.copied, { angle: 0, translation: job.offset }),
    );
  // Directional subtraction retains holes and exposes partial overlaps, not only whole-item changes.
  if (job.kind === 'difference')
    return combineArtwork([
      { geometry: job.a, polarity: 'dark' },
      { geometry: job.b, polarity: 'clear' },
    ]);
  if (job.kind === 'read') {
    if (job.format === 'gbr') {
      // Use the normal Gerber interpreter, not a second geometry implementation or DXF conversion.
      const result = interpretGerber(job.text, {
        ...(job.options ?? gerberOptions),
        skipUnknownCommands: false,
      });
      if (
        !result.geometry?.boundsMm ||
        result.diagnostics.some((item) => item.severity === 'error')
      )
        throw new Error(
          result.diagnostics
            .filter((diagnostic) => isDiagnosticVisible(diagnostic))
            .map((item) => item.message)
            .join('\n') || 'Gerber contains no supported material.',
        );
      return {
        entities: [],
        geometry: result.geometry,
        units: 'mm',
        layers: ['Artwork'],
        diagnostics: result.diagnostics,
      };
    }
    if (job.format === 'svg') throw new Error('SVG requires the WebAssembly Worker reader.');
    return readDxf(job.text);
  }
  if (job.kind === 'import') {
    // Physical vector artwork cannot be rescaled by changing a DXF header-unit override.
    if (job.pattern.geometry) {
      if (job.units !== 'mm' || job.layers.length !== 1 || job.layers[0] !== 'Artwork')
        throw new Error('Vector artwork uses declared physical units and its complete image.');
      return job.pattern.geometry;
    }
    return job.mergeTouchingOuter && (!job.dxfSettings || job.dxfSettings.mode === 'nested')
      ? resolveMergedDxf(job.pattern, job.units, job.layers, job.dxfSettings)
      : resolveDxf(job.pattern, job.units, job.layers, job.dxfSettings);
  }
  if (job.kind === 'preview') {
    const prepared = prepareReplacement(job.request),
      context = job.operationContext;
    if (!context) return prepared;
    const operation: ArtworkReplacement<GeometryDocument> = {
      id: context.adjustId ?? 'preview',
      name: 'Preview',
      enabled: true,
      inputGeometry: job.request.base,
      recipe: '',
      removalMask: prepared.removalMask,
      inserted: prepared.inserted,
    };
    // Adjusting an earlier operation must replay later operations too, exactly as the board commit will.
    const operations = context.adjustId
      ? context.operations.map((item) => (item.id === context.adjustId ? operation : item))
      : [...context.operations, operation];
    const geometry = replayReplacements(context.baseline, operations);
    // Overlay removals are relative to the current visible layer, not the older reference-input snapshot.
    const removed = combineArtwork([
      { geometry: context.current, polarity: 'dark' },
      { geometry, polarity: 'clear' },
    ]);
    const unchanged = combineArtwork([
      { geometry: context.current, polarity: 'dark' },
      { geometry: removed, polarity: 'clear' },
    ]);
    return { ...prepared, geometry, removed, unchanged };
  }
  if (job.kind === 'replay') return replayReplacements(job.base, job.operations);
  throw new Error('Unknown artwork job.');
}

export async function runReplacementJob(
  job: ReplacementJob,
  onPreview?: (result: StencilVisualPreview) => void,
): Promise<ReplacementResult<ReplacementJob>> {
  if (job.kind === 'read' && job.format === 'svg') {
    const { readSvgWithWasm } = await import('../artwork/svg-wasm');
    return readSvgWithWasm(job.text, !job.separateSvgLayers);
  }
  return executeReplacementJob(job, onPreview);
}

if (typeof self !== 'undefined')
  self.onmessage = async (event: MessageEvent<{ requestId: number; job: ReplacementJob }>) => {
    const { requestId, job } = event.data;
    try {
      self.postMessage({
        requestId,
        kind: 'result',
        result: await runReplacementJob(job, (result) => {
          self.postMessage({ requestId, kind: 'preview', result } satisfies ReplacementResponse);
        }),
      } satisfies ReplacementResponse);
    } catch (error) {
      self.postMessage({
        requestId,
        kind: 'error',
        message: error instanceof Error ? error.message : 'Pattern operation failed.',
      } satisfies ReplacementResponse);
    }
  };
