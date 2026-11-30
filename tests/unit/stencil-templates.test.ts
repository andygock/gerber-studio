import { resolveExposures } from '@gerber-studio/geometry';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { expect, it } from 'vitest';
import { defaultProfileSnapshot } from '../../apps/web/artwork/stencil-analysis';
import { defaultGrid } from '../../apps/web/artwork/stencil-grid';
import {
  type StencilTemplate,
  validateStencilTemplate,
} from '../../apps/web/artwork/stencil-templates';
import { decodeLibrary, encodeLibrary } from '../../apps/web/library/codec';
import {
  emptyLibrary,
  mergeLibrary,
  searchLibrary,
  validateLibrary,
} from '../../apps/web/library/model';

const geometry = resolveExposures([
  { polarity: 'dark', shape: { kind: 'rectangle', width: 4, height: 2, centre: { x: 0, y: 0 } } },
]);
const template: StencilTemplate = {
  version: 1,
  edit: {
    kind: 'shape',
    shape: 'library',
    widthMm: 4,
    heightMm: 2,
    radiusMm: 0,
    rotationDegrees: 0,
    anchor: 'centre',
    offset: { x: 0, y: 0 },
    pattern: geometry,
    patternAnchor: { x: 0, y: 0 },
    fit: false,
  },
  frame: { axes: 'local', angleDegrees: 0 },
  profile: defaultProfileSnapshot,
  customer: 'Customer A',
  family: 'QFN',
  customRevision: { entryId: 'source-shape', revisionId: 'source-revision' },
};
const revision = {
  id: 'recipe-revision',
  name: 'Thermal recipe',
  notes: 'Reviewed process',
  tags: ['paste'],
  created: '2026-10-17T00:00:00Z',
  geometry,
  anchor: { x: 0, y: 0 },
  stencil: template,
};
const library = {
  ...emptyLibrary(),
  entries: [{ id: 'recipe', current: revision.id, revisions: [revision] }],
};
it('round-trips parameterised templates with embedded custom dependencies into an empty library', async () => {
  const restored = await decodeLibrary(await encodeLibrary(library));
  expect(restored).toEqual(library);
  expect(
    mergeLibrary(emptyLibrary(), restored, 'copy').entries[0]?.revisions[0]?.stencil?.customRevision
      ?.revisionId,
  ).toBe('source-revision');
  expect(searchLibrary(restored.entries, 'customer qfn')).toHaveLength(1);
});
it('requires explicit template capability and validates untrusted edit/profile payloads before restore', async () => {
  const files = unzipSync(await encodeLibrary(library)),
    manifest = JSON.parse(strFromU8(files['manifest.json'] ?? new Uint8Array()));
  manifest.required = manifest.required.filter((c: string) => c !== 'stencil-templates-v1');
  files['manifest.json'] = strToU8(JSON.stringify(manifest));
  await expect(decodeLibrary(zipSync(files))).rejects.toThrow('capability');
  expect(() => validateStencilTemplate({ ...template, version: 2 })).toThrow();
  expect(() =>
    validateStencilTemplate({ ...template, edit: { kind: 'area', reductionPercent: 100 } }),
  ).toThrow('dimensions');
  expect(() =>
    validateLibrary({
      ...library,
      entries: [
        {
          ...library.entries[0],
          revisions: [
            {
              ...revision,
              stencil: {
                ...template,
                profile: {
                  ...defaultProfileSnapshot,
                  limits: { ...defaultProfileSnapshot.limits, thicknessMm: 0 },
                },
              },
            },
          ],
        },
      ],
    }),
  ).toThrow('thickness');
});
it('preserves immutable revisions and embedded dependencies during conflict copy', () => {
  const first = library.entries[0];
  if (!first) throw new Error('Missing fixture entry');
  const changed = {
    ...library,
    entries: [{ ...first, revisions: [{ ...revision, notes: 'incoming' }] }],
  };
  const merged = mergeLibrary(library, changed, 'copy');
  expect(merged.entries).toHaveLength(2);
  expect(merged.entries[0]?.revisions[0]?.notes).toBe('Reviewed process');
  expect(merged.entries[1]?.revisions[0]?.stencil).toEqual(template);
});

it.each([false, true])(
  'round-trips proportional templates (mixed units: %s) and checks capabilities',
  async (mixed) => {
    const proportional = {
      ...library,
      entries: [
        {
          id: 'percent',
          current: revision.id,
          revisions: [
            {
              ...revision,
              stencil: {
                ...template,
                edit: {
                  kind: 'grid' as const,
                  dimensionUnits: 'percent' as const,
                  rows: 2,
                  columns: 2,
                  webXmm: 5,
                  webYmm: 5,
                  marginXmm: 0,
                  marginYmm: 0,
                  radiusMm: 0,
                  rotationDegrees: 0,
                  coveragePercent: null,
                  coverageReference: 'original' as const,
                  ...(mixed && { mixedUnits: { webXmm: 0.01 } }),
                },
              },
            },
          ],
        },
      ],
    };
    const bytes = await encodeLibrary(proportional);
    expect(await decodeLibrary(bytes)).toEqual(proportional);
    const files = unzipSync(bytes),
      manifest = JSON.parse(strFromU8(files['manifest.json'] ?? new Uint8Array()));
    manifest.required = manifest.required.filter(
      (c: string) => c !== (mixed ? 'stencil-mixed-units-v1' : 'stencil-proportions-v1'),
    );
    files['manifest.json'] = strToU8(JSON.stringify(manifest));
    await expect(decodeLibrary(zipSync(files))).rejects.toThrow('capability');
  },
);

it.each(['stencil-pane-coverage-lock-v1', 'stencil-grid-coverage-solve-v1'] as const)(
  'round-trips pane coverage in template backups and requires %s',
  async (capability) => {
    const edit: StencilTemplate['edit'] =
      capability === 'stencil-grid-coverage-solve-v1'
        ? { ...defaultGrid, coveragePercent: 50, coverageSolve: 'marginXmm' }
        : {
            kind: 'panes',
            rows: 2,
            columns: 2,
            insetMm: 0.1,
            webMm: 0.2,
            coveragePercent: 59.5,
            coverageLock: 'inset',
          };
    const state = {
      ...library,
      entries: [
        {
          id: 'coverage-lock',
          current: revision.id,
          revisions: [
            {
              ...revision,
              stencil: {
                ...template,
                edit,
              },
            },
          ],
        },
      ],
    };
    const bytes = await encodeLibrary(state);
    expect(await decodeLibrary(bytes)).toEqual(state);
    const files = unzipSync(bytes);
    const manifest = JSON.parse(strFromU8(files['manifest.json'] ?? new Uint8Array()));
    manifest.required = manifest.required.filter((c: string) => c !== capability);
    files['manifest.json'] = strToU8(JSON.stringify(manifest));
    await expect(decodeLibrary(zipSync(files))).rejects.toThrow('capability');
  },
);
