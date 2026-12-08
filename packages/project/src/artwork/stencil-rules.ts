import { type GeometryDocument, selectionItems } from '@gerber-studio/geometry';
import type { ArtworkReplacement } from '@gerber-studio/shared';
import { dcodeTargets } from '../library/dcodes.js';
import { combineArtwork } from './replacement.js';
import { isDirectionalShape, isRadiusInvertedHomePlateShape } from './stencil-directional.js';
import {
  type StencilManufacturingNotes,
  validateManufacturingNotes,
} from './stencil-manufacturing.js';
import {
  makeStencilOperation,
  type StencilModification,
  stencilOperands,
  validateStencilModification,
} from './stencil-modifications.js';
import { type StencilTemplate, validateStencilTemplate } from './stencil-templates.js';

// Assignments are explicit board-local facts. Imported attributes retain their evidence label;
// geometry matches supply candidates only and never invent a component or a facing direction.
export interface StencilAssignment {
  readonly id: string;
  readonly targets: readonly string[];
  readonly component: string;
  readonly family: string;
  readonly axisDegrees: number;
  readonly worldDegrees: number;
  readonly reviewed: true;
  readonly evidence: string;
}
export interface StencilRule {
  readonly id: string;
  readonly revision: number;
  readonly kind: 'occurrence' | 'component' | 'package' | 'definition' | 'geometry';
  readonly value: string;
  readonly candidates?: readonly string[];
  readonly evidence?: string;
  readonly template: StencilTemplate;
  readonly name: string;
}
export interface StencilSetup {
  readonly version: 1;
  readonly mode: 'flashes' | 'resolved';
  readonly assignments: readonly StencilAssignment[];
  readonly rules: readonly StencilRule[];
}
export interface AssignmentRow {
  readonly target: string;
  readonly component: string;
  readonly family: string;
  readonly status: 'ready' | 'conflict' | 'unassigned' | 'ineligible';
  readonly rule: string | null;
  readonly overrides: readonly string[];
  readonly note: string;
  readonly recipe?: StencilModification;
}
export interface StencilBatch {
  readonly version: 1;
  readonly setup: StencilSetup;
  readonly accepted: readonly string[];
  readonly manufacturing?: StencilManufacturingNotes;
}
const bounded = (s: unknown) => typeof s === 'string' && s.length <= 500;
export function stencilUniverse(
  input: GeometryDocument,
  mode: StencilSetup['mode'],
): readonly string[] {
  return mode === 'flashes'
    ? dcodeTargets(input).flatMap((d) => d.indices.map(String))
    : selectionItems(input).map((i) => i.id);
}
export function validateStencilSetup(
  value: unknown,
  input: GeometryDocument,
): asserts value is StencilSetup {
  const s = value as StencilSetup;
  if (
    s?.version !== 1 ||
    !['flashes', 'resolved'].includes(s.mode) ||
    !Array.isArray(s.assignments) ||
    !Array.isArray(s.rules) ||
    s.assignments.length > 500 ||
    s.rules.length > 64
  )
    throw new Error('Invalid or oversized stencil rule setup.');
  const universe = stencilUniverse(input, s.mode),
    known = (ids: readonly string[]) =>
      Array.isArray(ids) &&
      ids.length > 0 &&
      ids.length <= 500 &&
      new Set(ids).size === ids.length &&
      ids.every((id) => universe.includes(id));
  if (universe.length > 500)
    throw new Error('Batch rules support at most 500 source flashes/resolved openings.');
  if (
    new Set(s.assignments.map((a) => a.id)).size !== s.assignments.length ||
    new Set(s.rules.map((r) => r.id)).size !== s.rules.length
  )
    throw new Error('Duplicate rule/assignment IDs.');
  for (const a of s.assignments)
    if (
      !bounded(a.id) ||
      !a.id ||
      !known(a.targets) ||
      ![a.component, a.family, a.evidence].every(bounded) ||
      a.reviewed !== true ||
      ![a.axisDegrees, a.worldDegrees].every(Number.isFinite)
    )
      throw new Error('Invalid or unreviewed component assignment.');
  for (const r of s.rules) {
    if (
      !bounded(r.id) ||
      !r.id ||
      !bounded(r.name) ||
      !bounded(r.value) ||
      !['occurrence', 'component', 'package', 'definition', 'geometry'].includes(r.kind) ||
      !Number.isSafeInteger(r.revision) ||
      r.revision < 1
    )
      throw new Error('Invalid stencil rule.');
    validateStencilTemplate(r.template);
    if (
      r.kind === 'geometry' &&
      (!r.candidates || !known(r.candidates) || !bounded(r.evidence) || !r.evidence)
    )
      throw new Error('Geometry rules require reviewed complete-match evidence.');
  }
}
export function attributeAssignments(input: GeometryDocument): readonly StencilAssignment[] {
  const groups = new Map<string, string[]>();
  for (const id of stencilUniverse(input, 'flashes')) {
    const attrs = input.sourceOperations?.[Number(id)]?.metadata.objectAttributes;
    const c = (attrs?.['.C'] ?? attrs?.C)?.[0];
    if (c) {
      const ids = groups.get(c) ?? [];
      ids.push(id);
      groups.set(c, ids);
    }
  }
  // Import is a review candidate: the UI must explicitly confirm orientation before accepting these records.
  return [...groups].map(([component, targets]) => ({
    id: crypto.randomUUID(),
    targets,
    component,
    family: '',
    axisDegrees: 0,
    worldDegrees: 0,
    reviewed: true,
    evidence: 'Supplied Gerber .C component attribute; manually reviewed orientation',
  }));
}
export function assignStencil(
  input: GeometryDocument,
  setup: StencilSetup,
): readonly AssignmentRow[] {
  validateStencilSetup(setup, input);
  const definitions = dcodeTargets(input),
    priorities = { occurrence: 4, component: 3, package: 2, definition: 1, geometry: 1 };
  return stencilUniverse(input, setup.mode).map((target) => {
    const assigned = setup.assignments.filter((a) => a.targets.includes(target)),
      a = assigned[0];
    const common = {
      target,
      component: a?.component ?? '',
      family: a?.family ?? '',
      overrides: [] as string[],
    };
    if (assigned.length > 1)
      return {
        ...common,
        status: 'conflict' as const,
        rule: null,
        note: 'Overlapping component assignments require review.',
      };
    const candidates = setup.rules.filter((r) =>
      r.kind === 'occurrence'
        ? r.value === target
        : r.kind === 'component'
          ? !!a?.component && r.value === a.component
          : r.kind === 'package'
            ? !!a?.family && r.value === a.family
            : r.kind === 'definition'
              ? definitions.some((d) => d.key === r.value && d.indices.includes(Number(target)))
              : r.candidates?.includes(target),
    );
    const priority = Math.max(0, ...candidates.map((r) => priorities[r.kind])),
      winners = candidates.filter((r) => priorities[r.kind] === priority),
      winner = winners[0];
    if (winners.length > 1)
      return {
        ...common,
        status: 'conflict' as const,
        rule: null,
        note: `Equal-priority rules: ${winners.map((r) => r.name).join(', ')}`,
      };
    if (!winner)
      return {
        ...common,
        status: 'unassigned' as const,
        rule: null,
        note: a ? 'No matching rule.' : 'No matching rule; component/package metadata unavailable.',
      };
    const recipe: StencilModification = {
      version: 1,
      mode: setup.mode,
      targets: [target],
      edit: winner.template.edit,
      // Resolved targets have no inherited aperture transform: the reviewed world body axis
      // supplies local X. Source flashes retain their recorded local placement instead.
      frame:
        setup.mode === 'resolved' && a && winner.template.frame.axes === 'local'
          ? { ...winner.template.frame, angleDegrees: a.axisDegrees }
          : winner.template.frame,
      profile: winner.template.profile,
      flashesOnly: true,
      ...(a ? { directions: [{ target, worldDegrees: a.worldDegrees }] } : {}),
    };
    const overrides = candidates.filter((r) => r !== winner).map((r) => r.name);
    try {
      if (recipe.edit.kind === 'shape') {
        // Batch rules operate on one opening at a time and have no reviewed partner.
        if (isRadiusInvertedHomePlateShape(recipe.edit.shape))
          throw new Error('Apply Radius Inverted Home Plate to pad pairs through Replace Shape.');
        if (isDirectionalShape(recipe.edit.shape) && !a)
          throw new Error(
            'Directional rules require an explicit reviewed world direction assignment.',
          );
      }
      validateStencilModification(recipe, input);
      stencilOperands(input, recipe);
      return {
        ...common,
        overrides,
        status: 'ready' as const,
        rule: winner.id,
        note: winner.name,
        recipe,
      };
    } catch (error) {
      return {
        ...common,
        overrides,
        status: 'ineligible' as const,
        rule: winner.id,
        note: String(error),
      };
    }
  });
}
export function validateStencilBatch(
  value: unknown,
  input: GeometryDocument,
): asserts value is StencilBatch {
  const b = value as StencilBatch;
  if (b?.version !== 1) throw new Error('Unsupported stencil batch.');
  if (b.manufacturing) validateManufacturingNotes(b.manufacturing);
  validateStencilSetup(b.setup, input);
  if (
    !Array.isArray(b.accepted) ||
    !b.accepted.length ||
    b.accepted.length > 500 ||
    new Set(b.accepted).size !== b.accepted.length
  )
    throw new Error('Review a non-empty unique accepted set.');
  const rows = assignStencil(input, b.setup);
  if (b.accepted.some((id) => !rows.some((r) => r.target === id && r.status === 'ready')))
    throw new Error(
      'Accepted stencil targets include a conflict, missing assignment or ineligible opening.',
    );
  const cells = rows
    .filter((r) => b.accepted.includes(r.target))
    .reduce(
      (n, r) =>
        n + (r.recipe?.edit.kind === 'grid' ? r.recipe.edit.rows * r.recipe.edit.columns : 1),
      0,
    );
  if (cells > 2000) throw new Error('Batch exceeds 2000 generated cells.');
}
export function batchRecipes(
  input: GeometryDocument,
  batch: StencilBatch,
): readonly StencilModification[] {
  validateStencilBatch(batch, input);
  return assignStencil(input, batch.setup)
    .filter((r) => batch.accepted.includes(r.target))
    .flatMap((r) => (r.recipe ? [r.recipe] : []));
}
export function makeStencilBatch(
  input: GeometryDocument,
  batch: StencilBatch,
  id: string,
): ArtworkReplacement<GeometryDocument> {
  const ops = batchRecipes(input, batch).map((r) =>
    makeStencilOperation(input, r, 'Batch target', r.targets[0] ?? ''),
  );
  const first = ops[0];
  if (!first) throw new Error('Empty stencil batch.');
  // All operands derive from the same immutable input; a single physical mask union is atomic for resolved mode.
  return {
    ...first,
    id,
    name: 'Stencil rule batch',
    removalMask: combineArtwork(ops.map((op) => ({ geometry: op.removalMask, polarity: 'dark' }))),
    inserted: combineArtwork(ops.map((op) => ({ geometry: op.inserted, polarity: 'dark' }))),
    recipe: JSON.stringify({
      ...JSON.parse(first.recipe),
      stencil: undefined,
      stencilBatch: batch,
    }),
  };
}
