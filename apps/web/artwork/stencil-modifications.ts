import {
  type Contour,
  type GeometryDocument,
  resolveExposures,
  selectionItems,
} from '@gerber-studio/geometry';
import type { ArtworkReplacement, BoardLayer } from '@gerber-studio/shared';
import { gerberOptions } from '../import/config';
import { dcodeTargets } from '../library/dcodes';
import { artworkSubset } from './geometry';
import { carryGerberAnchors, inheritCustomGerberAnchor } from './gerber-anchors';
import { combineArtwork, defaultAlignment, type ReplacementPreview } from './replacement';
import { type PaneDimensions, windowOpening } from './stencil';
import {
  type StencilAnalysis,
  type StencilProfileSnapshot,
  validateProfileSnapshot,
} from './stencil-analysis';
import {
  isDirectionalShape,
  isRadiusInvertedHomePlateShape,
  radiusInvertedPadFrame,
} from './stencil-directional';
import { fitAdvancedGrid, type GridFitDimensions, type gridMeasures } from './stencil-grid';
import {
  type StencilManufacturingNotes,
  validateManufacturingNotes,
} from './stencil-manufacturing';
import { type StencilPairing, stencilPairFrames } from './stencil-pairs';
import {
  type ApertureEdit,
  type ApertureFrame,
  apertureFrame,
  editAperture,
  fitReplacementShape,
  inverseFrame,
  mapAperture,
  type ShapeFitDimensions,
  validateApertureEdit,
} from './stencil-shapes';

// Targets are immutable source-operation indices or complete resolved-item IDs against inputGeometry.
// They deliberately never infer flash ownership from a connected material boundary.
export interface StencilModification {
  readonly version: 1;
  readonly mode: 'flashes' | 'resolved';
  readonly targets: readonly string[];
  readonly edit: ApertureEdit;
  readonly frame?: ApertureFrame;
  // Overrides specify the physical world direction of the shaped +X end, independent of source mirroring.
  readonly directions?: readonly { readonly target: string; readonly worldDegrees: number }[];
  // Automatic pair frames size and face each pad independently, including rotated matches.
  readonly pairing?: StencilPairing;
  readonly flashesOnly: boolean;
  readonly profile?: StencilProfileSnapshot;
  readonly manufacturing?: StencilManufacturingNotes;
  readonly preset?: {
    readonly entryId: string;
    readonly revisionId: string;
    readonly name: string;
  };
  readonly copper?: readonly {
    readonly target: string;
    readonly layerId: string;
    readonly layerName: string;
    readonly itemId: string;
    readonly alignmentReviewed: true;
    readonly geometry: GeometryDocument;
  }[];
}
interface StencilCoverage {
  readonly originalPercent: number;
  readonly copperPercent: number | null;
  readonly shapeDimensions?: ShapeFitDimensions;
}

// Display-only progress intentionally excludes masks, analysis and any applyable operation.
export interface StencilVisualPreview {
  readonly geometry: GeometryDocument;
  readonly coverage?: StencilCoverage;
  // The drawing editor can display one modified operand before full-layer checks finish.
  readonly drawingSample?: GeometryDocument;
  readonly drawingPaneDimensions?: PaneDimensions;
  readonly drawingGridDimensions?: GridFitDimensions;
}
export interface StencilModificationPreview extends ReplacementPreview {
  readonly operation: ArtworkReplacement<GeometryDocument>;
  readonly coverage?: StencilCoverage;
  readonly targetRows?: ReturnType<typeof stencilOperands>;
  readonly segmentation?: ReturnType<typeof gridMeasures>;
  readonly analysis?: StencilAnalysis;
  readonly report?: import('./stencil-report').PortableStencilReport;
}

