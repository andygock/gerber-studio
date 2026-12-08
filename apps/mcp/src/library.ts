import { isRadiusInvertedHomePlateShape } from '@gerber-studio/project/artwork/stencil-directional';
import type { StencilTemplate } from '@gerber-studio/project/artwork/stencil-templates';
import { decodeLibrary } from '@gerber-studio/project/library/codec';
import {
  currentRevision,
  type LibraryEntry,
  type LibraryRevision,
  searchLibrary,
} from '@gerber-studio/project/library/model';
import { measurements } from './measurements.js';
import type { LibrarySearch } from './schema.js';

export function presetIneligibility(template: StencilTemplate): string | null {
  const { edit } = template;
  if (template.facing || (edit.kind === 'shape' && isRadiusInvertedHomePlateShape(edit.shape)))
    return 'This preset requires a reviewed pair and facing.';
  if (edit.kind === 'grid' && edit.coverageReference === 'copper' && edit.coveragePercent !== null)
    return 'This preset requires a reviewed copper pairing.';
  return null;
}

export function libraryRevisionSummary(entryId: string, revision: LibraryRevision) {
  return {
    entryId,
    revisionId: revision.id,
    name: revision.name,
    kind: revision.stencil ? ('stencil_preset' as const) : ('pattern' as const),
  };
}

export async function findLibraryEntries(bytes: Uint8Array, search: Omit<LibrarySearch, 'path'>) {
  const library = await decodeLibrary(bytes);
  const entry = search.entryId
    ? library.entries.find(({ id }) => id === search.entryId)
    : undefined;
  if (search.entryId && !entry) throw new Error('Library entry is unavailable.');
  // Use the browser's matching and sorting for both current and historical revisions.
  const entries: readonly LibraryEntry[] = entry
    ? entry.revisions.map((revision) => ({
        id: entry.id,
        revisions: [revision],
        current: revision.id,
      }))
    : library.entries;
  const matches = searchLibrary(entries, search.query ?? '').filter((item) => {
    const { stencil } = currentRevision(item);
    return !search.kind || search.kind === (stencil ? 'stencil_preset' : 'pattern');
  });
  const offset = search.offset ?? 0;
  const end = Math.min(offset + 50, matches.length);
  return {
    libraryId: library.id,
    total: matches.length,
    nextOffset: end < matches.length ? end : null,
    entries: matches.slice(offset, end).map((item) => {
      const revision = currentRevision(item);
      return {
        ...libraryRevisionSummary(item.id, revision),
        current: entry ? revision.id === entry.current : true,
        tags: revision.tags,
        ...measurements(revision.geometry),
        ...(revision.stencil
          ? {
              editKind: revision.stencil.edit.kind,
              ineligibility: presetIneligibility(revision.stencil),
            }
          : { anchorMm: revision.anchor }),
      };
    }),
  };
}

export async function readLibraryRevision(bytes: Uint8Array, entryId: string, revisionId: string) {
  const { entries } = await decodeLibrary(bytes);
  const revision = entries
    .find(({ id }) => id === entryId)
    ?.revisions.find(({ id }) => id === revisionId);
  if (!revision) throw new Error('The requested library entry revision is unavailable.');
  return revision;
}
