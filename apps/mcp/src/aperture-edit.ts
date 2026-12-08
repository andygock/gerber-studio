import { randomUUID } from 'node:crypto';
import { type GeometryDocument, selectionItems } from '@gerber-studio/geometry';
import { replacementLayer, replayReplacements } from '@gerber-studio/project/artwork/operations';
import {
  defaultAlignment,
  geometryCentre,
  prepareReplacement,
  referenceInstance,
} from '@gerber-studio/project/artwork/replacement';
import {
  makeStencilOperation,
  type StencilModification,
  stencilChanges,
  stencilOperands,
  validateStencilModification,
} from '@gerber-studio/project/artwork/stencil-modifications';
import type { LibraryRevision } from '@gerber-studio/project/library/model';
import type { ArtworkReplacement } from '@gerber-studio/shared';
import { apertureGeometry } from './apertures.js';
import { libraryRevisionSummary, presetIneligibility, readLibraryRevision } from './library.js';
import { type Layer, measurements } from './measurements.js';
import type { ApertureEdit } from './schema.js';

type Skipped = { apertureId: string; reason: string };
type Operation = ArtworkReplacement<GeometryDocument>;

function replay(layer: Layer, current: GeometryDocument, operation: Operation) {
  const operations = [...(layer.artworkReplacements ?? []), operation];
  const geometry = replayReplacements(layer.artworkReplacementBase ?? current, operations);
  return { layer: replacementLayer(layer, operations, geometry), geometry };
}

function previewSingleReduction(
  layer: Layer,
  current: GeometryDocument,
  edit: Extract<ApertureEdit, { kind: 'reduce_aperture_area' }>,
) {
  const recipe: StencilModification = {
    version: 1,
    mode: 'resolved',
    targets: [edit.apertureId],
    flashesOnly: false,
    edit: { kind: 'area', reductionPercent: edit.areaReductionPercent },
  };
  const operation = makeStencilOperation(current, recipe, 'Reduce aperture area', randomUUID());
  const { layer: updated, geometry } = replay(layer, current, operation);
  const { warnings } = stencilChanges(current, geometry, operation);
  return {
    layer: updated,
    summary: {
      affected: {
        layerId: layer.id,
        apertureId: edit.apertureId,
        apertureBefore: measurements(operation.removalMask),
        apertureAfter: measurements(operation.inserted),
      },
      before: measurements(current),
      after: measurements(geometry),
      warnings,
    },
  };
}

function makeLibraryPattern(
  current: GeometryDocument,
  revision: LibraryRevision,
  targets: readonly string[],
  rotationDegrees: number,
) {
  const items = new Map(selectionItems(current).map((item) => [item.id, item]));
  const reference = items.get(targets[0] ?? '');
  if (!reference) throw new Error('Reference aperture is unavailable.');
  const targetA = geometryCentre(reference.geometry);
  const alignment = {
    ...defaultAlignment,
    mode: 'anchor' as const,
    sourceA: revision.anchor,
    targetA,
    angleDegrees: rotationDegrees,
  };
  const instances = targets.map((id) => {
    const item = items.get(id);
    if (!item) throw new Error('Replacement aperture is unavailable.');
    const { x, y } = geometryCentre(item.geometry);
    return {
      ...referenceInstance([id]),
      transform: { angle: 0, translation: { x: x - targetA.x, y: y - targetA.y } },
    };
  });
  const parameters = {
    referenceIds: [reference.id],
    alignment,
    instances,
    boundary: null,
    minimumWebMm: 0,
  };
  const preview = prepareReplacement({ base: current, pattern: revision.geometry, ...parameters });
  const operation: Operation = {
    id: randomUUID(),
    name: `Replace with ${revision.name}`,
    enabled: true,
    inputGeometry: current,
    removalMask: preview.removalMask,
    inserted: preview.inserted,
    recipe: JSON.stringify({
      text: '',
      filename: revision.name,
      units: 'mm',
      layers: [],
      libraryPattern: revision.geometry,
      ...parameters,
    }),
  };
  return { operation, warnings: preview.warnings };
}