// Sum each target's generated material area, counting source flashes separately when they overlap.
export function stencilCoverage(
  recipe: StencilModification,
  rows: ReturnType<typeof stencilOperands>,
): StencilCoverage {
  const copper = new Map(recipe.copper?.map((pair) => [pair.target, pair.geometry.areaMm2]));
  let inserted = 0;
  let original = 0;
  let paired = 0;
  for (const row of rows) {
    inserted += row.output.areaMm2;
    original += row.input.areaMm2;
    paired += copper.get(row.id) ?? 0;
  }
  return {
    originalPercent: (100 * inserted) / original,
    copperPercent: rows.every((row) => copper.has(row.id)) ? (100 * inserted) / paired : null,
    ...(rows[0]?.shapeDimensions ? { shapeDimensions: rows[0].shapeDimensions } : {}),
  };
}
export function stencilRecipe(
  operation: ArtworkReplacement<GeometryDocument>,
): StencilModification | null {
  return (JSON.parse(operation.recipe) as { stencil?: StencilModification }).stencil ?? null;
}
// Source overrides can compose only while every preceding operation retains operand replay semantics.
export function flashEligibility(layer: BoardLayer<GeometryDocument>): string | null {
  const base = layer.artworkReplacementBase ?? layer.geometry;
  if (!base?.sourceOperations?.length || base.negativeImage)
    return 'Source flashes require intact positive-image Gerber provenance.';
  if (layer.drawings?.length || (layer.artworkEdited && !layer.artworkReplacements?.length))
    return 'Material edits have baked source provenance; use resolved openings or reimport.';
  if (
    layer.artworkReplacements?.some((op) => {
      const r = JSON.parse(op.recipe);
      return (
        !r.libraryDcode && r.stencil?.mode !== 'flashes' && r.stencilBatch?.setup.mode !== 'flashes'
      );
    })
  )
    return 'A resolved material operation ends source replay; adjust an earlier operation instead.';
  return null;
}
export function validateStencilModification(
  value: unknown,
  base: GeometryDocument,
): asserts value is StencilModification {
  const r = value as StencilModification;
  if (
    r?.version !== 1 ||
    !['flashes', 'resolved'].includes(r.mode) ||
    typeof r.flashesOnly !== 'boolean' ||
    !Array.isArray(r.targets) ||
    !r.targets.length ||
    r.targets.length > 1000 ||
    new Set(r.targets).size !== r.targets.length ||
    r.targets.some((t) => typeof t !== 'string')
  )
    throw new Error('Invalid stencil target recipe.');
  if (r.pairing) {
    const frames = stencilPairFrames(base, r.mode, r.pairing);
    if (
      frames.size !== r.targets.length ||
      r.targets.some((id) => !frames.has(id)) ||
      r.edit?.kind !== 'shape' ||
      !isDirectionalShape(r.edit.shape) ||
      r.directions?.length
    )
      throw new Error('Pairing must cover every directional target without manual overrides.');
  }
  const edit = r.edit;
  if (
    !edit ||
    !['offset', 'dimensions', 'area', 'panes', 'target', 'shape', 'grid'].includes(edit.kind)
  )
    throw new Error('Unsupported stencil modification.');
  validateApertureEdit(edit);
  if (edit.kind === 'shape' && isRadiusInvertedHomePlateShape(edit.shape) && !r.pairing)
    throw new Error('Radius Inverted Home Plate requires a complete rectangular pad pairing.');
  if (r.profile) validateProfileSnapshot(r.profile);
  if (r.manufacturing) validateManufacturingNotes(r.manufacturing);
  if (
    r.preset &&
    ![r.preset.entryId, r.preset.revisionId, r.preset.name].every(
      (v) => typeof v === 'string' && v.length > 0 && v.length <= 160,
    )
  )
    throw new Error('Invalid saved template revision.');
  if (
    (edit.kind === 'grid' || edit.kind === 'panes') &&
    edit.rows * edit.columns * r.targets.length > 2000
  )
    throw new Error('At most 2000 grid cells per operation.');
  if (
    r.copper &&
    (!Array.isArray(r.copper) ||
      r.copper.length > 1000 ||
      new Set(r.copper.map((p) => p.target)).size !== r.copper.length ||
      r.copper.some(
        (p) =>
          !r.targets.includes(p.target) ||
          p.alignmentReviewed !== true ||
          ![p.layerId, p.layerName, p.itemId].every(
            (v) => typeof v === 'string' && v.length > 0 && v.length <= 500,
          ) ||
          !p.geometry?.boundsMm ||
          !(p.geometry.areaMm2 > 0),
      ))
  )
    throw new Error('Invalid or unreviewed copper pairing.');
  if (
    edit.kind === 'grid' &&
    edit.coverageReference === 'copper' &&
    edit.coveragePercent !== null &&
    r.targets.some((id) => !r.copper?.some((p) => p.target === id))
  )
    throw new Error('Pair each target with an explicitly reviewed copper opening.');
  if (
    r.frame &&
    (!['local', 'world'].includes(r.frame.axes) || !Number.isFinite(r.frame.angleDegrees))
  )
    throw new Error('Invalid aperture axes.');
  const allowed =
    r.mode === 'resolved'
      ? selectionItems(base).map((i) => i.id)
      : dcodeTargets(base).flatMap((t) => t.indices.map(String));
  if (r.targets.some((t) => !allowed.includes(t)) || (r.mode === 'flashes' && base.negativeImage))
    throw new Error('Stencil target references are unavailable.');
  if (
    r.directions &&
    (!Array.isArray(r.directions) ||
      r.directions.length > 1000 ||
      new Set(r.directions.map((d) => d.target)).size !== r.directions.length ||
      r.directions.some((d) => !r.targets.includes(d.target) || !Number.isFinite(d.worldDegrees)))
  )
    throw new Error('Invalid per-target aperture direction.');
}
// Pair direction is explicit: the reviewed world axis must pass through both target datums. Symmetry,
// coincident origins and guessed component identity cannot provide an orientation contract.
export function pairDirections(
  base: GeometryDocument,
  recipe: StencilModification,
  axisDegrees: number,
  outward: boolean,
): NonNullable<StencilModification['directions']> {
  if (recipe.targets.length !== 2 || !Number.isFinite(axisDegrees))
    throw new Error('Choose exactly two targets and a finite reviewed pair axis.');
  const centres = recipe.targets.map((id) => {
    if (recipe.mode === 'flashes') {
      const origin = base.sourceOperations?.[Number(id)]?.metadata.flash?.origin;
      if (!origin) throw new Error('Missing pair flash origins.');
      return origin;
    }
    const item = selectionItems(base).find((item) => item.id === id);
    if (!item) throw new Error('Missing pair opening.');
    return {
      x: (item.bounds.min.x + item.bounds.max.x) / 2,
      y: (item.bounds.min.y + item.bounds.max.y) / 2,
    };
  });
  const a = centres[0],
    b = centres[1];
  if (!a || !b) throw new Error('Missing pair datums.');
  const angle = (axisDegrees * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle),
    dx = b.x - a.x,
    dy = b.y - a.y;
  const projection = dx * c + dy * s;
  if (Math.hypot(dx, dy) < 1e-6 || Math.abs(dx * s - dy * c) > 1e-5)
    throw new Error(
      'Reviewed axis must align with distinct pair datums; enter the actual pair angle.',
    );
  const first = axisDegrees + (projection < 0 ? 180 : 0) + (outward ? 180 : 0);
  return [
    { target: recipe.targets[0] as string, worldDegrees: first },
    { target: recipe.targets[1] as string, worldDegrees: first + 180 },
  ];
}
// Individual source operands resolve as positive material for sizing, regardless of their layer polarity.
// Local sizing removes the inherited similarity first, then reapplies it exactly once. Physical world
// offsets bypass that frame so their requested mm distance never scales with an inherited LS value.
// Canonical inputs are immutable. Keep a small recipe cache per input so operation construction,
// source replay and report rows share the same exact target geometry without retaining old layers.
type StencilOperands = readonly {
  readonly id: string;
  readonly input: GeometryDocument;
  readonly output: GeometryDocument;
  // Solved in the working frame for this operand. Other targets may need different values.
  readonly paneDimensions?: PaneDimensions;
  readonly gridDimensions?: GridFitDimensions;
  readonly shapeDimensions?: ShapeFitDimensions;
}[];
const operandCache = new WeakMap<GeometryDocument, Map<string, StencilOperands>>();
export function stencilOperands(
  base: GeometryDocument,
  recipe: StencilModification,
): StencilOperands {
  const key = JSON.stringify(recipe);
  const cache = operandCache.get(base);
  const previous = cache?.get(key);
  if (previous) {
    // JSON keys alone cannot validate input: NaN/Infinity serialise as null, which is valid for
    // optional coverage. Repeat admission checks on a hit without recomputing target geometry.
    validateStencilModification(recipe, base);
    return previous;
  }
  const result = Object.freeze(calculateStencilOperands(base, recipe));
  const entries = cache ?? new Map<string, StencilOperands>();
  // Bound slider history as well as layer lifetime; failed computations never enter the cache.
  if (entries.size >= 4) entries.delete(entries.keys().next().value as string);
  entries.set(key, result);
  operandCache.set(base, entries);
  return result;
}
// The editor and replay share the same input frame so percentages use the same reference spans.
export function stencilTargetFrame(
  base: GeometryDocument,
  recipe: Pick<StencilModification, 'mode' | 'frame'>,
  kind: ApertureEdit['kind'],
  id: string,
  pairFrame: { readonly axisDegrees: number; readonly rotationDegrees: number } | undefined,
  radiusInvertedPair = false,
) {
  const source = base.sourceOperations?.[Number(id)];
  const input =
    recipe.mode === 'resolved'
      ? artworkSubset(base, [id])
      : source?.metadata.flash
        ? resolveExposures([{ ...source, polarity: 'dark' }])
        : (() => {
            throw new Error('Missing flash placement provenance.');
          })();
  const flash = recipe.mode === 'flashes' ? source?.metadata.flash : undefined;
  const local = !pairFrame && recipe.frame?.axes === 'local' && kind !== 'offset';
  const centre = input.boundsMm
    ? {
        x: (input.boundsMm.min.x + input.boundsMm.max.x) / 2,
        y: (input.boundsMm.min.y + input.boundsMm.max.y) / 2,
      }
    : { x: 0, y: 0 };
  // Pair X follows the pad-centre axis before measuring proportions. Sizing in world bounds
  // then rotating would swap/distort non-square pads in vertical and oblique matches.
  // Radius Inverted Home Plate snaps the requested facing to a straight pad edge.
  const inherited = pairFrame
    ? apertureFrame(
        centre,
        radiusInvertedPair
          ? radiusInvertedPadFrame(input, pairFrame.axisDegrees + pairFrame.rotationDegrees).angle
          : pairFrame.axisDegrees,
      )
    : local
      ? apertureFrame(
          flash?.origin ?? centre,
          flash?.rotation ?? 0,
          flash?.scale ?? 1,
          flash?.mirror ?? 'N',
        )
      : apertureFrame(flash?.origin ?? { x: 0, y: 0 }, 0);
  const axes = apertureFrame({ x: 0, y: 0 }, local ? (recipe.frame?.angleDegrees ?? 0) : 0);
  const placement = {
    a: inherited.a * axes.a + inherited.c * axes.b,
    b: inherited.b * axes.a + inherited.d * axes.b,
    c: inherited.a * axes.c + inherited.c * axes.d,
    d: inherited.b * axes.c + inherited.d * axes.d,
    x: inherited.x,
    y: inherited.y,
  };
  const normalized = mapAperture(input, inverseFrame(inherited));
  return { input, placement, working: mapAperture(normalized, inverseFrame(axes)) };
}