function acceptedStencilTargets(
  current: GeometryDocument,
  recipe: StencilModification,
  skipped: Skipped[],
) {
  // Enforce operation-wide constraints before checking which individual apertures can fit the recipe.
  validateStencilModification(recipe, current);
  try {
    stencilOperands(current, recipe);
    return recipe.targets;
  } catch {
    return recipe.targets.filter((apertureId) => {
      try {
        stencilOperands(current, { ...recipe, targets: [apertureId] });
        return true;
      } catch (error) {
        skipped.push({
          apertureId,
          reason: error instanceof Error ? error.message : 'Aperture could not be modified.',
        });
        return false;
      }
    });
  }
}

export async function previewApertureEdit(layer: Layer, edit: ApertureEdit, bytes?: Uint8Array) {
  const current = apertureGeometry(layer);
  if (edit.kind === 'reduce_aperture_area') return previewSingleReduction(layer, current, edit);

  const skipped: Skipped[] = [];
  const available = new Set(selectionItems(current).map(({ id }) => id));
  let targets: readonly string[] = edit.apertureIds.filter((apertureId) => {
    if (available.has(apertureId)) return true;
    skipped.push({ apertureId, reason: 'Opening is unavailable on this layer revision.' });
    return false;
  });
  let operation: Operation | undefined;
  let warnings: readonly string[] = [];
  let library: ReturnType<typeof libraryRevisionSummary> | undefined;

  if (edit.kind === 'reduce_aperture_area_batch') {
    if (targets.length) {
      const recipe: StencilModification = {
        version: 1,
        mode: 'resolved',
        targets,
        flashesOnly: false,
        edit: { kind: 'area', reductionPercent: edit.areaReductionPercent },
      };
      targets = acceptedStencilTargets(current, recipe, skipped);
      if (targets.length)
        operation = makeStencilOperation(
          current,
          { ...recipe, targets },
          'Reduce aperture areas',
          randomUUID(),
        );
    }
  } else {
    if (!bytes) throw new Error('Library backup data is unavailable.');
    const revision = await readLibraryRevision(
      bytes,
      edit.library.entryId,
      edit.library.revisionId,
    );
    library = libraryRevisionSummary(edit.library.entryId, revision);
    if (edit.kind === 'apply_library_pattern') {
      if (revision.stencil) throw new Error('Choose a library pattern revision for this edit.');
      if (targets.length)
        ({ operation, warnings } = makeLibraryPattern(
          current,
          revision,
          targets,
          edit.rotationDegrees ?? 0,
        ));
    } else {
      const template = revision.stencil;
      if (!template) throw new Error('Choose a stencil preset revision for this edit.');
      const reason = presetIneligibility(template);
      if (reason) throw new Error(reason);
      if (targets.length) {
        const recipe: StencilModification = {
          version: 1,
          mode: 'resolved',
          targets,
          flashesOnly: false,
          edit: template.edit,
          frame: template.frame,
          profile: template.profile,
          preset: { entryId: library.entryId, revisionId: library.revisionId, name: library.name },
        };
        targets = acceptedStencilTargets(current, recipe, skipped);
        if (targets.length)
          operation = makeStencilOperation(
            current,
            { ...recipe, targets },
            revision.name,
            randomUUID(),
          );
      }
    }
  }

  const affected = {
    layerId: layer.id,
    requestedCount: edit.apertureIds.length,
    editedCount: targets.length,
    apertureIds: targets,
    skipped,
    apertureBefore: measurements(operation?.removalMask ?? null),
    apertureAfter: measurements(operation?.inserted ?? null),
    ...(library ? { library } : {}),
  };
  const before = measurements(current);
  if (!operation)
    return {
      layer: null,
      summary: { affected, before, after: before, warnings: ['No openings could be edited.'] },
    };
  const { layer: updated, geometry } = replay(layer, current, operation);
  const changes = stencilChanges(current, geometry, operation);
  const summary = {
    affected,
    before,
    after: measurements(geometry),
    warnings: [
      ...new Set([
        ...warnings,
        ...changes.warnings,
        ...(skipped.length ? ['Some openings were skipped.'] : []),
      ]),
    ],
  };
  return { layer: updated, summary };
}