function calculateStencilOperands(
  base: GeometryDocument,
  recipe: StencilModification,
): StencilOperands {
  validateStencilModification(recipe, base);
  const pairFrames = recipe.pairing ? stencilPairFrames(base, recipe.mode, recipe.pairing) : null;
  return recipe.targets.map((id) => {
    const pairFrame = pairFrames?.get(id);
    const { input, placement, working } = stencilTargetFrame(
      base,
      recipe,
      recipe.edit.kind,
      id,
      pairFrame,
      recipe.edit.kind === 'shape' && isRadiusInvertedHomePlateShape(recipe.edit.shape),
    );
    let edit =
      pairFrame && recipe.edit.kind === 'shape'
        ? {
            ...recipe.edit,
            rotationDegrees: pairFrame.rotationDegrees,
            flipX: false,
            directionConfirmed: true,
          }
        : recipe.edit;
    const direction = recipe.directions?.find((d) => d.target === id);
    if (direction && edit.kind === 'shape') {
      const inverse = inverseFrame(placement),
        radians = (direction.worldDegrees * Math.PI) / 180;
      const x = inverse.a * Math.cos(radians) + inverse.c * Math.sin(radians),
        y = inverse.b * Math.cos(radians) + inverse.d * Math.sin(radians);
      edit = {
        ...edit,
        rotationDegrees: (Math.atan2(y, x) * 180) / Math.PI - (edit.flipX ? 180 : 0),
      };
    }
    const panes =
      edit.kind === 'panes' && edit.coverageLock ? windowOpening(working, edit) : undefined;
    const copperArea = recipe.copper?.find((p) => p.target === id)?.geometry.areaMm2;
    const referenceArea =
      copperArea === undefined
        ? undefined
        : copperArea / Math.abs(placement.a * placement.d - placement.b * placement.c);
    const grid = edit.kind === 'grid' ? fitAdvancedGrid(working, edit, referenceArea) : undefined;
    const shape =
      edit.kind === 'shape' && edit.shapeCoverage ? fitReplacementShape(working, edit) : undefined;
    const output = mapAperture(
      panes?.geometry ??
        grid?.geometry ??
        shape?.geometry ??
        editAperture(working, edit, referenceArea),
      placement,
    );
    if (!output.contours.length)
      throw new Error('Modification removes an entire target; use Delete explicitly.');
    return Object.freeze({
      id,
      input,
      output: inheritCustomGerberAnchor(input, output),
      ...(panes ? { paneDimensions: Object.freeze(panes.dimensions) } : {}),
      ...(grid ? { gridDimensions: Object.freeze(grid.dimensions) } : {}),
      ...(shape ? { shapeDimensions: Object.freeze(shape.dimensions) } : {}),
    });
  });
}
// Resolve the complete ordered source sequence once. Generated boundaries are already in world mm;
// retaining original metadata permits later overrides without applying LM/LR/LS a second time.
export function replayStencil(
  base: GeometryDocument,
  input: GeometryDocument,
  recipe: StencilModification,
): GeometryDocument {
  if (recipe.mode !== 'flashes' || !base.sourceOperations?.length || base.negativeImage)
    throw new Error('A preceding material edit prevents positive source flash replay.');
  const outputs = new Map(stencilOperands(input, recipe).map((o) => [Number(o.id), o.output]));
  for (const target of dcodeTargets(base))
    if (target.indices.some((i) => outputs.has(i)) && target.unsupported && !recipe.flashesOnly)
      throw new Error('This definition also has draw/block uses; explicitly choose flashes only.');
  const exposures = base.sourceOperations.map((operation, index) => {
    const output = outputs.get(index);
    if (!output) return operation;
    if (!operation.metadata.flash) throw new Error('Missing flash placement provenance.');
    return {
      ...operation,
      shape: {
        kind: 'compound' as const,
        contours: output.contours,
        approximated: output.approximated,
      },
    };
  });
  const resolved = resolveExposures(exposures, gerberOptions.maxExpandedExposures, undefined, {
    maxVertices: gerberOptions.maxGeometryVertices,
  });
  return carryGerberAnchors(
    {
      ...resolved,
      shapes: [],
      sourceOperations: exposures,
      approximated:
        resolved.approximated ||
        base.approximated ||
        [...outputs.values()].some((o) => o.approximated),
      toleranceMm:
        Math.max(base.toleranceMm, ...[...outputs.values()].map((o) => o.toleranceMm)) +
        (resolved.approximated ? resolved.toleranceMm : 0),
    },
    [base],
  );
}
export function makeStencilOperation(
  input: GeometryDocument,
  recipe: StencilModification,
  name: string,
  id: string,
): ArtworkReplacement<GeometryDocument> {
  const operands = stencilOperands(input, recipe);
  const union = (key: 'input' | 'output') =>
    combineArtwork(operands.map((o) => ({ geometry: o[key], polarity: 'dark' as const })));
  return {
    id,
    name,
    enabled: true,
    inputGeometry: input,
    removalMask: union('input'),
    inserted: union('output'),
    recipe: JSON.stringify({
      text: '',
      filename: name,
      units: 'mm',
      layers: [],
      referenceIds: [],
      instances: [],
      alignment: defaultAlignment,
      boundary: null,
      minimumWebMm: 0,
      stencil: recipe,
    }),
  };
}
// Overlay changes are measured against the visible layer, including adjustments to earlier operations.
export function stencilChanges(
  current: GeometryDocument,
  geometry: GeometryDocument,
  operation: ArtworkReplacement<GeometryDocument>,
): ReplacementPreview {
  const difference = (a: GeometryDocument, b: GeometryDocument) =>
    combineArtwork([
      { geometry: a, polarity: 'dark' },
      { geometry: b, polarity: 'clear' },
    ]);
  const removed = difference(current, geometry);
  const warnings = [];
  if (
    operation.removalMask.holes !== operation.inserted.holes ||
    operation.removalMask.components !== operation.inserted.components
  )
    warnings.push('Target topology changes; review the opening and hole counts.');
  if (geometry.components !== current.components || geometry.holes !== current.holes)
    warnings.push(
      'Layer topology changes, including possible merging with retained openings; review the complete result.',
    );
  const approximateTargets = [operation.removalMask, operation.inserted].filter((operand) =>
    operand.contours.some((contour) => contour.approximated),
  );
  // Retained boundaries can be clipped by this edit even when both target operands are exact.
  // Compare physical boundary data because replay creates fresh contour objects.
  const boundaryKey = (c: Contour) =>
    JSON.stringify(
      c.kind === 'circle' ? [c.depth, c.centre.x, c.centre.y, c.radius] : [c.depth, c.vertices],
    );
  let beforeBoundaries: Set<string> | undefined;
  const changedApproximateBoundary = geometry.contours.some((contour) => {
    if (!contour.approximated) return false;
    beforeBoundaries ??= new Set(
      current.contours.filter((candidate) => candidate.approximated).map(boundaryKey),
    );
    return !beforeBoundaries.has(boundaryKey(contour));
  });
  if (approximateTargets.length || changedApproximateBoundary) {
    const tolerance = Math.max(
      ...approximateTargets.map((operand) => operand.toleranceMm),
      changedApproximateBoundary ? geometry.toleranceMm : 0,
    );
    warnings.push(
      `Approximate boundaries affected by this edit; recorded tolerance ${tolerance} mm.`,
    );
  }
  return {
    geometry,
    removed,
    inserted: operation.inserted,
    unchanged: difference(current, removed),
    removalMask: operation.removalMask,
    sets: 1,
    minimumGapMm: null,
    warnings,
  };
}
